"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { notificationsApi } from "@/lib/api/notifications";

const Ctx = createContext<{ count: number; refresh: () => void }>({ count: 0, refresh: () => {} });
export const useUnread = () => useContext(Ctx);

/** Cuenta de no leidas con polling cada 30 s (pausado si la pestana esta oculta). Solo se monta con la variante activa. */
export function UnreadProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  const refresh = useCallback(() => {
    notificationsApi.feed({ page: 1, limit: 1, unread: true }).then((r) => setCount(r.meta.total)).catch(() => {});
  }, []);
  useEffect(() => {
    refresh();
    const tick = () => { if (!document.hidden) refresh(); };
    const t = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [refresh]);
  const value = useMemo(() => ({ count, refresh }), [count, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
