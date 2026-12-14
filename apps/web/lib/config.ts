import { Asset, Networks, rpc } from "@stellar/stellar-sdk";

/** Everything here is public network configuration, safe to ship to the browser. */
export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const NETWORK_NAME = "Testnet";
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL ?? "https://soroban-testnet.stellar.org";
/** Plain HTTP is accepted only for an RPC server on this machine (local testing). */
export function rpcServer(): rpc.Server {
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(RPC_URL);
  return new rpc.Server(RPC_URL, { allowHttp: local });
}

export const EXPLORER = "https://stellar.expert/explorer/testnet";

/** Hash of the uploaded till contract code; a merchant's vault is an instance of it. */
export const TILL_WASM_HASH =
  process.env.NEXT_PUBLIC_TILL_WASM_HASH ??
  "d9911fd8636d87aed274aa5c73b5b0a1b7b4a89c2b9a9378965a4658e849c480";

/** A till with a paid invoice, deployed 14 Dec 2026, shown as the live example. */
export const DEMO_TILL = "CC3OIBTDIQRCS5EJHXVR2ALHGKWZ4EETB3YY3LHECROCL3T65RCYYBHZ";

export interface AssetInfo {
  code: string;
  /** The asset's Stellar Asset Contract. */
  contract: string;
  decimals: number;
}

/**
 * Assets a merchant can invoice in. Both are Stellar Asset Contracts, the
 * token type whose `transfer` accepts a W address. USDC is Circle's testnet
 * issuer.
 */
export const ASSETS: AssetInfo[] = [
  { code: "XLM", contract: Asset.native().contractId(NETWORK_PASSPHRASE), decimals: 7 },
  {
    code: "USDC",
    contract: new Asset(
      "USDC",
      "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    ).contractId(NETWORK_PASSPHRASE),
    decimals: 7,
  },
];

export function assetByContract(contract: string): AssetInfo | undefined {
  return ASSETS.find((a) => a.contract === contract);
}

export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const contractUrl = (id: string) => `${EXPLORER}/contract/${id}`;
