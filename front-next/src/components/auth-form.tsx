"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/providers/auth-provider";
import { isApiError } from "@/lib/api/problem";
import type { ApiError } from "@/lib/api/problem";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { login, register, status } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const isReg = mode === "register";

  useEffect(() => { if (status === "authenticated") router.replace("/"); }, [status, router]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email")), password = String(f.get("password"));
    setBusy(true); setError(null);
    try {
      if (isReg) await register({ email, password, name: String(f.get("name")), phone: String(f.get("phone") || "") || undefined });
      else await login(email, password);
      router.replace("/");
    } catch (err) { setError(isApiError(err) ? err : "Error inesperado"); } finally { setBusy(false); }
  }
  const fe = (n: string) => (typeof error === "object" && error ? error.fieldError(n) : undefined);

  return (
    <main className="auth-wrap">
      <form className="panel auth-card stack" onSubmit={onSubmit} noValidate>
        <div><span className="brand-mark">Huella</span><h1>{isReg ? "Crear cuenta" : "Ingresar"}</h1>
          <p className="muted">Seguí a tu mascota y recibí alertas a tiempo.</p></div>
        {error && <div className="banner error" role="alert">{typeof error === "string" ? error : error.detail}</div>}
        {isReg && <div className="field"><label htmlFor="name">Nombre</label><input id="name" name="name" required maxLength={120} autoComplete="name" />{fe("name") && <span className="err">{fe("name")}</span>}</div>}
        <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" required autoComplete="email" />{fe("email") && <span className="err">{fe("email")}</span>}</div>
        <div className="field"><label htmlFor="password">Contraseña</label><input id="password" name="password" type="password" required minLength={isReg ? 8 : undefined} autoComplete={isReg ? "new-password" : "current-password"} />{fe("password") && <span className="err">{fe("password")}</span>}</div>
        {isReg && <div className="field"><label htmlFor="phone">Teléfono (opcional)</label><input id="phone" name="phone" type="tel" maxLength={40} autoComplete="tel" /></div>}
        <button className="btn" disabled={busy}>{busy ? "Enviando…" : isReg ? "Registrarme" : "Entrar"}</button>
        <p className="muted">{isReg ? <>¿Ya tenés cuenta? <Link href="/login">Ingresá</Link></> : <>¿Sos nuevo? <Link href="/register">Creá tu cuenta</Link></>}</p>
      </form>
    </main>
  );
}