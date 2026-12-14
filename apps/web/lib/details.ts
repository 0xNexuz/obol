/**
 * The human-readable part of an invoice. It lives off chain: the pay link
 * carries it and the till stores only its SHA-256. The pay page recomputes
 * the hash, so a payer can tell if the text in a link was altered.
 */
export interface InvoiceDetails {
  description: string;
  reference: string;
}

const MAX_DESCRIPTION = 140;
const MAX_REFERENCE = 40;

export function normalizeDetails(input: { description?: string; reference?: string }): InvoiceDetails {
  const description = (input.description ?? "").trim().replace(/\s+/g, " ");
  const reference = (input.reference ?? "").trim().replace(/\s+/g, " ");
  if (!description) throw new Error("Add a short description of what this invoice is for");
  if (description.length > MAX_DESCRIPTION) throw new Error(`Keep the description under ${MAX_DESCRIPTION} characters`);
  if (reference.length > MAX_REFERENCE) throw new Error(`Keep the reference under ${MAX_REFERENCE} characters`);
  return { description, reference };
}

/** One fixed byte encoding, so the same details always give the same hash. */
export function canonicalDetails(details: InvoiceDetails): string {
  return JSON.stringify([details.description, details.reference]);
}

export async function hashDetails(details: InvoiceDetails): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalDetails(details));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** URL-safe encoding of the details for the `d` query parameter of a pay link. */
export function encodeDetails(details: InvoiceDetails): string {
  const bytes = new TextEncoder().encode(canonicalDetails(details));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Returns null for anything that is not a well-formed details parameter. */
export function decodeDetails(param: string | null | undefined): InvoiceDetails | null {
  if (!param || param.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(param)) return null;
  try {
    const binary = atob(param.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!Array.isArray(parsed) || parsed.length !== 2) return null;
    const [description, reference] = parsed as unknown[];
    if (typeof description !== "string" || typeof reference !== "string") return null;
    return normalizeDetails({ description, reference });
  } catch {
    return null;
  }
}
