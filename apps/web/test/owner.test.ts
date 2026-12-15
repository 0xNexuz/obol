import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { parseRecipient, refundable, withinLimit } from "../lib/owner";

const base = { receivedOnTime: "0", receivedLate: "0", refunded: "0" };

describe("refundable", () => {
  it("is what arrived in time or late, minus refunds", () => {
    expect(refundable({ ...base, receivedOnTime: "100" })).toBe(100n);
    expect(refundable({ ...base, receivedOnTime: "60", receivedLate: "40" })).toBe(100n);
    expect(refundable({ receivedOnTime: "100", receivedLate: "0", refunded: "30" })).toBe(70n);
  });

  it("never goes below zero, even if more was refunded than counted", () => {
    expect(refundable({ receivedOnTime: "10", receivedLate: "0", refunded: "25" })).toBe(0n);
    expect(refundable(base)).toBe(0n);
  });

  it("handles amounts beyond 2^53", () => {
    expect(refundable({ receivedOnTime: "9007199254740993", receivedLate: "0", refunded: "1" })).toBe(9007199254740992n);
  });
});

describe("parseRecipient", () => {
  const account = Keypair.random().publicKey();
  const contract = StrKey.encodeContract(Buffer.alloc(32, 7));

  it("accepts accounts and contracts, trimming spaces", () => {
    expect(parseRecipient(` ${account} `)).toBe(account);
    expect(parseRecipient(contract)).toBe(contract);
  });

  it("rejects everything else, including W and M addresses and typos", () => {
    const typo = account.slice(0, -1) + (account.endsWith("A") ? "B" : "A");
    for (const bad of ["", "hello", typo, "W" + contract.slice(1), account.toLowerCase()]) {
      expect(() => parseRecipient(bad), bad).toThrow(/Stellar account address/);
    }
  });
});

describe("withinLimit", () => {
  it("allows up to the limit and rejects above it", () => {
    expect(() => withinLimit(5n, 5n, "x")).not.toThrow();
    expect(() => withinLimit(6n, 5n, "the vault holds")).toThrow("That is more than the vault holds.");
  });
});
