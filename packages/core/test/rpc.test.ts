import { Address, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { decodeInvoice, fetchTransfers, invoiceKey } from "../src/index.js";
import { TILL, XLM, sacTransferEvent } from "./helpers.js";

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const entry = (key: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(key), val });

/** The till's `Invoice` struct as Soroban stores it: a map with sorted keys. */
function storedInvoice(over: Record<string, xdr.ScVal> = {}): xdr.ScVal {
  const fields: Record<string, xdr.ScVal> = {
    amount: nativeToScVal(100_000_000n, { type: "i128" }),
    asset: new Address(XLM).toScVal(),
    details_hash: xdr.ScVal.scvBytes(Buffer.alloc(32, 1)),
    expires_at: nativeToScVal(1_798_000_000n, { type: "u64" }),
    refunded: nativeToScVal(0n, { type: "i128" }),
    voided: xdr.ScVal.scvBool(false),
    ...over,
  };
  return xdr.ScVal.scvMap(Object.entries(fields).map(([k, v]) => entry(k, v)));
}

describe("invoice storage", () => {
  it("builds the DataKey::Invoice(id) ledger key", () => {
    expect(scValToNative(invoiceKey(42n))).toEqual(["Invoice", 42n]);
    expect(invoiceKey(42n).toXDR("base64")).not.toBe(invoiceKey(43n).toXDR("base64"));
  });

  it("decodes a stored invoice", () => {
    expect(decodeInvoice(1n, storedInvoice())).toEqual({
      id: 1n,
      asset: XLM,
      amount: 100_000_000n,
      expiresAt: 1_798_000_000,
      voided: false,
      refunded: 0n,
    });
  });

  it("refuses an entry with the wrong shape", () => {
    expect(() => decodeInvoice(1n, xdr.ScVal.scvU32(1))).toThrow();
    expect(() => decodeInvoice(1n, storedInvoice({ amount: sym("lots") }))).toThrow(/unexpected/);
  });
});

const LATEST = 50_000;

/**
 * A fake RPC modelled on what public testnet did on 14 Dec 2026:
 * - a request spanning more than `maxSpan` ledgers is refused with -32001;
 * - a request without `endLedger` scans to the newest ledger, so it is
 *   refused too unless it starts close to the tip;
 * - at most `limit` events come back per request, with a cursor to continue.
 * `inclusiveEnd` makes `endLedger` inclusive, to prove the caller does not
 * depend on which way the server treats it.
 */
function fakeServer(
  events: rpc.Api.EventResponse[],
  { maxSpan = 10_000, inclusiveEnd = false }: { maxSpan?: number; inclusiveEnd?: boolean } = {},
) {
  const requests: rpc.Api.GetEventsRequest[] = [];
  const sorted = [...events].sort((a, b) => a.ledger - b.ledger);
  return {
    requests,
    async getLatestLedger() {
      return { sequence: LATEST } as rpc.Api.GetLatestLedgerResponse;
    },
    async getEvents(request: rpc.Api.GetEventsRequest): Promise<rpc.Api.GetEventsResponse> {
      requests.push(request);
      const limit = request.limit ?? 100;
      let candidates: rpc.Api.EventResponse[];
      if (request.cursor) {
        // Cursor = index of the next event in the full ordered list.
        candidates = sorted.slice(Number(request.cursor));
      } else {
        const start = request.startLedger!;
        const end = request.endLedger ?? LATEST + 1;
        if (end - start > maxSpan) {
          throw { code: -32001, message: "[-32001] request exceeded processing limit threshold" };
        }
        candidates = sorted.filter((e) => e.ledger >= start && (inclusiveEnd ? e.ledger <= end : e.ledger < end));
      }
      const page = candidates.slice(0, limit);
      const last = page[page.length - 1];
      return {
        events: page,
        cursor: last ? String(sorted.indexOf(last) + 1) : "",
        latestLedger: LATEST,
        oldestLedger: 1,
        latestLedgerCloseTime: "0",
        oldestLedgerCloseTime: "0",
      };
    },
  };
}

const asResponse = (e: ReturnType<typeof sacTransferEvent>) => e as unknown as rpc.Api.EventResponse;
const at = (ledger: number, id: string, muxedId = 1n) =>
  asResponse(sacTransferEvent({ id, amount: 1n, muxedId, ledger }));

describe("fetchTransfers", () => {
  it("filters on the transfer symbol and the till as recipient", async () => {
    const server = fakeServer([]);
    await fetchTransfers(server, TILL, 123);
    const first = server.requests[0]!;
    expect(first.startLedger).toBe(123);
    const topics = first.filters[0]!.topics![0]!;
    expect(topics).toHaveLength(4);
    expect(scValToNative(xdr.ScVal.fromXDR(topics[0]!, "base64"))).toBe("transfer");
    expect(topics[1]).toBe("*");
    expect(Address.fromScVal(xdr.ScVal.fromXDR(topics[2]!, "base64")).toString()).toBe(TILL);
  });

  // Regression, testnet 14 Dec 2026: a payment 120,000 ledgers after the start
  // was first missed (stopped at an empty page), then the open-ended follow-up
  // request was refused with -32001.
  it("finds a payment far from the start using only bounded requests", async () => {
    const server = fakeServer([at(47_500, "late")]);
    const { transfers, latestLedger } = await fetchTransfers(server, TILL, 1);
    expect(transfers.map((t) => t.eventId)).toEqual(["late"]);
    expect(latestLedger).toBe(LATEST);
    expect(server.requests.length).toBeGreaterThan(5);
    for (const r of server.requests) {
      expect(r.endLedger).toBeDefined();
      expect(r.endLedger! - r.startLedger!).toBeLessThanOrEqual(5_000);
    }
  });

  it("covers every ledger from the start to the newest, with no gaps", async () => {
    const server = fakeServer([]);
    await fetchTransfers(server, TILL, 7);
    let expected = 7;
    for (const r of server.requests) {
      expect(r.startLedger).toBe(expected);
      expected = r.endLedger!;
    }
    expect(expected).toBe(LATEST + 1);
  });

  it("includes payments in the first and the newest ledger", async () => {
    const { transfers } = await fetchTransfers(fakeServer([at(7, "first"), at(LATEST, "tip")]), TILL, 7);
    expect(transfers.map((t) => t.eventId)).toEqual(["first", "tip"]);
  });

  it("halves the window when the server refuses the work, and still finds everything", async () => {
    const server = fakeServer([at(300, "a"), at(20_000, "b"), at(49_999, "c")], { maxSpan: 1_000 });
    const { transfers } = await fetchTransfers(server, TILL, 1);
    expect(transfers.map((t) => t.eventId)).toEqual(["a", "b", "c"]);
  });

  it("gives up with the server's error if even the smallest window is refused", async () => {
    const server = fakeServer([], { maxSpan: 10 });
    await expect(fetchTransfers(server, TILL, 1)).rejects.toMatchObject({ code: -32001 });
  });

  it("does not swallow other errors", async () => {
    const server = fakeServer([]);
    server.getEvents = async () => {
      throw new Error("network down");
    };
    await expect(fetchTransfers(server, TILL, 1)).rejects.toThrow("network down");
  });

  it("keeps every transfer when one window holds more than a page", async () => {
    const events = Array.from({ length: 450 }, (_, i) => at(100 + i, `e${String(i).padStart(3, "0")}`, BigInt(i)));
    events.push(at(33_000, "far", 7n));
    const { transfers } = await fetchTransfers(fakeServer(events), TILL, 1);
    expect(transfers).toHaveLength(451);
    expect(new Set(transfers.map((t) => t.eventId)).size).toBe(451);
  });

  it("counts an event once even if the server treats endLedger as inclusive", async () => {
    // 5,001 is the first window's end when starting at ledger 1.
    const server = fakeServer([at(5_001, "edge")], { inclusiveEnd: true });
    const { transfers } = await fetchTransfers(server, TILL, 1);
    expect(transfers.map((t) => t.eventId)).toEqual(["edge"]);
  });

  it("drops events that are malformed or addressed elsewhere", async () => {
    const elsewhere = asResponse(sacTransferEvent({ id: "a", amount: 1n, to: XLM }));
    const broken = asResponse(sacTransferEvent({ id: "b", amount: 0n }));
    const good = asResponse(sacTransferEvent({ id: "c", amount: 9n, muxedId: 1n }));
    const { transfers } = await fetchTransfers(fakeServer([elsewhere, broken, good]), TILL, 1);
    expect(transfers.map((t) => t.eventId)).toEqual(["c"]);
  });
});
