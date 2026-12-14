import { describe, expect, it } from "vitest";
import { invoiceAddress, parseInvoiceAddress } from "../src/index.js";

// The till deployed on testnet on 14 Dec 2026 and the address invoice 1 was paid at.
const TILL = "CCK6VIRC7X65SWKEMH3KWLAX6IB7XWD2DP3SOA4M42OKPXWFEM3KXO6G";
const INVOICE_1 = "WCK6VIRC7X65SWKEMH3KWLAX6IB7XWD2DP3SOA4M42OKPXWFEM3KWAAAAAAAAAAAAFH3O";

describe("invoiceAddress", () => {
  it("matches the address that was paid on testnet", () => {
    expect(invoiceAddress(TILL, 1n)).toBe(INVOICE_1);
  });

  it("round-trips ids across the u64 range", () => {
    for (const id of [0n, 1n, 42n, 2n ** 32n, 2n ** 64n - 1n]) {
      const address = invoiceAddress(TILL, id);
      expect(address).toHaveLength(69);
      expect(address.startsWith("W")).toBe(true);
      expect(parseInvoiceAddress(address)).toEqual({ tillContractId: TILL, invoiceId: id });
    }
  });

  it("gives every invoice a different address", () => {
    expect(invoiceAddress(TILL, 1n)).not.toBe(invoiceAddress(TILL, 2n));
  });

  it("rejects ids outside u64 and non-contract addresses", () => {
    expect(() => invoiceAddress(TILL, -1n)).toThrow(/u64/);
    expect(() => invoiceAddress(TILL, 2n ** 64n)).toThrow(/u64/);
    expect(() => invoiceAddress("GDRMAYOGL4NC4BPF4KMBWY4OUJDYJ26CVQB3RKPKIBJBAYOQSPCYNDJJ", 1n)).toThrow(
      /contract/,
    );
  });

  it("rejects a corrupted W address", () => {
    const corrupted = INVOICE_1.slice(0, -1) + (INVOICE_1.endsWith("A") ? "B" : "A");
    expect(() => parseInvoiceAddress(corrupted)).toThrow();
    expect(() => parseInvoiceAddress(TILL)).toThrow(/muxed/);
  });
});
