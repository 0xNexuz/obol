import { Address, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { decodeTransfer, type Transfer } from "./events";
import type { Invoice } from "./reconcile";

/** The part of `rpc.Server` this module needs; lets tests pass a fake. */
export type EventSource = Pick<rpc.Server, "getEvents" | "getHealth">;
export type EntrySource = Pick<rpc.Server, "getContractData">;

const PAGE_SIZE = 200;
/** Ledgers asked for per request. Public RPC servers cap the work one request may do. */
const WINDOW = 5_000;
/** Requests in flight at once. Enough to be quick, few enough to be polite. */
const CONCURRENCY = 4;
/** JSON-RPC code the server returns when one request would take too long. */
const PROCESSING_LIMIT = -32001;

export interface FetchTransfersOptions {
  /** Last ledger to read, inclusive. Defaults to the server's newest ledger. */
  endLedger?: number;
}

/**
 * Fetches every token transfer into the till in `startLedger..=endLedger`.
 *
 * The filter asks for 4-topic `transfer` events whose `to` topic is the
 * till, which is the Stellar Asset Contract format.
 *
 * The range is cut into bounded ledger windows, read a few at a time. A
 * single open-ended request over a long range is refused by public servers
 * ("request exceeded processing limit threshold"), and a short page does not
 * mean the end of history. A window that is still too much work, or that
 * holds more events than one page, is split in half and read again, so no
 * request ever depends on an open-ended cursor.
 *
 * RPC servers keep events for a limited time (about a week on public
 * testnet), so a long-running indexer must store what it has seen.
 */
export async function fetchTransfers(
  server: EventSource,
  tillContractId: string,
  startLedger: number,
  options: FetchTransfersOptions = {},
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

  const latestLedger = options.endLedger ?? (await server.getHealth()).latestLedger;
  // Keyed by event id, so an event seen twice at a window edge counts once.
  const byEventId = new Map<string, Transfer>();

  /** Reads ledgers `from..end` (end exclusive), splitting when the server needs it. */
  async function readRange(from: number, end: number): Promise<void> {
    const span = end - from;
    let page: rpc.Api.GetEventsResponse;
    try {
      page = await server.getEvents({ filters, startLedger: from, endLedger: end, limit: PAGE_SIZE });
    } catch (error) {
      if (!isProcessingLimit(error) || span <= 1) throw error;
      const middle = from + Math.floor(span / 2);
      await readRange(from, middle);
      await readRange(middle, end);
      return;
    }
    if (page.events.length >= PAGE_SIZE && span > 1) {
      // The page may have been cut off. Halves each fit a page or split again.
      const middle = from + Math.floor(span / 2);
      await readRange(from, middle);
      await readRange(middle, end);
      return;
    }
    let events = page.events;
    // One ledger holding more than a page: the only case that needs a cursor.
    while (page.events.length >= PAGE_SIZE) {
      page = await server.getEvents({ filters, cursor: page.cursor, limit: PAGE_SIZE });
      const sameLedger = page.events.filter((event) => event.ledger < end);
      events = events.concat(sameLedger);
      if (sameLedger.length < page.events.length) break;
    }
    for (const event of events) {
      const transfer = decodeTransfer(event);
      if (transfer && transfer.to === tillContractId) byEventId.set(transfer.eventId, transfer);
    }
  }

  const windows: [number, number][] = [];
  for (let from = startLedger; from <= latestLedger; from += WINDOW) {
    windows.push([from, Math.min(from + WINDOW, latestLedger + 1)]);
  }
  let next = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, windows.length) }, async () => {
    while (next < windows.length) {
      const [from, end] = windows[next++]!;
      await readRange(from, end);
    }
  });
  await Promise.all(workers);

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
    !(f.details_hash instanceof Uint8Array) ||
    f.details_hash.length !== 32 ||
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
    detailsHash: Array.from(f.details_hash, (byte) => byte.toString(16).padStart(2, "0")).join(""),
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

/**
 * Reads the till's owner from its instance storage (`DataKey::Owner`).
 * This is the account whose signature the contract requires for creating
 * invoices, refunds and withdrawals.
 */
export async function fetchOwner(server: EntrySource, tillContractId: string): Promise<string> {
  const entry = await server.getContractData(
    tillContractId,
    xdr.ScVal.scvLedgerKeyContractInstance(),
    rpc.Durability.Persistent,
  );
  if (entry.val.type !== "contractData") throw new Error("ledger entry is not contract data");
  return decodeOwner(entry.val.contractData.val);
}

/** Finds `DataKey::Owner` in a contract instance value. */
export function decodeOwner(instance: xdr.ScVal): string {
  if (instance.type !== "scvContractInstance") throw new Error("not a contract instance");
  for (const { key, val } of instance.instance.storage ?? []) {
    const name: unknown = scValToNative(key);
    if (Array.isArray(name) && name.length === 1 && name[0] === "Owner") {
      const owner: unknown = scValToNative(val);
      if (typeof owner === "string") return owner;
    }
  }
  throw new Error("this contract has no owner entry, so it is not an Obol till");
}

/** The ledger key of the till's invoice counter: `DataKey::InvoiceCount`. */
export function invoiceCountKey(): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("InvoiceCount")]);
}

/**
 * How many invoices the till has issued. Their ids are `1..=count`.
 * A till that has never issued one has no counter entry yet, which reads as 0.
 */
export async function fetchInvoiceCount(
  server: EntrySource,
  tillContractId: string,
): Promise<bigint> {
  let entry: Awaited<ReturnType<EntrySource["getContractData"]>>;
  try {
    entry = await server.getContractData(
      tillContractId,
      invoiceCountKey(),
      rpc.Durability.Persistent,
    );
  } catch (error) {
    if (isNotFound(error)) return 0n;
    throw error;
  }
  if (entry.val.type !== "contractData") throw new Error("ledger entry is not contract data");
  const count: unknown = scValToNative(entry.val.contractData.val);
  if (typeof count !== "bigint" || count < 0n) throw new Error("invoice counter is not a u64");
  return count;
}

const READ_BATCH = 8;

/**
 * Reads every invoice the till has issued, in id order, from chain storage
 * alone. Reads run a few at a time to stay gentle on public RPC servers.
 */
export async function fetchInvoices(
  server: EntrySource,
  tillContractId: string,
): Promise<Invoice[]> {
  const count = await fetchInvoiceCount(server, tillContractId);
  const invoices: Invoice[] = [];
  for (let first = 1n; first <= count; first += BigInt(READ_BATCH)) {
    const ids: bigint[] = [];
    for (let id = first; id <= count && ids.length < READ_BATCH; id += 1n) ids.push(id);
    invoices.push(...(await Promise.all(ids.map((id) => fetchInvoice(server, tillContractId, id)))));
  }
  return invoices;
}

function isNotFound(error: unknown): boolean {
  return error !== null && typeof error === "object" && (error as { code?: unknown }).code === 404;
}
