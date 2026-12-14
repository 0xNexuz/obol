import type { InvoiceResult, InvoiceStatus, Reconciliation, Transfer } from "@obol/core";

/** JSON-safe shapes the API returns. Amounts are decimal strings of base units. */
export interface TransferView {
  txHash: string;
  ledger: number;
  closedAt: number;
  asset: string;
  from: string;
  amount: string;
  muxedId: string | null;
}

export interface InvoiceView {
  id: string;
  asset: string;
  amount: string;
  expiresAt: number;
  detailsHash: string;
  voided: boolean;
  refunded: string;
  status: InvoiceStatus;
  receivedOnTime: string;
  receivedLate: string;
  outstanding: string;
  excess: string;
  payments: TransferView[];
  wrongAsset: TransferView[];
}

export interface TillView {
  till: string;
  owner: string;
  invoices: InvoiceView[];
  unmatched: TransferView[];
  /** Newest ledger the payment history covers. */
  latestLedger: number;
  /** Oldest ledger the payment history covers. */
  historyFrom: number;
  /** "database" keeps history for good; "memory" loses it when the server restarts. */
  storage: "database" | "memory";
  /**
   * True if the RPC server had already dropped events between the last sync
   * and now, so payments in that gap may be missing.
   */
  historyGap: boolean;
  /**
   * True while older history is still being loaded. Recent payments are
   * already included; older ones appear over the next few requests.
   */
  backfilling: boolean;
}

export function transferView(t: Transfer): TransferView {
  return {
    txHash: t.txHash,
    ledger: t.ledger,
    closedAt: t.closedAt,
    asset: t.asset,
    from: t.from,
    amount: t.amount.toString(),
    muxedId: t.muxedId === null ? null : t.muxedId.toString(),
  };
}

export function invoiceView(r: InvoiceResult, detailsHash: string): InvoiceView {
  return {
    id: r.invoice.id.toString(),
    asset: r.invoice.asset,
    amount: r.invoice.amount.toString(),
    expiresAt: r.invoice.expiresAt,
    detailsHash,
    voided: r.invoice.voided,
    refunded: r.invoice.refunded.toString(),
    status: r.status,
    receivedOnTime: r.receivedOnTime.toString(),
    receivedLate: r.receivedLate.toString(),
    outstanding: r.outstanding.toString(),
    excess: r.excess.toString(),
    payments: r.payments.map(transferView),
    wrongAsset: r.wrongAsset.map(transferView),
  };
}

export type { Reconciliation };
