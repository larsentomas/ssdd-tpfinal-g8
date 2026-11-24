"use client";
import { useEffect, useState } from "react";
import { disablePush, currentSubscription, enablePush, pushSupport } from "@/lib/push";
import { toApiError } from "@/hooks/use-async";
import type { ApiError } from "@/lib/api/problem";

type View = "checking" | "insecure" | "unsupported" | "denied" | "off" | "on";

export function PushPanel() {
  const [view, setView] = useState<View>("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);

  useEffect(() => {
    const s = pushSupport();
    if (!s.ok) { setView(s.reason); return; }
    if (Notification.permission === "denied") { setView("denied"); return; }
    currentSubscription().then((sub) => setView(sub ? "on" : "off")).catch(() => setView("off"));
  }, []);

  async function toggle() {
    setBusy(true); setError(null);
    try {
      if (view === "on") { await disablePush(); setView("off"); }
      else { await enablePush(); setView("on"); }
    } catch (e) {
      if (e instanceof Error && e.message === "PERMISSION_DENIED") setView("denied");
      else if (e instanceof Error && e.message.startsWith("PERMISSION_")) setError("No diste permiso. Podés intentarlo de nuevo cuando quieras.");
      else setError(toApiError(e));
    } finally { setBusy(false); }
  }

  const msg: Partial<Record<View, string>> = {
    insecure: "Las notificaciones push requieren HTTPS o localhost. Abrí la app desde una dirección segura.",
    unsupported: "Este navegador no soporta notificaciones push.",
    denied: "El navegador bloqueó las notificaciones. Habilitalas en los permisos del sitio y recargá la página.",
  };
  return (
    <section className="stack" aria-label="Notificaciones push">
      <h2>Notificaciones push</h2>
      <p className="muted">Recibí los avisos en este dispositivo aunque la app esté cerrada. Cada regla tiene su propio interruptor de push.</p>
      {error && <div className="banner error" role="alert">{typeof error === "string" ? error : error.code === "PUSH_NOT_CONFIGURED" ? "El servidor no tiene Web Push configurado." : error.detail}</div>}
      {msg[view] ? <div className="banner info" role="status">{msg[view]}</div> : (
        <div className="row">
          <span className={`badge ${view === "on" ? "online" : "neutral"}`}>{view === "checking" ? "Verificando" : view === "on" ? "Activadas en este dispositivo" : "Desactivadas"}</span>
          <button className={view === "on" ? "btn ghost" : "btn"} disabled={busy || view === "checking"} onClick={toggle}>
            {busy ? "Procesando" : view === "on" ? "Desactivar en este dispositivo" : "Activar en este dispositivo"}</button>
        </div>
      )}
    </section>
  );
}
