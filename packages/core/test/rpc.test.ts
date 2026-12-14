import { Address, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import {
  decodeInvoice,
  decodeOwner,
  fetchInvoiceCount,
  fetchInvoices,
  fetchTransfers,
  invoiceCountKey,
  invoiceKey,
} from "../src/index";
import { TILL, XLM, sacTransferEvent } from "./helpers";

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
      detailsHash: "01".repeat(32),
      voided: false,
      refunded: 0n,
    });
  });

  it("refuses an entry with the wrong shape", () => {
    expect(() => decodeInvoice(1n, xdr.ScVal.scvU32(1))).toThrow();
    expect(() => decodeInvoice(1n, storedInvoice({ amount: sym("lots") }))).toThrow(/unexpected/);
    expect(() =>
      decodeInvoice(1n, storedInvoice({ details_hash: xdr.ScVal.scvBytes(Buffer.alloc(31, 1)) })),
    ).toThrow(/unexpected/);
  });
});

describe("decodeOwner", () => {
  const OWNER = "GDRMAYOGL4NC4BPF4KMBWY4OUJDYJ26CVQB3RKPKIBJBAYOQSPCYNDJJ";
  const instance = (storage: xdr.ScMapEntry[] | null) =>
    xdr.ScVal.scvContractInstance(
      new xdr.ScContractInstance({
        executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32, 9)),
        storage,
      }),
    );
  const key = (name: string) => xdr.ScVal.scvVec([sym(name)]);

  it("reads the owner from instance storage", () => {
    const value = instance([
      new xdr.ScMapEntry({ key: key("PendingOwner"), val: new Address(TILL).toScVal() }),
      new xdr.ScMapEntry({ key: key("Owner"), val: new Address(OWNER).toScVal() }),
    ]);
    expect(decodeOwner(value)).toBe(OWNER);
  });

  it("refuses a contract that is not a till", () => {
    expect(() => decodeOwner(instance(null))).toThrow(/not an Obol till/);
    expect(() => decodeOwner(instance([]))).toThrow(/not an Obol till/);
    expect(() => decodeOwner(xdr.ScVal.scvU32(1))).toThrow(/instance/);
  });
});

/** A fake till storage: answers `getContractData` from a map of invoices. */
function fakeStorage(invoiceCount: number | null, opts: { failOn?: bigint } = {}) {
  const reads: string[] = [];
  return {
    reads,
    async getContractData(_contract: unknown, key: xdr.ScVal): Promise<rpc.Api.LedgerEntryResult> {
      const native = scValToNative(key) as [string, bigint?];
      reads.push(native.join(":"));
      const wrap = (val: xdr.ScVal) =>
        ({ val: { type: "contractData", contractData: { val } } }) as unknown as rpc.Api.LedgerEntryResult;
      if (native[0] === "InvoiceCount") {
        if (invoiceCount === null) throw { code: 404, message: "Contract data not found" };
        return wrap(nativeToScVal(BigInt(invoiceCount), { type: "u64" }));
      }
      const id = native[1]!;
      if (id === opts.failOn) throw new Error("rpc unavailable");
      if (invoiceCount === null || id < 1n || id > BigInt(invoiceCount)) {
        throw { code: 404, message: "Contract data not found" };
      }
      return wrap(storedInvoice({ amount: nativeToScVal(id * 10n, { type: "i128" }) }));
    },
  };
}

describe("listing invoices from chain storage", () => {
  it("builds the DataKey::InvoiceCount ledger key", () => {
    expect(scValToNative(invoiceCountKey())).toEqual(["InvoiceCount"]);
  });

  it("reads a till with no invoices as empty", async () => {
    expect(await fetchInvoiceCount(fakeStorage(null), TILL)).toBe(0n);
    expect(await fetchInvoices(fakeStorage(null), TILL)).toEqual([]);
    expect(await fetchInvoices(fakeStorage(0), TILL)).toEqual([]);
  });

  it("returns every invoice once, in id order, across batches", async () => {
    const storage = fakeStorage(19);
    const invoices = await fetchInvoices(storage, TILL);
    expect(invoices.map((i) => i.id)).toEqual(Array.from({ length: 19 }, (_, i) => BigInt(i + 1)));
    expect(invoices[18]!.amount).toBe(190n);
    expect(storage.reads.filter((r) => r.startsWith("Invoice:"))).toHaveLength(19);
  });

  it("fails loudly rather than returning a partial list", async () => {
    await expect(fetchInvoices(fakeStorage(5, { failOn: 4n }), TILL)).rejects.toThrow("rpc unavailable");
  });

  it("does not treat other errors as an empty till", async () => {
    const broken = {
      async getContractData(): Promise<rpc.Api.LedgerEntryResult> {
        throw new Error("network down");
      },
    };
    await expect(fetchInvoiceCount(broken, TILL)).rejects.toThrow("network down");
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
    async getHealth() {
      return { status: "healthy", latestLedger: LATEST, oldestLedger: 1 } as rpc.Api.GetHealthResponse;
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
    // Windows are read in parallel, so check coverage, not order.
    const ranges = server.requests.map((r) => [r.startLedger!, r.endLedger!] as const).sort((a, b) => a[0] - b[0]);
    let expected = 7;
    for (const [start, end] of ranges) {
      expect(start).toBe(expected);
      expected = end;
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

  it("keeps splitting down to small ranges before giving up", async () => {
    const server = fakeServer([at(300, "a"), at(49_999, "c")], { maxSpan: 40 });
    const { transfers } = await fetchTransfers(server, TILL, 48_000);
    expect(transfers.map((t) => t.eventId)).toEqual(["c"]);
  });

  it("gives up with the server's error if even a single ledger is refused", async () => {
    const server = fakeServer([], { maxSpan: 0 });
    await expect(fetchTransfers(server, TILL, 49_990)).rejects.toMatchObject({ code: -32001 });
  });

  it("reads only up to endLedger when one is given", async () => {
    const server = fakeServer([at(100, "in"), at(200, "edge"), at(201, "out")]);
    const { transfers, latestLedger } = await fetchTransfers(server, TILL, 50, { endLedger: 200 });
    expect(transfers.map((t) => t.eventId)).toEqual(["in", "edge"]);
    expect(latestLedger).toBe(200);
    expect(Math.max(...server.requests.map((r) => r.endLedger!))).toBe(201);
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
