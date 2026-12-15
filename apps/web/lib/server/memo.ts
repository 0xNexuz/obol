/**
 * Remembers the answer for a key for a short time, and lets callers that ask
 * while an answer is still being worked out share it. A failed answer is not
 * kept, so the next caller tries again.
 *
 * This is per server process. It cannot limit what several processes do, but
 * it stops one busy page (which polls every few seconds, once per open tab)
 * from turning into a chain scan per request.
 */
export function memoFor<T>(ms: number, clock: () => number = Date.now) {
  const entries = new Map<string, { at: number; value: Promise<T> }>();
  const MAX_KEYS = 500;

  return function remember(key: string, produce: () => Promise<T>): Promise<T> {
    const now = clock();
    const hit = entries.get(key);
    if (hit && now - hit.at < ms) return hit.value;

    if (entries.size >= MAX_KEYS) {
      for (const [k, e] of entries) if (now - e.at >= ms) entries.delete(k);
      if (entries.size >= MAX_KEYS) entries.clear();
    }
    const value = produce();
    entries.set(key, { at: now, value });
    value.catch(() => {
      if (entries.get(key)?.value === value) entries.delete(key);
    });
    return value;
  };
}
