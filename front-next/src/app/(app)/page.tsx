"use client";
import Link from "next/link";
import { useAuth } from "@/providers/auth-provider";
import { useUnread } from "@/features/notifications/unread-provider";
import { VARIANT_NOTIFICATIONS } from "@/lib/config";

export default function HomePage() {
  const { user, hasCapability } = useAuth();
  const { count } = useUnread();
  const alerts = hasCapability(VARIANT_NOTIFICATIONS);
  return (
    <div className="stack">
      <h1>Hola, {user?.name}</h1>
      <div className="panel stack">
        <h2>Atajos</h2>
        <div className="row">
          <Link className="btn" href="/map">Mapa en vivo</Link>
          <Link className="btn ghost" href="/pets">Mascotas</Link>
          <Link className="btn ghost" href="/devices">Collares</Link>
          {alerts && <Link className="btn ghost" href="/notifications">Alertas{count > 0 ? ` (${count} sin leer)` : ""}</Link>}
        </div>
      </div>
    </div>
  );
}
