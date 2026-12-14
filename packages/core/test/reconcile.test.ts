import { describe, expect, it } from "vitest";
import { reconcile, type Invoice } from "../src/index";
import { TILL, USDC, XLM, transfer } from "./helpers";

const invoice = (over: Partial<Invoice> = {}): Invoice => ({
  id: 1n,
  asset: XLM,
  amount: 100n,
  expiresAt: 2_000,
  detailsHash: "00".repeat(32),
  voided: false,
  refunded: 0n,
  ...over,
});

const NOW = 1_500;
const one = (inv: Invoice, transfers: Parameters<typeof reconcile>[2], now = NOW) =>
  reconcile(TILL, [inv], transfers, now).invoices[0]!;

describe("reconcile: status", () => {
  it("unpaid, then expired once the deadline passes", () => {
    expect(one(invoice(), []).status).toBe("unpaid");
    expect(one(invoice(), [], 2_000).status).toBe("unpaid");
    expect(one(invoice(), [], 2_001).status).toBe("expired");
  });

  it("paid on an exact payment", () => {
    const r = one(invoice(), [transfer({ amount: 100n })]);
    expect(r).toMatchObject({ status: "paid", receivedOnTime: 100n, outstanding: 0n, excess: 0n });
  });

  it("partial, then paid when the rest arrives", () => {
    const first = transfer({ amount: 60n });
    expect(one(invoice(), [first])).toMatchObject({ status: "partial", outstanding: 40n });
    const r = one(invoice(), [first, transfer({ amount: 40n })]);
    expect(r).toMatchObject({ status: "paid", receivedOnTime: 100n });
    expect(r.payments).toHaveLength(2);
  });

  it("overpaid reports the excess", () => {
    expect(one(invoice(), [transfer({ amount: 130n })])).toMatchObject({
      status: "overpaid",
      excess: 30n,
      outstanding: 0n,
    });
  });

  it("a payment in the deadline ledger is on time; one second later is late", () => {
    expect(one(invoice(), [transfer({ amount: 100n, closedAt: 2_000 })], 3_000).status).toBe("paid");
    expect(one(invoice(), [transfer({ amount: 100n, closedAt: 2_001 })], 3_000)).toMatchObject({
      status: "paid_late",
      receivedOnTime: 0n,
      receivedLate: 100n,
    });
  });

  it("part on time and the rest late is paid_late, not paid", () => {
    const r = one(
      invoice(),
      [transfer({ amount: 70n, closedAt: 1_000 }), transfer({ amount: 30n, closedAt: 2_500 })],
      3_000,
    );
    expect(r).toMatchObject({ status: "paid_late", receivedOnTime: 70n, receivedLate: 30n });
  });

  it("a late part-payment stays partial, not expired", () => {
    expect(one(invoice(), [transfer({ amount: 10n, closedAt: 2_500 })], 3_000)).toMatchObject({
      status: "partial",
      outstanding: 90n,
    });
  });

  it("voided wins, but money received is still listed", () => {
    const r = one(invoice({ voided: true }), [transfer({ amount: 100n })]);
    expect(r).toMatchObject({ status: "voided", receivedOnTime: 100n });
  });

  it("refunded is reported and does not change the status", () => {
    expect(one(invoice({ refunded: 100n }), [transfer({ amount: 100n })]).status).toBe("paid");
  });
});

describe("reconcile: what does not count", () => {
  it("the wrong asset never pays an invoice", () => {
    const r = one(invoice(), [transfer({ amount: 100n, asset: USDC })]);
    expect(r).toMatchObject({ status: "unpaid", receivedOnTime: 0n, outstanding: 100n });
    expect(r.wrongAsset).toHaveLength(1);
    expect(r.payments).toHaveLength(0);
  });

  it("the same event delivered twice counts once", () => {
    const t = transfer({ amount: 100n });
    const r = one(invoice(), [t, { ...t }, t]);
    expect(r).toMatchObject({ status: "paid", receivedOnTime: 100n, excess: 0n });
    expect(r.payments).toHaveLength(1);
  });

  it("two real payments of the same amount both count", () => {
    const r = one(invoice(), [transfer({ amount: 100n }), transfer({ amount: 100n })]);
    expect(r).toMatchObject({ status: "overpaid", excess: 100n });
  });

  it("transfers to some other contract are ignored entirely", () => {
    const r = reconcile(TILL, [invoice()], [transfer({ amount: 100n, to: XLM })], NOW);
    expect(r.invoices[0]!.status).toBe("unpaid");
    expect(r.unmatched).toHaveLength(0);
  });

  it("a payment for one invoice never pays another", () => {
    const r = reconcile(
      TILL,
      [invoice({ id: 1n }), invoice({ id: 2n })],
      [transfer({ amount: 100n, muxedId: 2n })],
      NOW,
    );
    expect(r.invoices.map((i) => [i.invoice.id, i.status])).toEqual([
      [1n, "unpaid"],
      [2n, "paid"],
    ]);
  });
});

describe("reconcile: unmatched money", () => {
  it("lists payments with no id and payments to an unknown id", () => {
    const noId = transfer({ amount: 5n, muxedId: null });
    const unknown = transfer({ amount: 6n, muxedId: 999n });
    const r = reconcile(TILL, [invoice()], [noId, unknown], NOW);
    expect(r.unmatched).toEqual([noId, unknown]);
    expect(r.invoices[0]!.status).toBe("unpaid");
  });
});

describe("reconcile: properties", () => {
  it("does not depend on the order transfers arrive in", () => {
    const ts = [
      transfer({ amount: 30n }),
      transfer({ amount: 30n, closedAt: 2_500 }),
      transfer({ amount: 50n }),
      transfer({ amount: 9n, muxedId: null }),
    ];
    const a = reconcile(TILL, [invoice()], ts, 3_000);
    const b = reconcile(TILL, [invoice()], [...ts].reverse(), 3_000);
    expect(b).toEqual(a);
  });

  it("every counted unit is accounted for exactly once", () => {
    const ts = [
      transfer({ amount: 70n, muxedId: 1n }),
      transfer({ amount: 40n, muxedId: 2n, closedAt: 9_999 }),
      transfer({ amount: 11n, muxedId: 2n, asset: USDC }),
      transfer({ amount: 3n, muxedId: null }),
      transfer({ amount: 8n, muxedId: 77n }),
    ];
    const r = reconcile(TILL, [invoice({ id: 1n }), invoice({ id: 2n })], ts, NOW);
    const sum = (xs: { amount: bigint }[]) => xs.reduce((n, x) => n + x.amount, 0n);
    const counted =
      r.invoices.reduce((n, i) => n + sum(i.payments) + sum(i.wrongAsset), 0n) + sum(r.unmatched);
    expect(counted).toBe(sum(ts));
    for (const i of r.invoices) {
      expect(i.receivedOnTime + i.receivedLate).toBe(sum(i.payments));
      expect(i.outstanding >= 0n && i.excess >= 0n).toBe(true);
      expect(i.outstanding === 0n || i.excess === 0n).toBe(true);
    }
  });

  it("rejects a duplicated invoice id rather than guessing", () => {
    expect(() => reconcile(TILL, [invoice(), invoice()], [], NOW)).toThrow(/duplicate/);
  });
});
