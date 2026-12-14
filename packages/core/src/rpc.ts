import { Address, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { decodeTransfer, type Transfer } from "./events.js";
import type { Invoice } from "./reconcile.js";

/** The part of `rpc.Server` this module needs; lets tests pass a fake. */
export type EventSource = Pick<rpc.Server, "getEvents" | "getLatestLedger">;
export type EntrySource = Pick<rpc.Server, "getContractData">;

const PAGE_SIZE = 200;
/** Ledgers asked for per request. Public RPC servers cap the work one request may do. */
const WINDOW = 5_000;
const MIN_WINDOW = 250;
/** JSON-RPC code the server returns when one request would take too long. */
const PROCESSING_LIMIT = -32001;

/**
 * Fetches every token transfer into the till from `startLedger` up to the
 * newest ledger.
 *
 * The filter asks for 4-topic `transfer` events whose `to` topic is the
 * till, which is the Stellar Asset Contract format.
 *
 * History is walked in bounded ledger windows. A single open-ended request
 * over a long range is refused by public servers ("request exceeded
 * processing limit threshold"), and a short page does not mean the end of
 * history. If a window is still too much work, it is halved and retried.
 *
 * RPC servers keep events for a limited time (about a week on public
 * testnet), so a long-running indexer must store what it has seen.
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

  const latestLedger = (await server.getLatestLedger()).sequence;
  const byEventId = new Map<string, Transfer>();
  const keep = (events: rpc.Api.EventResponse[]) => {
    for (const event of events) {
      const transfer = decodeTransfer(event);
      // Keyed by event id, so a ledger read twice at a window edge counts once.
      if (transfer && transfer.to === tillContractId) byEventId.set(transfer.eventId, transfer);
    }
  };

  let from = startLedger;
  let window = WINDOW;
  while (from <= latestLedger) {
    const end = Math.min(from + window, latestLedger + 1);
    let page: rpc.Api.GetEventsResponse;
    try {
      page = await server.getEvents({ filters, startLedger: from, endLedger: end, limit: PAGE_SIZE });
    } catch (error) {
      if (!isProcessingLimit(error) || window <= MIN_WINDOW) throw error;
      window = Math.max(MIN_WINDOW, Math.floor(window / 2));
      continue;
    }
    keep(page.events);

    // A full page may have been cut off mid-window: follow the cursor until a
    // short page, then resume after the last ledger those pages covered.
    let next = end;
    while (page.events.length >= PAGE_SIZE) {
      page = await server.getEvents({ filters, cursor: page.cursor, limit: PAGE_SIZE });
      keep(page.events);
      const last = page.events[page.events.length - 1];
      if (last) next = Math.max(next, last.ledger + 1);
    }
    from = next;
  }

  const transfers = [...byEventId.values()].sort(
    (a, b) => a.ledger - b.ledger || a.eventId.localeCompare(b.eventId),
  );
  return { transfers, latestLedger };
}

function isProcessingLimit(error: unknown): boolean {
  if (error === null || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  return code === PROCESSING_LIMIT || (typeof message === "string" && message.includes("processing limit"));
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
