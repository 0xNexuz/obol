import { scValToNative, xdr } from "@stellar/stellar-sdk";

/** One token `transfer` event, decoded. Amounts are in the asset's smallest unit. */
export interface Transfer {
  /** RPC event id. Unique per event, so it is the dedupe key. */
  eventId: string;
  txHash: string;
  ledger: number;
  /** Ledger close time, seconds since the Unix epoch. */
  closedAt: number;
  /** The token contract that emitted the event. */
  asset: string;
  from: string;
  to: string;
  amount: bigint;
  /** `to_muxed_id` from the event data; null when the payer used a plain address. */
  muxedId: bigint | null;
}

/** The fields of an RPC event this module reads. Matches `rpc.Api.EventResponse`. */
export interface RpcEvent {
  id: string;
  txHash: string;
  ledger: number;
  ledgerClosedAt: string;
  contractId?: { toString(): string } | string;
  topic: xdr.ScVal[];
  value: xdr.ScVal;
}

/**
 * Decodes a `transfer` event in the CAP-67 format. Returns null for anything
 * that is not a well-formed transfer, so one odd event cannot stop a sync.
 *
 * Topics: `["transfer", from, to, ...]`.
 * Data: an `i128` amount, or a map `{ amount, to_muxed_id }`.
 */
export function decodeTransfer(event: RpcEvent): Transfer | null {
  try {
    const [name, from, to] = event.topic;
    if (!name || !from || !to || event.contractId === undefined) return null;
    if (scValToNative(name) !== "transfer") return null;

    const fromAddr: unknown = scValToNative(from);
    const toAddr: unknown = scValToNative(to);
    if (typeof fromAddr !== "string" || typeof toAddr !== "string") return null;

    const data: unknown = scValToNative(event.value);
    let amount: unknown;
    let muxedId: bigint | null = null;
    if (typeof data === "bigint") {
      amount = data;
    } else if (data !== null && typeof data === "object") {
      const map = data as Record<string, unknown>;
      amount = map.amount;
      // Only a u64 id is an invoice id. CAP-67 also allows string and bytes
      // memos for classic payments; those never address an invoice.
      if (typeof map.to_muxed_id === "bigint") muxedId = map.to_muxed_id;
    }
    if (typeof amount !== "bigint" || amount <= 0n) return null;

    const closedAt = Math.floor(Date.parse(event.ledgerClosedAt) / 1000);
    if (!Number.isFinite(closedAt)) return null;

    return {
      eventId: event.id,
      txHash: event.txHash,
      ledger: event.ledger,
      closedAt,
      asset: event.contractId.toString(),
      from: fromAddr,
      to: toAddr,
      amount,
      muxedId,
    };
  } catch {
    return null;
  }
}
