import { beforeEach, describe, expect, it, vi } from "vitest";

// A stand-in for the Neon driver that records each statement and answers
// from canned rows. It checks what PostgresStore sends and how it reads rows
// back; it does not run Postgres.
const db = vi.hoisted(() => {
  const state = {
    statements: [] as { text: string; values: unknown[] }[],
    syncRows: [] as unknown[],
    transferRows: [] as unknown[],
  };
  const sql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?").replace(/\s+/g, " ").trim();
    state.statements.push({ text, values });
    if (text.startsWith("select history_from")) return state.syncRows;
    if (text.startsWith("select event_id")) return state.transferRows;
    return [];
  };
  return { state, sql };
});
vi.mock("@neondatabase/serverless", () => ({ neon: () => db.sql }));

import { PostgresStore } from "../lib/server/store";

const TILL = "CAVX447AG2B4PHHMQ7LJXZM2UDY42FCHJF7UOLRW3FQ6ETH2WYIPFBR7";
const transfer = (id: string, muxedId: bigint | null) => ({
  eventId: id,
  txHash: "ab".repeat(32),
  ledger: 100,
  closedAt: 1_700_000_000,
  asset: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  from: "GAGPPSKP6I37K4V6QISLC2PBGAAQDXOA6W6TE5BRDXTFPCY5GBKO2SU7",
  to: TILL,
  amount: 12_345_678_901_234_567_890n,
  muxedId,
});

beforeEach(() => {
  db.state.statements.length = 0;
  db.state.syncRows = [];
  db.state.transferRows = [];
});

describe("PostgresStore", () => {
  it("returns null for a till it has never synced", async () => {
    expect(await new PostgresStore("postgres://x").load(TILL)).toBeNull();
  });

  it("reads rows back with exact bigint amounts and muxed ids", async () => {
    db.state.syncRows = [{ history_from: 5, last_ledger: 90, has_gap: true, backfilled: false }];
    db.state.transferRows = [
      { event_id: "e1", tx_hash: "t1", ledger: 7, closed_at: "1700000000", asset: "A", sender: "S", recipient: "R", amount: "12345678901234567890", muxed_id: "18446744073709551615" },
      { event_id: "e2", tx_hash: "t2", ledger: 8, closed_at: "1700000001", asset: "A", sender: "S", recipient: "R", amount: "1", muxed_id: null },
    ];
    const loaded = await new PostgresStore("postgres://x").load(TILL);
    expect(loaded).toMatchObject({ historyFrom: 5, lastLedger: 90, hasGap: true, backfilled: false });
    expect(loaded!.transfers[0]).toMatchObject({ amount: 12_345_678_901_234_567_890n, muxedId: 18_446_744_073_709_551_615n, closedAt: 1_700_000_000 });
    expect(loaded!.transfers[1]!.muxedId).toBeNull();
  });

  it("writes every transfer before the coverage row", async () => {
    const store = new PostgresStore("postgres://x");
    await store.save(TILL, [transfer("e1", 1n), transfer("e2", null)], { historyFrom: 1, lastLedger: 2, hasGap: false, backfilled: true });
    const writes = db.state.statements.filter((s) => s.text.startsWith("insert into"));
    expect(writes.map((s) => s.text.split(" ")[2])).toEqual(["obol_transfers", "obol_transfers", "obol_sync"]);
    expect(writes[0]!.values).toContain("12345678901234567890");
    expect(writes[1]!.values).toContain(null);
  });

  it("ignores transfers it already has, and never moves coverage backwards", async () => {
    const store = new PostgresStore("postgres://x");
    await store.save(TILL, [transfer("e1", 1n)], { historyFrom: 1, lastLedger: 2, hasGap: false, backfilled: false });
    const texts = db.state.statements.map((s) => s.text).join("\n");
    expect(texts).toContain("on conflict (event_id) do nothing");
    expect(texts).toContain("least(obol_sync.history_from, excluded.history_from)");
    expect(texts).toContain("greatest(obol_sync.last_ledger, excluded.last_ledger)");
    expect(texts).toContain("obol_sync.has_gap or excluded.has_gap");
  });

  it("creates its tables once, however many calls follow", async () => {
    const store = new PostgresStore("postgres://x");
    await store.load(TILL);
    await store.load(TILL);
    await store.save(TILL, [], { historyFrom: 1, lastLedger: 2, hasGap: false, backfilled: false });
    expect(db.state.statements.filter((s) => s.text.startsWith("create table")).length).toBe(2);
  });
});
