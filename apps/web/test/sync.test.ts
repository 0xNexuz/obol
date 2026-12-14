import { Address, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { MemoryStore } from "../lib/server/store";
import { syncTill, type ChainSource } from "../lib/server/sync";

const TILL = "CC3OIBTDIQRCS5EJHXVR2ALHGKWZ4EETB3YY3LHECROCL3T65RCYYBHZ";
const XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const OWNER = "GDRMAYOGL4NC4BPF4KMBWY4OUJDYJ26CVQB3RKPKIBJBAYOQSPCYNDJJ";

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const entry = (key: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(key), val });

function payment(id: string, ledger: number, amount: bigint, muxedId: bigint) {
  return {
    id,
    txHash: `tx-${id}`,
    ledger,
    ledgerClosedAt: "2026-12-14T09:44:00Z",
    contractId: XLM,
    topic: [sym("transfer"), new Address(OWNER).toScVal(), new Address(TILL).toScVal(), nativeToScVal("native")],
    value: xdr.ScVal.scvMap([
      entry("amount", i128(amount)),
      entry("to_muxed_id", nativeToScVal(muxedId, { type: "u64" })),
    ]),
  } as unknown as rpc.Api.EventResponse;
}

/** A small fake chain: one till with `invoiceCount` invoices of 100 units each. */
function fakeChain(opts: { invoiceCount: number; oldest: number; latest: number }) {
  const state = { ...opts, events: [] as rpc.Api.EventResponse[], eventRequests: [] as number[], ranges: [] as [number, number][] };
  const wrap = (val: xdr.ScVal) =>
    ({ val: { type: "contractData", contractData: { val } } }) as unknown as rpc.Api.LedgerEntryResult;
  const server: ChainSource = {
    async getHealth() {
      return { status: "healthy", oldestLedger: state.oldest, latestLedger: state.latest } as rpc.Api.GetHealthResponse;
    },
    async getEvents(request) {
      const start = request.startLedger!;
      const end = request.endLedger!;
      state.eventRequests.push(start);
      state.ranges.push([start, end]);
      if (start < state.oldest) throw { code: -32600, message: "startLedger must be within the ledger range" };
      return {
        events: state.events.filter((e) => e.ledger >= start && e.ledger < end),
        cursor: "",
        latestLedger: state.latest,
        oldestLedger: state.oldest,
        latestLedgerCloseTime: "0",
        oldestLedgerCloseTime: "0",
      };
    },
    async getContractData(_contract, key) {
      if (key.type === "scvLedgerKeyContractInstance") {
        return wrap(
          xdr.ScVal.scvContractInstance(
            new xdr.ScContractInstance({
              executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32, 9)),
              storage: [new xdr.ScMapEntry({ key: xdr.ScVal.scvVec([sym("Owner")]), val: new Address(OWNER).toScVal() })],
            }),
          ),
        );
      }
      const [name, id] = scValToNative(key) as [string, bigint?];
      if (name === "InvoiceCount") return wrap(nativeToScVal(BigInt(state.invoiceCount), { type: "u64" }));
      if (id === undefined || id < 1n || id > BigInt(state.invoiceCount)) throw { code: 404 };
      return wrap(
        xdr.ScVal.scvMap([
          entry("amount", i128(100n)),
          entry("asset", new Address(XLM).toScVal()),
          entry("details_hash", xdr.ScVal.scvBytes(Buffer.alloc(32, Number(id)))),
          entry("expires_at", nativeToScVal(4_000_000_000n, { type: "u64" })),
          entry("refunded", i128(0n)),
          entry("voided", xdr.ScVal.scvBool(false)),
        ]),
      );
    },
  };
  return { state, server };
}

const NOW = 1_800_000_000;
const statuses = (view: Awaited<ReturnType<typeof syncTill>>) => view.invoices.map((i) => i.status);

describe("syncTill", () => {
  it("reports owner, invoices and statuses on the first sync", async () => {
    const { state, server } = fakeChain({ invoiceCount: 2, oldest: 1_000, latest: 9_000 });
    state.events.push(payment("a", 5_000, 100n, 1n));
    const view = await syncTill(TILL, server, new MemoryStore(), NOW);
    expect(view.owner).toBe(OWNER);
    expect(statuses(view)).toEqual(["paid", "unpaid"]);
    expect(view.invoices[0]).toMatchObject({ id: "1", amount: "100", receivedOnTime: "100", detailsHash: "01".repeat(32) });
    expect(view.invoices[0]!.payments[0]!.txHash).toBe("tx-a");
    expect(view).toMatchObject({
      historyFrom: 1_020,
      latestLedger: 9_000,
      storage: "memory",
      historyGap: false,
      backfilling: false,
    });
  });

  it("later syncs fetch only new ledgers and keep what was already seen", async () => {
    const { state, server } = fakeChain({ invoiceCount: 2, oldest: 1_000, latest: 9_000 });
    const store = new MemoryStore();
    state.events.push(payment("a", 5_000, 100n, 1n));
    await syncTill(TILL, server, store, NOW);

    state.latest = 9_500;
    state.events.push(payment("b", 9_200, 60n, 2n));
    state.eventRequests.length = 0;
    const view = await syncTill(TILL, server, store, NOW);
    expect(state.eventRequests).toEqual([9_001]);
    expect(statuses(view)).toEqual(["paid", "partial"]);
    expect(view.latestLedger).toBe(9_500);
  });

  // The reason the store exists: the chain forgets, the app must not.
  it("still shows a payment after the RPC server has dropped its event", async () => {
    const { state, server } = fakeChain({ invoiceCount: 1, oldest: 1_000, latest: 9_000 });
    const store = new MemoryStore();
    state.events.push(payment("a", 5_000, 100n, 1n));
    await syncTill(TILL, server, store, NOW);

    state.oldest = 8_000; // ledger 5,000 is now outside retention
    state.latest = 9_100;
    state.events.length = 0;
    const view = await syncTill(TILL, server, store, NOW);
    expect(statuses(view)).toEqual(["paid"]);
    expect(view.historyGap).toBe(false);
    expect(view.historyFrom).toBe(1_020);
  });

  it("flags a gap when ledgers were lost between syncs, and keeps flagging it", async () => {
    const { state, server } = fakeChain({ invoiceCount: 1, oldest: 1_000, latest: 9_000 });
    const store = new MemoryStore();
    await syncTill(TILL, server, store, NOW);

    state.oldest = 50_000; // everything from 9,001 to 49,999 was never read
    state.latest = 60_000;
    state.eventRequests.length = 0;
    const view = await syncTill(TILL, server, store, NOW);
    expect(view.historyGap).toBe(true);
    expect(state.eventRequests[0]).toBe(50_020);

    state.latest = 60_010;
    expect((await syncTill(TILL, server, store, NOW)).historyGap).toBe(true);
  });

  // Vercel cut the first deployment off at 60 seconds because the first
  // sync tried to read a whole week of ledgers in one request.
  describe("on a long history", () => {
    const long = () => fakeChain({ invoiceCount: 2, oldest: 1_000, latest: 121_000 });

    it("answers from recent ledgers first, then backfills across requests", async () => {
      const { state, server } = long();
      const store = new MemoryStore();
      state.events.push(payment("old", 30_000, 100n, 1n), payment("new", 119_000, 100n, 2n));

      // No time for backfill on the first request.
      const first = await syncTill(TILL, server, store, NOW, { budgetMs: 0 });
      expect(statuses(first)).toEqual(["unpaid", "paid"]);
      expect(first).toMatchObject({ backfilling: true, historyFrom: 111_001, latestLedger: 121_000 });
      expect(Math.min(...state.eventRequests)).toBe(111_001);

      // One step per request with a clock that runs out after a single step.
      let view = first;
      for (let i = 0; i < 20 && view.backfilling; i++) {
        let calls = 0;
        const requestsBefore = state.ranges.length;
        // Time "runs out" after the first backfill step.
        view = await syncTill(TILL, server, store, NOW, { budgetMs: 10, clock: () => (calls++ < 2 ? 0 : 100) });
        expect(state.ranges.length - requestsBefore).toBeLessThanOrEqual(5);
      }
      expect(view.backfilling).toBe(false);
      expect(view.historyFrom).toBe(1_020);
      expect(statuses(view)).toEqual(["paid", "paid"]);
    });

    it("finishes the whole backfill in one request when there is time", async () => {
      const { state, server } = long();
      state.events.push(payment("old", 30_000, 100n, 1n));
      const view = await syncTill(TILL, server, new MemoryStore(), NOW, { budgetMs: 60_000 });
      expect(view).toMatchObject({ backfilling: false, historyFrom: 1_020 });
      expect(statuses(view)).toEqual(["paid", "unpaid"]);
    });

    it("reads every ledger from the retention edge to the tip exactly once overall", async () => {
      const { state, server } = long();
      const store = new MemoryStore();
      let view = await syncTill(TILL, server, store, NOW, { budgetMs: 0 });
      while (view.backfilling) view = await syncTill(TILL, server, store, NOW, { budgetMs: 60_000 });
      const ranges = state.ranges.sort((a, b) => a[0] - b[0]);
      let expected = 1_020;
      for (const [start, end] of ranges) {
        expect(start).toBe(expected);
        expected = end;
      }
      expect(expected).toBe(121_001);
    });

    it("stops backfilling at the retention edge even if it moves forward meanwhile", async () => {
      const { state, server } = long();
      const store = new MemoryStore();
      await syncTill(TILL, server, store, NOW, { budgetMs: 0 });
      state.oldest = 115_000; // everything older than what we hold is now gone
      const view = await syncTill(TILL, server, store, NOW, { budgetMs: 60_000 });
      expect(view.backfilling).toBe(false);
      expect(view.historyGap).toBe(false);
    });
  });

  it("counts a payment once even if a ledger is read twice", async () => {
    const { state, server } = fakeChain({ invoiceCount: 1, oldest: 1_000, latest: 9_000 });
    const store = new MemoryStore();
    state.events.push(payment("a", 9_000, 100n, 1n));
    await syncTill(TILL, server, store, NOW);
    await store.save(TILL, [], { historyFrom: 1_020, lastLedger: 8_990, hasGap: false, backfilled: true });
    const view = await syncTill(TILL, server, store, NOW);
    expect(view.invoices[0]).toMatchObject({ status: "paid", receivedOnTime: "100", excess: "0" });
  });
});
