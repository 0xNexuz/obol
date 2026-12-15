import { getAddress, getNetwork, isConnected, requestAccess, signTransaction } from "@stellar/freighter-api";
import {
  Address,
  BASE_FEE,
  Contract,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { invoiceAddress } from "@obol/core";
import { NETWORK_NAME, NETWORK_PASSPHRASE, TILL_WASM_HASH, rpcServer } from "../config";

/** Everything here runs in the browser and signs with the visitor's own wallet. */

function hexToBytes(hex: string): Uint8Array {
  if (!/^([0-9a-f]{2})+$/i.test(hex)) throw new Error("not a hex string");
  return Uint8Array.from(hex.match(/.{2}/g)!, (byte) => parseInt(byte, 16));
}

async function requireTestnet(): Promise<void> {
  const network = await getNetwork();
  if (network.error) throw new Error("Could not read the network from Freighter.");
  if (network.networkPassphrase !== NETWORK_PASSPHRASE) {
    throw new Error(`Freighter is on another network. Switch it to ${NETWORK_NAME} and try again.`);
  }
}

/** Asks the visitor to connect Freighter. Returns their account address. */
export async function connectWallet(): Promise<string> {
  const installed = await isConnected();
  if (installed.error || !installed.isConnected) {
    throw new Error("Freighter was not found. Install the Freighter browser extension, then reload.");
  }
  const access = await requestAccess();
  if (access.error || !access.address) throw new Error("Freighter did not share an address.");
  await requireTestnet();
  return access.address;
}

/** The already-connected address, without prompting. Null if there is none. */
export async function restoreWallet(): Promise<string | null> {
  try {
    const installed = await isConnected();
    if (installed.error || !installed.isConnected) return null;
    const { address, error } = await getAddress();
    return error || !address ? null : address;
  } catch {
    return null;
  }
}

interface Submitted {
  hash: string;
  returnValue: xdr.ScVal | undefined;
}

/**
 * Simulates, signs in Freighter, sends and waits for one operation.
 * Simulation runs first, so a call the contract would reject fails here,
 * before the visitor is asked to sign anything.
 */
async function submit(source: string, operation: xdr.Operation): Promise<Submitted> {
  await requireTestnet();
  const server = rpcServer();
  const account = await server.getAccount(source);
  const draft = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(operation)
    .setTimeout(180)
    .build();
  const prepared = await server.prepareTransaction(draft);

  const signed = await signTransaction(prepared.toXDR(), {
    networkPassphrase: NETWORK_PASSPHRASE,
    address: source,
  });
  if (signed.error || !signed.signedTxXdr) throw new Error("The transaction was not signed.");

  const sent = await server.sendTransaction(
    TransactionBuilder.fromXDR(signed.signedTxXdr, NETWORK_PASSPHRASE),
  );
  if (sent.status === "ERROR") throw new Error("The network rejected the transaction.");

  const final = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (final.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(
      final.status === rpc.Api.GetTransactionStatus.FAILED
        ? "The transaction failed on chain."
        : "The transaction was sent but not confirmed yet. Check your wallet history before retrying.",
    );
  }
  return { hash: sent.hash, returnValue: final.returnValue };
}

/** Deploys a new till owned by `owner`. Returns its contract address. */
export async function deployTill(owner: string): Promise<{ till: string; hash: string }> {
  const { hash, returnValue } = await submit(
    owner,
    Operation.createCustomContract({
      address: new Address(owner),
      wasmHash: hexToBytes(TILL_WASM_HASH),
      constructorArgs: [new Address(owner).toScVal()],
    }),
  );
  const till: unknown = returnValue ? scValToNative(returnValue) : undefined;
  if (typeof till !== "string") throw new Error("The vault was created but its address could not be read.");
  return { till, hash };
}

/** Publishes an invoice's terms on the till. Returns the id the contract assigned. */
export async function createInvoice(args: {
  owner: string;
  till: string;
  asset: string;
  amount: bigint;
  expiresAt: number;
  detailsHash: string;
}): Promise<{ id: bigint; hash: string }> {
  const { hash, returnValue } = await submit(
    args.owner,
    new Contract(args.till).call(
      "create_invoice",
      new Address(args.asset).toScVal(),
      nativeToScVal(args.amount, { type: "i128" }),
      nativeToScVal(BigInt(args.expiresAt), { type: "u64" }),
      xdr.ScVal.scvBytes(hexToBytes(args.detailsHash)),
    ),
  );
  const id: unknown = returnValue ? scValToNative(returnValue) : undefined;
  if (typeof id !== "bigint") throw new Error("The invoice was created but its number could not be read.");
  return { id, hash };
}

/** Pays an invoice: an ordinary token transfer to the invoice's W address. */
export async function payInvoice(args: {
  payer: string;
  till: string;
  invoiceId: bigint;
  asset: string;
  amount: bigint;
}): Promise<{ hash: string }> {
  const { hash } = await submit(
    args.payer,
    new Contract(args.asset).call(
      "transfer",
      new Address(args.payer).toScVal(),
      new Address(invoiceAddress(args.till, args.invoiceId)).toScVal(),
      nativeToScVal(args.amount, { type: "i128" }),
    ),
  );
  return { hash };
}

/** Cancels an invoice. Owner only. Money already received stays in the vault. */
export async function voidInvoice(args: { owner: string; till: string; id: bigint }): Promise<{ hash: string }> {
  const { hash } = await submit(
    args.owner,
    new Contract(args.till).call("void_invoice", nativeToScVal(args.id, { type: "u64" })),
  );
  return { hash };
}

/** Sends part of an invoice's money back to `to` and records it on the invoice. Owner only. */
export async function refundInvoice(args: {
  owner: string;
  till: string;
  id: bigint;
  to: string;
  amount: bigint;
}): Promise<{ hash: string }> {
  const { hash } = await submit(
    args.owner,
    new Contract(args.till).call(
      "refund",
      nativeToScVal(args.id, { type: "u64" }),
      new Address(args.to).toScVal(),
      nativeToScVal(args.amount, { type: "i128" }),
    ),
  );
  return { hash };
}

/** Moves money out of the vault to `to`. Owner only. */
export async function withdrawFunds(args: {
  owner: string;
  till: string;
  asset: string;
  to: string;
  amount: bigint;
}): Promise<{ hash: string }> {
  const { hash } = await submit(
    args.owner,
    new Contract(args.till).call(
      "withdraw",
      new Address(args.asset).toScVal(),
      new Address(args.to).toScVal(),
      nativeToScVal(args.amount, { type: "i128" }),
    ),
  );
  return { hash };
}

/**
 * The vault's balance of one asset, read by simulating the asset contract's
 * `balance` call. Nothing is signed or sent. `source` is any existing account.
 */
export async function readVaultBalance(till: string, asset: string, source: string): Promise<bigint> {
  const server = rpcServer();
  const account = await server.getAccount(source);
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(new Contract(asset).call("balance", new Address(till).toScVal()))
    .setTimeout(30)
    .build();
  const simulated = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(simulated)) throw new Error("Could not read the vault balance.");
  const value: unknown = simulated.result ? scValToNative(simulated.result.retval) : undefined;
  if (typeof value !== "bigint") throw new Error("Could not read the vault balance.");
  return value;
}

/** Turns anything thrown by the wallet, SDK or RPC into a sentence. */
export function explain(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error !== null && typeof error === "object") {
    const { message } = error as { message?: unknown };
    if (typeof message === "string") return message;
  }
  return "Something went wrong. Nothing was sent.";
}
