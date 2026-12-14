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

/** A fake RPC that serves `events` in pages and records each request. */
function fakeServer(events: rpc.Api.EventResponse[]) {
  const requests: rpc.Api.GetEventsRequest[] = [];
  return {
    requests,
    async getEvents(request: rpc.Api.GetEventsRequest): Promise<rpc.Api.GetEventsResponse> {
      requests.push(request);
      const start = request.cursor ? Number(request.cursor) : 0;
      const limit = request.limit ?? 100;
      return {
        events: events.slice(start, start + limit),
        cursor: String(start + limit),
        latestLedger: 500,
        oldestLedger: 1,
        latestLedgerCloseTime: "0",
        oldestLedgerCloseTime: "0",
      };
    },
  };
}

const asResponse = (e: ReturnType<typeof sacTransferEvent>) => e as unknown as rpc.Api.EventResponse;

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

  it("follows the cursor until a short page and keeps every transfer", async () => {
    const events = Array.from({ length: 450 }, (_, i) =>
      asResponse(sacTransferEvent({ id: `e${i}`, amount: 1n, muxedId: BigInt(i) })),
    );
    const server = fakeServer(events);
    const { transfers, latestLedger } = await fetchTransfers(server, TILL, 1);
    expect(transfers).toHaveLength(450);
    expect(new Set(transfers.map((t) => t.eventId)).size).toBe(450);
    expect(server.requests).toHaveLength(3);
    expect(server.requests[1]!.cursor).toBe("200");
    expect(server.requests[1]!.startLedger).toBeUndefined();
    expect(latestLedger).toBe(500);
  });

  it("drops events that are malformed or addressed elsewhere", async () => {
    const elsewhere = asResponse(sacTransferEvent({ id: "a", amount: 1n, to: XLM }));
    const broken = asResponse(sacTransferEvent({ id: "b", amount: 0n }));
    const good = asResponse(sacTransferEvent({ id: "c", amount: 9n, muxedId: 1n }));
    const { transfers } = await fetchTransfers(fakeServer([elsewhere, broken, good]), TILL, 1);
    expect(transfers.map((t) => t.eventId)).toEqual(["c"]);
  });
});
