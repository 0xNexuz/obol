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
  const id = Buffer.alloc(8);
  id.writeBigUInt64BE(invoiceId);
  return StrKey.encodeMuxedContract(
    Buffer.concat([StrKey.decodeContract(tillContractId), id]),
  );
}

/** Splits a `W...` address back into the till contract and the invoice id. */
export function parseInvoiceAddress(address: string): {
  tillContractId: string;
  invoiceId: bigint;
} {
  if (!StrKey.isValidMuxedContract(address)) {
    throw new Error(`not a muxed contract address: ${address}`);
  }
  const raw = Buffer.from(StrKey.decodeMuxedContract(address));
  return {
    tillContractId: StrKey.encodeContract(raw.subarray(0, 32)),
    invoiceId: raw.subarray(32).readBigUInt64BE(),
  };
}
