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

/**
 * Brings the stored payment history for one till up to date, then works out
 * every invoice's status.
 *
 * Only ledgers not yet covered are fetched: the first call walks back as far
 * as the RPC server remembers, later calls pick up where the last stopped.
 * If the server has already forgotten ledgers we never read, that is
 * recorded as a gap and reported, never hidden.
 */
export async function syncTill(
  till: string,
  server: ChainSource,
  store: HistoryStore,
  now: number,
): Promise<TillView> {
  const [owner, invoices, stored, health] = await Promise.all([
    fetchOwner(server, till),
    fetchInvoices(server, till),
    store.load(till),
    server.getHealth(),
  ]);

  const earliest = health.oldestLedger + RETENTION_MARGIN;
  let from: number;
  let historyFrom: number;
  let hasGap = stored?.hasGap ?? false;
  if (!stored) {
    from = earliest;
    historyFrom = earliest;
  } else if (stored.lastLedger + 1 < health.oldestLedger) {
    // Ledgers between our last sync and the server's oldest are gone.
    from = earliest;
    historyFrom = stored.historyFrom;
    hasGap = true;
  } else {
    from = stored.lastLedger + 1;
    historyFrom = stored.historyFrom;
  }

  const { transfers: fresh, latestLedger } = await fetchTransfers(server, till, from);
  const lastLedger = Math.max(latestLedger, stored?.lastLedger ?? 0);
  await store.save(till, fresh, { historyFrom, lastLedger, hasGap });

  const byId = new Map<string, Transfer>();
  for (const t of [...(stored?.transfers ?? []), ...fresh]) byId.set(t.eventId, t);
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
  };
}
