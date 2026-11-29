"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { authApi, capabilitiesApi } from "@/lib/api/endpoints";
import { setUnauthorizedHandler } from "@/lib/api/client";
import { tokenStore } from "@/lib/api/token-store";
import { releasePushOnLogout } from "@/lib/push";
import { VARIANT_NOTIFICATIONS } from "@/lib/config";
import type { AuthToken, User } from "@/types/models";

type Status = "loading" | "authenticated" | "anonymous";
interface AuthCtx {
  status: Status; user: User | null; variants: string[];
  hasCapability: (id: string) => boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (b: { email: string; password: string; name: string; phone?: string }) => Promise<void>;
  logout: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);

/** /capabilities: cualquier fallo (404, red, formato) => modo base limpio, sin errores visibles. */
async function loadVariants(): Promise<string[]> {
  try { const c = await capabilitiesApi.get(); return Array.isArray(c?.variants) ? c.variants : []; } catch { return []; }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [variants, setVariants] = useState<string[]>([]);

  const bootstrap = useCallback(async () => {
    const [me, vs] = await Promise.all([authApi.me(), loadVariants()]);
    setUser(me); setVariants(vs); setStatus("authenticated");
  }, []);

  const logout = useCallback(async () => {
    // Antes de borrar el token: el DELETE /push/subscriptions/:id necesita el Bearer.
    if (variants.includes(VARIANT_NOTIFICATIONS)) await releasePushOnLogout();
    tokenStore.clear(); setUser(null); setVariants([]); setStatus("anonymous"); router.replace("/login");
  }, [router, variants]);

  useEffect(() => {
    setUnauthorizedHandler(() => { setUser(null); setVariants([]); setStatus("anonymous"); router.replace("/login"); });
    return () => setUnauthorizedHandler(null);
  }, [router]);

  useEffect(() => {
    if (!tokenStore.get()) { setStatus("anonymous"); return; }
    bootstrap().catch(() => { tokenStore.clear(); setStatus("anonymous"); });
  }, [bootstrap]);

  const finish = useCallback(async (t: AuthToken) => { tokenStore.set(t.accessToken, t.expiresIn); await bootstrap(); }, [bootstrap]);

  const value = useMemo<AuthCtx>(() => ({
    status, user, variants,
    hasCapability: (id) => variants.includes(id),
    login: async (email, password) => finish(await authApi.login({ email, password })),
    register: async (b) => finish(await authApi.register(b)),
    logout,
  }), [status, user, variants, finish, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth fuera de AuthProvider");
  return c;
}
/** true solo si el backend anuncia la variante (ej. useCapability("notifications")). */
export const useCapability = (id: string) => useAuth().hasCapability(id);
