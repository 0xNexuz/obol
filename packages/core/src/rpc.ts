import { Address, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { decodeTransfer, type Transfer } from "./events.js";
import type { Invoice } from "./reconcile.js";

/** The part of `rpc.Server` this module needs; lets tests pass a fake. */
export type EventSource = Pick<rpc.Server, "getEvents">;
export type EntrySource = Pick<rpc.Server, "getContractData">;

const PAGE_SIZE = 200;

/**
 * Fetches every token transfer into the till from `startLedger` onward.
 *
 * The filter asks the RPC for 4-topic `transfer` events whose `to` topic is
 * the till, which is the Stellar Asset Contract format. RPC servers keep
 * events for a limited window (about a week on public testnet), so a
 * long-running indexer must store what it has seen.
 */
export async function fetchTransfers(
  server: EventSource,
  tillContractId: string,
  startLedger: number,
): Promise<{ transfers: Transfer[]; latestLedger: number }> {
  const filters: rpc.Api.EventFilter[] = [
    {
      type: "contract",
      topics: [
        [
          xdr.ScVal.scvSymbol("transfer").toXDR("base64"),
          "*",
          new Address(tillContractId).toScVal().toXDR("base64"),
          "*",
        ],
      ],
    },
  ];

  const transfers: Transfer[] = [];
  let page = await server.getEvents({ filters, startLedger, limit: PAGE_SIZE });
  for (;;) {
    for (const event of page.events) {
      const transfer = decodeTransfer(event);
      if (transfer && transfer.to === tillContractId) transfers.push(transfer);
    }
    if (page.events.length < PAGE_SIZE) break;
    page = await server.getEvents({ filters, cursor: page.cursor, limit: PAGE_SIZE });
  }
  return { transfers, latestLedger: page.latestLedger };
}

/** The ledger key the till stores an invoice under: `DataKey::Invoice(id)`. */
export function invoiceKey(invoiceId: bigint): xdr.ScVal {
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol("Invoice"),
    xdr.ScVal.scvU64(invoiceId),
  ]);
}

/** Decodes the till's stored `Invoice` struct. */
export function decodeInvoice(invoiceId: bigint, value: xdr.ScVal): Invoice {
  const raw: unknown = scValToNative(value);
  if (raw === null || typeof raw !== "object") throw new Error("invoice entry is not a struct");
  const f = raw as Record<string, unknown>;
  if (
    typeof f.asset !== "string" ||
    typeof f.amount !== "bigint" ||
    typeof f.expires_at !== "bigint" ||
    typeof f.voided !== "boolean" ||
    typeof f.refunded !== "bigint"
  ) {
    throw new Error("invoice entry has unexpected fields");
  }
  return {
    id: invoiceId,
    asset: f.asset,
    amount: f.amount,
    expiresAt: Number(f.expires_at),
    voided: f.voided,
    refunded: f.refunded,
  };
}

/** Reads one invoice's terms straight from the till's contract storage. */
export async function fetchInvoice(
  server: EntrySource,
  tillContractId: string,
  invoiceId: bigint,
): Promise<Invoice> {
  const entry = await server.getContractData(
    tillContractId,
    invoiceKey(invoiceId),
    rpc.Durability.Persistent,
  );
  if (entry.val.type !== "contractData") throw new Error("ledger entry is not contract data");
  return decodeInvoice(invoiceId, entry.val.contractData.val);
}
