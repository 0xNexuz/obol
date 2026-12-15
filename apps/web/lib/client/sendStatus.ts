/**
 * What to do with the status the RPC server gives back when a signed
 * transaction is submitted. Returns normally when the transaction is on its
 * way (or was already known, which happens when a submit is repeated), and
 * throws a sentence for the visitor when it was not accepted.
 */
export function assertAccepted(status: string): void {
  if (status === "PENDING" || status === "DUPLICATE") return;
  if (status === "TRY_AGAIN_LATER") {
    throw new Error("The network is busy and did not take the transaction. Nothing was sent. Try again in a moment.");
  }
  if (status === "ERROR") throw new Error("The network rejected the transaction.");
  throw new Error(`The network gave an unexpected answer (${status}). Check your wallet history before retrying.`);
}
