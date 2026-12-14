import { describe, expect, it } from "vitest";
import { formatAmount, parseAmount } from "../lib/money";

describe("parseAmount", () => {
  it("converts decimals to base units exactly", () => {
    expect(parseAmount("10", 7)).toBe(100_000_000n);
    expect(parseAmount("12.5", 7)).toBe(125_000_000n);
    expect(parseAmount("0.0000001", 7)).toBe(1n);
    expect(parseAmount(" 3.10 ", 7)).toBe(31_000_000n);
    // A value that floating point cannot hold exactly.
    expect(parseAmount("0.1", 7) + parseAmount("0.2", 7)).toBe(parseAmount("0.3", 7));
    expect(parseAmount("123456789012.1234567", 7)).toBe(1_234_567_890_121_234_567n);
  });

  it("rejects anything that is not a positive plain decimal", () => {
    for (const bad of ["", "abc", "-5", "1e3", "1,000", ".5", "5.", "0", "0.0", "1.12345678", "+1", "0x10", "1 2"]) {
      expect(() => parseAmount(bad, 7), bad).toThrow();
    }
    expect(() => parseAmount("9".repeat(40), 7)).toThrow(/too large/);
  });
});

describe("formatAmount", () => {
  it("is the inverse of parseAmount", () => {
    for (const text of ["10", "12.5", "0.0000001", "1,234,567.89"]) {
      expect(formatAmount(parseAmount(text.replace(/,/g, ""), 7), 7)).toBe(text);
    }
    expect(formatAmount(0n, 7)).toBe("0");
    expect(formatAmount(-125_000_000n, 7)).toBe("-12.5");
  });
});
