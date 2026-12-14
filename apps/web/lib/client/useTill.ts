"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TillView } from "../view";

export interface TillState {
  data: TillView | null;
  error: string | null;
  loading: boolean;
  refresh: () => void;
}

/** Loads a till from the API and re-checks it every `intervalMs` while the tab is visible. */
export function useTill(till: string, intervalMs: number): TillState {
  const [data, setData] = useState<TillView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const response = await fetch(`/api/till/${till}`, { cache: "no-store" });
      const body = (await response.json()) as TillView | { error: string };
      if (!response.ok || "error" in body) {
        setError("error" in body ? body.error : "Could not load this vault.");
      } else {
        setData(body);
        setError(null);
      }
    } catch {
      setError("Could not reach the server. Retrying.");
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [till]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [load, intervalMs]);

  return { data, error, loading, refresh: () => void load() };
}
