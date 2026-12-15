import { StrKey } from "@stellar/stellar-sdk";
import { rpcServer } from "@/lib/config";
import { historyStore } from "@/lib/server/store";
import { memoFor } from "@/lib/server/memo";
import { syncTill } from "@/lib/server/sync";
import type { TillView } from "@/lib/view";

export const dynamic = "force-dynamic";
// The first sync of a till walks about a week of ledgers in ~25 requests.
export const maxDuration = 60;

/**
 * One sync per till at a time, and the answer is reused for a few seconds, so
 * several open pages (each polls every few seconds) cost one chain read.
 */
const CACHE_MS = 3_000;
const remember = memoFor<TillView>(CACHE_MS);

export async function GET(_request: Request, context: { params: Promise<{ till: string }> }) {
  const { till } = await context.params;
  if (!StrKey.isValidContract(till)) {
    return Response.json({ error: "That is not a contract address." }, { status: 400 });
  }
  try {
    const pending = remember(till, () =>
      syncTill(till, rpcServer(), historyStore(), Math.floor(Date.now() / 1000)),
    );
    return Response.json(await pending, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const notFound =
      error !== null && typeof error === "object" && (error as { code?: unknown }).code === 404;
    if (notFound) {
      return Response.json({ error: "Nothing was found for that address on testnet. The contract may not exist, or its stored data may have expired." }, { status: 404 });
    }
    const message = error instanceof Error ? error.message : JSON.stringify(error);
    console.error(`sync failed for ${till}: ${error instanceof Error && error.stack ? error.stack : message}`);
    const notTill = message.includes("not an Obol till");
    return Response.json(
      { error: notTill ? "That contract is not an Obol till." : "Could not read the chain. Try again shortly." },
      { status: notTill ? 422 : 502 },
    );
  }
}
