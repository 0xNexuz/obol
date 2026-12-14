import { StrKey } from "@stellar/stellar-sdk";

const U64_MAX = (1n << 64n) - 1n;

/**
 * The `W...` address a payer sends to for one invoice: the till's contract
 * address with the invoice id packed in as the mux id (CAP-84).
 */
export function invoiceAddress(tillContractId: string, invoiceId: bigint): string {
  if (!StrKey.isValidContract(tillContractId)) {
    throw new Error(`not a contract address: ${tillContractId}`);
  }
  if (invoiceId < 0n || invoiceId > U64_MAX) {
    throw new Error(`invoice id out of u64 range: ${invoiceId}`);
  }
  // Typed arrays only: this also runs in browsers, where Buffer is a partial polyfill.
  const raw = new Uint8Array(40);
  raw.set(StrKey.decodeContract(tillContractId), 0);
  new DataView(raw.buffer).setBigUint64(32, invoiceId);
  return StrKey.encodeMuxedContract(raw);
}

/** Splits a `W...` address back into the till contract and the invoice id. */
export function parseInvoiceAddress(address: string): {
  tillContractId: string;
  invoiceId: bigint;
} {
  if (!StrKey.isValidMuxedContract(address)) {
    throw new Error(`not a muxed contract address: ${address}`);
  }
  const raw = Uint8Array.from(StrKey.decodeMuxedContract(address));
  return {
    tillContractId: StrKey.encodeContract(raw.subarray(0, 32)),
    invoiceId: new DataView(raw.buffer).getBigUint64(32),
  };
}
