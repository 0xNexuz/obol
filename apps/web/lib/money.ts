/**
 * Decimal strings to and from integer base units, with no floating point.
 * `parseAmount("12.5", 7)` is `125000000n`.
 */
export function parseAmount(input: string, decimals: number): bigint {
  const text = input.trim();
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error("Enter an amount like 25 or 12.50");
  const [whole = "0", fraction = ""] = text.split(".");
  if (fraction.length > decimals) {
    throw new Error(`Use at most ${decimals} decimal places`);
  }
  const units = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
  if (units <= 0n) throw new Error("Amount must be more than zero");
  // The contract stores amounts as i128; stay far inside that.
  if (units >= 2n ** 100n) throw new Error("Amount is too large");
  return units;
}

/** `formatAmount(125000000n, 7)` is `"12.5"`. Trailing zeros are dropped. */
export function formatAmount(units: bigint, decimals: number): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const base = 10n ** BigInt(decimals);
  const whole = (abs / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}
