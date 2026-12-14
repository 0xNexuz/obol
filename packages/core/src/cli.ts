/**
 * Independent check of one invoice, from chain data alone.
 *
 *   npm run verify -- <TILL_CONTRACT_ID> <INVOICE_ID> [--rpc URL] [--from LEDGER]
 *
 * Reads the invoice terms from the till's storage and the payments from the
 * asset's transfer events, then prints the verdict. Exit code 0 means paid
 * (on time, exactly or over); 1 means anything else; 2 means the check
 * itself failed.
 */
import { rpc } from "@stellar/stellar-sdk";
import { invoiceAddress } from "./address.js";
import { reconcile } from "./reconcile.js";
import { fetchInvoice, fetchTransfers } from "./rpc.js";

const TESTNET_RPC = "https://soroban-testnet.stellar.org";

function option(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

/** The RPC client rejects with plain objects, not Errors, so show their contents. */
function describe(error: unknown): string {
  if (error instanceof Error) return error.stack ?? error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const [till, idArg] = args;
  if (!till || !idArg || !/^\d+$/.test(idArg)) {
    console.error("usage: verify <TILL_CONTRACT_ID> <INVOICE_ID> [--rpc URL] [--from LEDGER]");
    return 2;
  }
  const invoiceId = BigInt(idArg);
  const server = new rpc.Server(option(args, "--rpc") ?? TESTNET_RPC);

  const invoice = await fetchInvoice(server, till, invoiceId);
  const fromArg = option(args, "--from");
  // Default: as far back as this RPC server still has events, with a small
  // margin because the oldest ledger moves forward while we ask.
  const startLedger = fromArg ? Number(fromArg) : (await server.getHealth()).oldestLedger + 20;
  const { transfers, latestLedger } = await fetchTransfers(server, till, startLedger);

  const now = Math.floor(Date.now() / 1000);
  const result = reconcile(till, [invoice], transfers, now).invoices[0];
  if (!result) throw new Error("reconcile returned no result");

  console.log(`till          ${till}`);
  console.log(`invoice       ${invoiceId}`);
  console.log(`pay to        ${invoiceAddress(till, invoiceId)}`);
  console.log(`asset         ${invoice.asset}`);
  console.log(`amount due    ${invoice.amount}`);
  console.log(`expires at    ${new Date(invoice.expiresAt * 1000).toISOString()}`);
  console.log(`ledgers read  ${startLedger} to ${latestLedger}`);
  console.log(`on time       ${result.receivedOnTime}`);
  console.log(`late          ${result.receivedLate}`);
  console.log(`refunded      ${invoice.refunded}`);
  for (const p of result.payments) {
    console.log(`  payment     ${p.amount} from ${p.from} tx ${p.txHash}`);
  }
  for (const p of result.wrongAsset) {
    console.log(`  wrong asset ${p.amount} of ${p.asset} tx ${p.txHash}`);
  }
  console.log(`status        ${result.status.toUpperCase()}`);
  return result.status === "paid" || result.status === "overpaid" ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`verify failed: ${describe(error)}`);
    process.exit(2);
  },
);
