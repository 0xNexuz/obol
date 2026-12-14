import type { InvoiceDetails } from "../details";

/**
 * Small per-browser memory. Nothing here is authoritative: vault addresses
 * and invoice text are conveniences for the merchant who created them, and
 * the chain remains the record.
 */
function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or a full disk: the app works without it.
  }
}

export function rememberedTills(owner: string): string[] {
  return read<string[]>(`obol:tills:${owner}`, []);
}

export function rememberTill(owner: string, till: string): void {
  const all = rememberedTills(owner);
  if (!all.includes(till)) write(`obol:tills:${owner}`, [...all, till]);
}

export function rememberedDetails(till: string): Record<string, InvoiceDetails> {
  return read<Record<string, InvoiceDetails>>(`obol:details:${till}`, {});
}

export function rememberDetails(till: string, id: string, details: InvoiceDetails): void {
  write(`obol:details:${till}`, { ...rememberedDetails(till), [id]: details });
}
