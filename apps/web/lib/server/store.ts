import { neon } from "@neondatabase/serverless";
import type { Transfer } from "@obol/core";

/** What the server remembers about one till between requests. */
export interface TillHistory {
  transfers: Transfer[];
  /** Oldest ledger the stored history covers. */
  historyFrom: number;
  /** Newest ledger the stored history covers. */
  lastLedger: number;
  /** True once any stretch of ledgers was lost to RPC retention. */
  hasGap: boolean;
  /** True once history reaches back as far as the RPC server could provide. */
  backfilled: boolean;
}

/**
 * Where seen payments are kept. RPC servers forget events after about a
 * week, so without a durable store an old payment can no longer be found.
 */
export interface HistoryStore {
  readonly kind: "database" | "memory";
  load(till: string): Promise<TillHistory | null>;
  /** Adds `fresh` (ignoring ones already stored) and records the new coverage. */
  save(till: string, fresh: Transfer[], coverage: Omit<TillHistory, "transfers">): Promise<void>;
}

/** Keeps history in this process only. Used when no database is configured. */
export class MemoryStore implements HistoryStore {
  readonly kind = "memory" as const;
  private tills = new Map<string, TillHistory>();

  async load(till: string): Promise<TillHistory | null> {
    const found = this.tills.get(till);
    return found ? { ...found, transfers: [...found.transfers] } : null;
  }

  async save(till: string, fresh: Transfer[], coverage: Omit<TillHistory, "transfers">): Promise<void> {
    const byId = new Map((this.tills.get(till)?.transfers ?? []).map((t) => [t.eventId, t]));
    for (const t of fresh) if (!byId.has(t.eventId)) byId.set(t.eventId, t);
    this.tills.set(till, { ...coverage, transfers: [...byId.values()] });
  }
}

interface TransferRow {
  event_id: string;
  tx_hash: string;
  ledger: number;
  closed_at: string;
  asset: string;
  sender: string;
  recipient: string;
  amount: string;
  muxed_id: string | null;
}

/** Keeps history in Postgres (Neon). Tables are created on first use. */
export class PostgresStore implements HistoryStore {
  readonly kind = "database" as const;
  private sql;
  private ready: Promise<void> | null = null;

  constructor(databaseUrl: string) {
    this.sql = neon(databaseUrl);
  }

  private migrate(): Promise<void> {
    this.ready ??= (async () => {
      await this.sql`
        create table if not exists obol_transfers (
          event_id  text primary key,
          till      text not null,
          tx_hash   text not null,
          ledger    integer not null,
          closed_at bigint not null,
          asset     text not null,
          sender    text not null,
          recipient text not null,
          amount    numeric(40, 0) not null,
          muxed_id  numeric(20, 0)
        )`;
      await this.sql`create index if not exists obol_transfers_till on obol_transfers (till)`;
      await this.sql`
        create table if not exists obol_sync (
          till         text primary key,
          history_from integer not null,
          last_ledger  integer not null,
          has_gap      boolean not null default false,
          backfilled   boolean not null default false
        )`;
    })();
    return this.ready;
  }

  async load(till: string): Promise<TillHistory | null> {
    await this.migrate();
    const state = (await this.sql`
      select history_from, last_ledger, has_gap, backfilled from obol_sync where till = ${till}`) as {
      history_from: number;
      last_ledger: number;
      has_gap: boolean;
      backfilled: boolean;
    }[];
    const row = state[0];
    if (!row) return null;
    const rows = (await this.sql`
      select event_id, tx_hash, ledger, closed_at::text, asset, sender, recipient,
             amount::text, muxed_id::text
      from obol_transfers where till = ${till}`) as TransferRow[];
    return {
      historyFrom: row.history_from,
      lastLedger: row.last_ledger,
      hasGap: row.has_gap,
      backfilled: row.backfilled,
      transfers: rows.map((r) => ({
        eventId: r.event_id,
        txHash: r.tx_hash,
        ledger: r.ledger,
        closedAt: Number(r.closed_at),
        asset: r.asset,
        from: r.sender,
        to: r.recipient,
        amount: BigInt(r.amount),
        muxedId: r.muxed_id === null ? null : BigInt(r.muxed_id),
      })),
    };
  }

  async save(till: string, fresh: Transfer[], coverage: Omit<TillHistory, "transfers">): Promise<void> {
    await this.migrate();
    // Transfers first: if the coverage row were written and a transfer insert
    // then failed, the next sync would skip the ledgers that held it.
    for (const t of fresh) {
      await this.sql`
        insert into obol_transfers
          (event_id, till, tx_hash, ledger, closed_at, asset, sender, recipient, amount, muxed_id)
        values
          (${t.eventId}, ${till}, ${t.txHash}, ${t.ledger}, ${t.closedAt}, ${t.asset}, ${t.from},
           ${t.to}, ${t.amount.toString()}, ${t.muxedId === null ? null : t.muxedId.toString()})
        on conflict (event_id) do nothing`;
    }
    await this.sql`
      insert into obol_sync (till, history_from, last_ledger, has_gap, backfilled)
      values (${till}, ${coverage.historyFrom}, ${coverage.lastLedger}, ${coverage.hasGap}, ${coverage.backfilled})
      on conflict (till) do update set
        history_from = least(obol_sync.history_from, excluded.history_from),
        last_ledger  = greatest(obol_sync.last_ledger, excluded.last_ledger),
        has_gap      = obol_sync.has_gap or excluded.has_gap,
        backfilled   = obol_sync.backfilled or excluded.backfilled`;
  }
}

let shared: HistoryStore | null = null;

/** The store for this server process: Postgres if `DATABASE_URL` is set, else memory. */
export function historyStore(): HistoryStore {
  shared ??= process.env.DATABASE_URL
    ? new PostgresStore(process.env.DATABASE_URL)
    : new MemoryStore();
  return shared;
}
