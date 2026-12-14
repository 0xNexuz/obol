import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { decodeTransfer } from "../src/index.js";
import { PAYER, TILL, XLM, sacTransferEvent } from "./helpers.js";

describe("decodeTransfer", () => {
  it("decodes a payment to a W address (the shape seen on testnet)", () => {
    const t = decodeTransfer(sacTransferEvent({ amount: 100_000_000n, muxedId: 1n }));
    expect(t).toEqual({
      eventId: "0000000001-0000000001",
      txHash: "9f99b3426a02ca86e20e277a6259608cc7178baffce51662a9c0bc0a5da19e1f",
      ledger: 100,
      closedAt: Date.UTC(2026, 11, 14, 9, 44, 0) / 1000,
      asset: XLM,
      from: PAYER,
      to: TILL,
      amount: 100_000_000n,
      muxedId: 1n,
    });
  });

  it("decodes a payment to the plain address as having no id", () => {
    const t = decodeTransfer(sacTransferEvent({ amount: 5n }));
    expect(t?.amount).toBe(5n);
    expect(t?.muxedId).toBeNull();
  });

  it("keeps the full u64 range of ids", () => {
    const t = decodeTransfer(sacTransferEvent({ amount: 1n, muxedId: 2n ** 64n - 1n }));
    expect(t?.muxedId).toBe(2n ** 64n - 1n);
  });

  it("ignores a text memo: only a u64 names an invoice", () => {
    const event = sacTransferEvent({ amount: 7n });
    event.value = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("amount"), val: nativeToScVal(7n, { type: "i128" }) }),
      new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("to_muxed_id"), val: nativeToScVal("1") }),
    ]);
    expect(decodeTransfer(event)).toMatchObject({ amount: 7n, muxedId: null });
  });

  it("returns null for events that are not usable transfers", () => {
    const other = sacTransferEvent({ amount: 1n });
    other.topic[0] = xdr.ScVal.scvSymbol("mint");
    expect(decodeTransfer(other)).toBeNull();

    const short = sacTransferEvent({ amount: 1n });
    short.topic = short.topic.slice(0, 2);
    expect(decodeTransfer(short)).toBeNull();

    const zero = sacTransferEvent({ amount: 0n });
    expect(decodeTransfer(zero)).toBeNull();

    const negative = sacTransferEvent({ amount: -5n, muxedId: 1n });
    expect(decodeTransfer(negative)).toBeNull();

    const noAmount = sacTransferEvent({ amount: 1n });
    noAmount.value = xdr.ScVal.scvMap([]);
    expect(decodeTransfer(noAmount)).toBeNull();

    const badTime = sacTransferEvent({ amount: 1n, closedAt: "not a date" });
    expect(decodeTransfer(badTime)).toBeNull();

    const badTopic = sacTransferEvent({ amount: 1n });
    badTopic.topic[1] = xdr.ScVal.scvU32(9);
    expect(decodeTransfer(badTopic)).toBeNull();
  });
});
