import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import type { RpcEvent, Transfer } from "../src/index.js";

export const TILL = "CCK6VIRC7X65SWKEMH3KWLAX6IB7XWD2DP3SOA4M42OKPXWFEM3KXO6G";
export const XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
export const USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const PAYER = "GDRMAYOGL4NC4BPF4KMBWY4OUJDYJ26CVQB3RKPKIBJBAYOQSPCYNDJJ";

const sym = (s: string) => xdr.ScVal.scvSymbol(s);
const addr = (a: string) => new Address(a).toScVal();
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });

/** Builds an RPC event in the shape the Stellar Asset Contract emits. */
export function sacTransferEvent(opts: {
  id?: string;
  asset?: string;
  from?: string;
  to?: string;
  amount: bigint;
  muxedId?: bigint;
  closedAt?: string;
  ledger?: number;
}): RpcEvent {
  const value =
    opts.muxedId === undefined
      ? i128(opts.amount)
      : xdr.ScVal.scvMap([
          new xdr.ScMapEntry({ key: sym("amount"), val: i128(opts.amount) }),
          new xdr.ScMapEntry({
            key: sym("to_muxed_id"),
            val: nativeToScVal(opts.muxedId, { type: "u64" }),
          }),
        ]);
  return {
    id: opts.id ?? "0000000001-0000000001",
    txHash: "9f99b3426a02ca86e20e277a6259608cc7178baffce51662a9c0bc0a5da19e1f",
    ledger: opts.ledger ?? 100,
    ledgerClosedAt: opts.closedAt ?? "2026-12-14T09:44:00Z",
    contractId: opts.asset ?? XLM,
    topic: [sym("transfer"), addr(opts.from ?? PAYER), addr(opts.to ?? TILL), nativeToScVal("native")],
    value,
  };
}

let counter = 0;
/** A decoded transfer with sensible defaults, for reconcile tests. */
export function transfer(over: Partial<Transfer> & { amount: bigint }): Transfer {
  counter += 1;
  return {
    eventId: `evt-${String(counter).padStart(6, "0")}`,
    txHash: `tx-${counter}`,
    ledger: 100 + counter,
    closedAt: 1_000,
    asset: XLM,
    from: PAYER,
    to: TILL,
    muxedId: 1n,
    ...over,
  };
}
