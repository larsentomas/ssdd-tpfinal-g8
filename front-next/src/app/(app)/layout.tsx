"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/providers/auth-provider";
import { VARIANT_NOTIFICATIONS } from "@/lib/config";
import { UnreadProvider, useUnread } from "@/features/notifications/unread-provider";

function Shell({ children }: { children: React.ReactNode }) {
  const { user, hasCapability, logout } = useAuth();
  const { count } = useUnread();
  const path = usePathname();
  const items = [
    { href: "/", label: "Inicio" },
    { href: "/pets", label: "Mascotas" },
    { href: "/devices", label: "Collares" },
    { href: "/map", label: "Mapa" },
    // Solo si el backend anuncia la variante en GET /capabilities
    ...(hasCapability(VARIANT_NOTIFICATIONS) ? [{ href: "/notifications", label: "Alertas" }] : []),
  ];
  return (
    <>
      <nav className="nav" aria-label="Principal">
        <span className="brand-mark">Huella</span>
        {items.map((i) => (
          <Link key={i.href} href={i.href} aria-current={(i.href === "/" ? path === "/" : path.startsWith(i.href)) ? "page" : undefined}>
            {i.label}
            {i.href === "/notifications" && count > 0 && <span className="count num" aria-label={`${count} sin leer`}>{count > 99 ? "99+" : count}</span>}
          </Link>
        ))}
        <span className="spacer" />
        <span className="user muted">{user?.name}</span>
        <button className="linkbtn" onClick={logout}>Salir</button>
      </nav>
      <main className="main">{children}</main>
    </>
  );
}

/** Guard de rutas protegidas + shell (barra superior en escritorio, inferior en celular). */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { status, hasCapability } = useAuth();
  const router = useRouter();
  useEffect(() => { if (status === "anonymous") router.replace("/login"); }, [status, router]);
  if (status !== "authenticated") return <div className="auth-wrap"><p className="muted">Cargando</p></div>;
  const shell = <Shell>{children}</Shell>;
  return hasCapability(VARIANT_NOTIFICATIONS) ? <UnreadProvider>{shell}</UnreadProvider> : shell;
}
