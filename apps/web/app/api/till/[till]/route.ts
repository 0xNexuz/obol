import { StrKey } from "@stellar/stellar-sdk";
import { rpcServer } from "@/lib/config";
import { historyStore } from "@/lib/server/store";
import { syncTill } from "@/lib/server/sync";
import type { TillView } from "@/lib/view";

export const dynamic = "force-dynamic";
// The first sync of a till walks about a week of ledgers in ~25 requests.
export const maxDuration = 60;

/** One sync per till at a time; simultaneous callers share the result. */
const inFlight = new Map<string, Promise<TillView>>();

export async function GET(_request: Request, context: { params: Promise<{ till: string }> }) {
  const { till } = await context.params;
  if (!StrKey.isValidContract(till)) {
    return Response.json({ error: "That is not a contract address." }, { status: 400 });
  }
  try {
    let pending = inFlight.get(till);
    if (!pending) {
      pending = syncTill(till, rpcServer(), historyStore(), Math.floor(Date.now() / 1000))
        .finally(() => inFlight.delete(till));
      inFlight.set(till, pending);
    }
    return Response.json(await pending, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const notFound =
      error !== null && typeof error === "object" && (error as { code?: unknown }).code === 404;
    if (notFound) {
      return Response.json({ error: "No contract with that address exists on testnet." }, { status: 404 });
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
