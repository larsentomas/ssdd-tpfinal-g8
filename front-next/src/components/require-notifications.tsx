"use client";
import Link from "next/link";
import { useAuth } from "@/providers/auth-provider";
import { VARIANT_NOTIFICATIONS } from "@/lib/config";

/** Oculta una pantalla de variante si el backend no la anuncia en /capabilities (sin error, sin llamadas). */
export function RequireNotifications({ children }: { children: React.ReactNode }) {
  const { hasCapability } = useAuth();
  if (hasCapability(VARIANT_NOTIFICATIONS)) return <>{children}</>;
  return (
    <div className="empty panel"><h2>Función no disponible</h2>
      <p className="muted">Este servidor no ofrece notificaciones.</p><Link className="btn" href="/">Ir al inicio</Link></div>
  );
}
