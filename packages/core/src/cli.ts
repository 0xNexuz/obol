/**
 * Independent checks against chain data alone.
 *
 *   npm run verify  -- <TILL_CONTRACT_ID> <INVOICE_ID> [--rpc URL] [--from LEDGER]
 *   npm run verify  -- <TILL_CONTRACT_ID>              [--rpc URL] [--from LEDGER]
 *   npm run address -- <TILL_CONTRACT_ID> <INVOICE_ID>
 *
 * `verify` with an id reads that invoice's terms from the till's storage and
 * its payments from the asset's transfer events, then prints the verdict.
 * Exit code 0 means paid (on time, exactly or over); 1 means anything else;
 * 2 means the check itself failed.
 *
 * `verify` without an id lists every invoice the till has issued, with the
 * status of each, plus any money that matches no invoice. Exit code 0.
 *
 * `address` prints the `W...` address a payer sends to. It needs no network.
 */
import { rpc } from "@stellar/stellar-sdk";
import { invoiceAddress } from "./address";
import { reconcile, type InvoiceResult } from "./reconcile";
import { fetchInvoice, fetchInvoices, fetchTransfers } from "./rpc";

const TESTNET_RPC = "https://soroban-testnet.stellar.org";
const USAGE = `usage:
  verify  <TILL_CONTRACT_ID> [INVOICE_ID] [--rpc URL] [--from LEDGER]
  address <TILL_CONTRACT_ID> <INVOICE_ID>`;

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

function printInvoice(till: string, result: InvoiceResult): void {
  const { invoice } = result;
  console.log(`invoice       ${invoice.id}`);
  console.log(`pay to        ${invoiceAddress(till, invoice.id)}`);
  console.log(`asset         ${invoice.asset}`);
  console.log(`amount due    ${invoice.amount}`);
  console.log(`expires at    ${new Date(invoice.expiresAt * 1000).toISOString()}`);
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
}

async function verify(args: string[]): Promise<number> {
  const positional = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  const [till, idArg] = positional;
  if (!till || (idArg !== undefined && !/^\d+$/.test(idArg))) {
    console.error(USAGE);
    return 2;
  }
  const server = new rpc.Server(option(args, "--rpc") ?? TESTNET_RPC);

  const invoices =
    idArg === undefined
      ? await fetchInvoices(server, till)
      : [await fetchInvoice(server, till, BigInt(idArg))];

  const fromArg = option(args, "--from");
  // Default: as far back as this RPC server still has events, with a small
  // margin because the oldest ledger moves forward while we ask.
  const startLedger = fromArg ? Number(fromArg) : (await server.getHealth()).oldestLedger + 20;
  const { transfers, latestLedger } = await fetchTransfers(server, till, startLedger);

  const now = Math.floor(Date.now() / 1000);
  const { invoices: results, unmatched } = reconcile(till, invoices, transfers, now);

  console.log(`till          ${till}`);
  console.log(`ledgers read  ${startLedger} to ${latestLedger}`);
  if (idArg !== undefined) {
    const result = results[0];
    if (!result) throw new Error("reconcile returned no result");
    printInvoice(till, result);
    return result.status === "paid" || result.status === "overpaid" ? 0 : 1;
  }

  console.log(`invoices      ${results.length}`);
  for (const result of results) {
    console.log("");
    printInvoice(till, result);
  }
  if (unmatched.length > 0) {
    console.log("");
    console.log(`unmatched     ${unmatched.length} transfer(s) match no invoice`);
    for (const p of unmatched) {
      const tag = p.muxedId === null ? "no id" : `id ${p.muxedId}`;
      console.log(`  ${p.amount} of ${p.asset} (${tag}) tx ${p.txHash}`);
    }
  }
  return 0;
}

function address(args: string[]): number {
  const [till, idArg] = args;
  if (!till || !idArg || !/^\d+$/.test(idArg)) {
    console.error(USAGE);
    return 2;
  }
  console.log(invoiceAddress(till, BigInt(idArg)));
  return 0;
}

async function main(): Promise<number> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "verify") return verify(args);
  if (command === "address") return address(args);
  console.error(USAGE);
  return 2;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`failed: ${describe(error)}`);
    process.exit(2);
  },
);
