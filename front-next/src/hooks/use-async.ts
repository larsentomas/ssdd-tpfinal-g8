"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, isApiError } from "@/lib/api/problem";

export const toApiError = (e: unknown): ApiError =>
  isApiError(e) ? e : new ApiError({ type: "about:blank", title: "Error", status: 0, detail: e instanceof Error ? e.message : "Error inesperado", code: "UNKNOWN_ERROR" });

/** Carga datos con estados loading/error/data y reload(). Re-ejecuta cuando cambian deps. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: ApiError; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    let live = true;
    setState((p) => ({ data: p.data, loading: true }));
    fnRef.current().then(
      (data) => live && setState({ data, loading: false }),
      (e) => live && setState({ error: toApiError(e), loading: false }),
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}
