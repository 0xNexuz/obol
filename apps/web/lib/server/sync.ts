import {
  fetchInvoices,
  fetchOwner,
  fetchTransfers,
  reconcile,
  type Transfer,
} from "@obol/core";
import type { rpc } from "@stellar/stellar-sdk";
import { invoiceView, transferView, type TillView } from "../view";
import type { HistoryStore } from "./store";

export type ChainSource = Pick<rpc.Server, "getEvents" | "getHealth" | "getContractData">;

/** Margin above the server's oldest ledger, which moves forward while we ask. */
const RETENTION_MARGIN = 20;
/** Ledgers read on the very first sync of a till (roughly the last half day). */
const RECENT = 10_000;
/** Ledgers of older history added per step while catching up. */
const BACKFILL_STEP = 20_000;
/** Stop starting new backfill steps after this long, so a request stays quick. */
const BUDGET_MS = 12_000;

export interface SyncOptions {
  budgetMs?: number;
  /** Milliseconds clock, injectable for tests. */
  clock?: () => number;
}

/**
 * Brings the stored payment history for one till up to date, then works out
 * every invoice's status.
 *
 * A request never reads more than it must:
 * - The first sync of a till reads only recent ledgers, so the page answers
 *   fast. Older history, back to the edge of what the RPC server still
 *   holds, is then added a step at a time on later requests ("backfilling").
 * - After that, each sync reads only ledgers newer than the last one.
 *
 * Progress is saved after every step, so a request that is cut off loses
 * nothing. If the server had already forgotten ledgers between two syncs,
 * that is recorded as a gap and reported, never hidden.
 */
export async function syncTill(
  till: string,
  server: ChainSource,
  store: HistoryStore,
  now: number,
  options: SyncOptions = {},
): Promise<TillView> {
  const clock = options.clock ?? Date.now;
  const budgetMs = options.budgetMs ?? BUDGET_MS;
  const started = clock();

  const [owner, invoices, stored, health] = await Promise.all([
    fetchOwner(server, till),
    fetchInvoices(server, till),
    store.load(till),
    server.getHealth(),
  ]);
  const earliest = health.oldestLedger + RETENTION_MARGIN;
  const latest = health.latestLedger;

  const byId = new Map<string, Transfer>();
  for (const t of stored?.transfers ?? []) byId.set(t.eventId, t);

  let historyFrom: number;
  let hasGap = stored?.hasGap ?? false;
  let backfilled = stored?.backfilled ?? false;
  let forwardFrom: number;
  if (!stored) {
    forwardFrom = Math.max(earliest, latest - RECENT + 1);
    historyFrom = forwardFrom;
  } else if (stored.lastLedger + 1 < health.oldestLedger) {
    // Ledgers between our last sync and the server's oldest are gone.
    hasGap = true;
    forwardFrom = earliest;
    historyFrom = stored.historyFrom;
  } else {
    forwardFrom = stored.lastLedger + 1;
    historyFrom = stored.historyFrom;
  }
  const lastLedger = Math.max(latest, stored?.lastLedger ?? 0);

  const read = async (from: number, to: number) => {
    if (from > to) return [];
    const { transfers } = await fetchTransfers(server, till, from, { endLedger: to });
    for (const t of transfers) byId.set(t.eventId, t);
    return transfers;
  };

  const fresh = await read(forwardFrom, latest);
  if (historyFrom <= earliest) backfilled = true;
  await store.save(till, fresh, { historyFrom, lastLedger, hasGap, backfilled });

  // Catch up on older history while there is time left in this request.
  while (!backfilled && clock() - started < budgetMs) {
    const stepFrom = Math.max(earliest, historyFrom - BACKFILL_STEP);
    const older = await read(stepFrom, historyFrom - 1);
    historyFrom = stepFrom;
    backfilled = historyFrom <= earliest;
    await store.save(till, older, { historyFrom, lastLedger, hasGap, backfilled });
  }

  const result = reconcile(till, invoices, [...byId.values()], now);
  return {
    till,
    owner,
    invoices: result.invoices.map((r) => invoiceView(r, r.invoice.detailsHash)),
    unmatched: result.unmatched.map(transferView),
    latestLedger: lastLedger,
    historyFrom,
    storage: store.kind,
    historyGap: hasGap,
    backfilling: !backfilled,
  };
}
