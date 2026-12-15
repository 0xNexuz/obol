import { StrKey } from "@stellar/stellar-sdk";
import type { InvoiceView } from "./view";

/**
 * What the vault still holds for an invoice: the payments that count towards
 * it, minus what the owner already refunded. Never negative. The contract does
 * not enforce this limit (it cannot see payments), so the app applies it.
 */
export function refundable(invoice: Pick<InvoiceView, "receivedOnTime" | "receivedLate" | "refunded">): bigint {
  const left = BigInt(invoice.receivedOnTime) + BigInt(invoice.receivedLate) - BigInt(invoice.refunded);
  return left > 0n ? left : 0n;
}

/** A Stellar account (G...) or contract (C...) address, trimmed. Throws a readable message otherwise. */
export function parseRecipient(input: string): string {
  const address = input.trim();
  if (!StrKey.isValidEd25519PublicKey(address) && !StrKey.isValidContract(address)) {
    throw new Error("Enter a Stellar account address (starts with G) or a contract address (starts with C).");
  }
  return address;
}

/** Throws unless `amount` is within `available`. `what` finishes the sentence "That is more than ...". */
export function withinLimit(amount: bigint, available: bigint, what: string): void {
  if (amount > available) throw new Error(`That is more than ${what}.`);
}
