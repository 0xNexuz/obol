import type { Transfer } from "./events";

/** An invoice's public terms, as stored by the till contract. */
export interface Invoice {
  id: bigint;
  asset: string;
  amount: bigint;
  /** Seconds since the Unix epoch. A payment in a later ledger is late. */
  expiresAt: number;
  /** SHA-256 of the off-chain invoice details, as lowercase hex. */
  detailsHash: string;
  voided: boolean;
  refunded: bigint;
}

export type InvoiceStatus =
  | "unpaid" //    nothing received, not yet expired
  | "expired" //   nothing received in time, and the deadline has passed
  | "partial" //   some received, less than the amount due
  | "paid" //      exactly the amount due, received in time
  | "overpaid" //  more than the amount due, received in time
  | "paid_late" // covered, but only by counting payments after the deadline
  | "voided"; //   cancelled by the owner (any money received is listed)

export interface InvoiceResult {
  invoice: Invoice;
  status: InvoiceStatus;
  /** Right asset, at or before the deadline. */
  receivedOnTime: bigint;
  /** Right asset, after the deadline. */
  receivedLate: bigint;
  /** Amount still owed, counting late payments. Never negative. */
  outstanding: bigint;
  /** Amount received above the amount due, counting late payments. */
  excess: bigint;
  payments: Transfer[];
  /** Transfers that named this invoice but paid in a different asset. */
  wrongAsset: Transfer[];
}

export interface Reconciliation {
  invoices: InvoiceResult[];
  /**
   * Transfers to the till that match no invoice: sent to the plain `C...`
   * address, or carrying an id nobody issued. The owner has the money and
   * must decide what it was for.
   */
  unmatched: Transfer[];
}

/**
 * Works out each invoice's status from the token transfer events.
 *
 * Pure and deterministic: the same invoices, transfers and `now` always give
 * the same answer, so anyone can re-run it against chain data and check a
 * merchant's claim.
 *
 * - Only transfers whose `to` is the till are considered.
 * - Each event counts once, however many times it appears in the input.
 * - A payment in the wrong asset never counts toward the amount due.
 * - `refunded` is reported on the invoice but does not change the status:
 *   it is the owner's own record of money sent back.
 */
export function reconcile(
  tillContractId: string,
  invoices: Invoice[],
  transfers: Transfer[],
  now: number,
): Reconciliation {
  const byId = new Map<bigint, InvoiceResult>();
  for (const invoice of invoices) {
    if (byId.has(invoice.id)) throw new Error(`duplicate invoice id ${invoice.id}`);
    byId.set(invoice.id, {
      invoice,
      status: "unpaid",
      receivedOnTime: 0n,
      receivedLate: 0n,
      outstanding: invoice.amount,
      excess: 0n,
      payments: [],
      wrongAsset: [],
    });
  }

  const unmatched: Transfer[] = [];
  const seen = new Set<string>();
  const ordered = [...transfers].sort(
    (a, b) => a.ledger - b.ledger || a.eventId.localeCompare(b.eventId),
  );

  for (const transfer of ordered) {
    if (transfer.to !== tillContractId) continue;
    if (seen.has(transfer.eventId)) continue;
    seen.add(transfer.eventId);

    const result = transfer.muxedId === null ? undefined : byId.get(transfer.muxedId);
    if (!result) {
      unmatched.push(transfer);
    } else if (transfer.asset !== result.invoice.asset) {
      result.wrongAsset.push(transfer);
    } else {
      result.payments.push(transfer);
      if (transfer.closedAt <= result.invoice.expiresAt) {
        result.receivedOnTime += transfer.amount;
      } else {
        result.receivedLate += transfer.amount;
      }
    }
  }

  for (const result of byId.values()) {
    const due = result.invoice.amount;
    const total = result.receivedOnTime + result.receivedLate;
    result.outstanding = total >= due ? 0n : due - total;
    result.excess = total > due ? total - due : 0n;
    result.status = statusOf(result, now);
  }

  return { invoices: [...byId.values()], unmatched };
}

function statusOf(result: InvoiceResult, now: number): InvoiceStatus {
  const { invoice, receivedOnTime, receivedLate } = result;
  if (invoice.voided) return "voided";
  if (receivedOnTime > invoice.amount) return "overpaid";
  if (receivedOnTime === invoice.amount) return "paid";
  if (receivedOnTime + receivedLate >= invoice.amount) return "paid_late";
  if (receivedOnTime + receivedLate > 0n) return "partial";
  return now > invoice.expiresAt ? "expired" : "unpaid";
}
