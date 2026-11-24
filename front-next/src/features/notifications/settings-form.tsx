"use client";
import { useState } from "react";
import { notificationsApi } from "@/lib/api/notifications";
import { toApiError } from "@/hooks/use-async";
import { DEFAULT_TZ, crossesMidnight, timeZones } from "./labels";
import type { ApiError } from "@/lib/api/problem";
import type { NotificationSettings } from "@/types/notifications";

export function SettingsForm({ initial, onSaved }: { initial: NotificationSettings; onSaved: (s: NotificationSettings) => void }) {
  const q = initial.quiet ?? { enabled: false, start: "22:00", end: "07:00" };
  const [tz, setTz] = useState(initial.timezone || DEFAULT_TZ);
  const [enabled, setEnabled] = useState(q.enabled);
  const [start, setStart] = useState(q.start);
  const [end, setEnd] = useState(q.end);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const invalid = enabled && start === end;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (invalid) return;
    setBusy(true); setError(null); setSaved(false);
    try { onSaved(await notificationsApi.updateSettings({ timezone: tz, quiet: { enabled, start, end } })); setSaved(true); }
    catch (err) { setError(toApiError(err)); } finally { setBusy(false); }
  }

  return (
    <form className="stack" onSubmit={save} noValidate>
      <h2>Horario de silencio</h2>
      <p className="muted">Durante el silencio los avisos no suenan: se guardan en el feed y, cuando termina, recibís un único resumen.
        El horario puede cruzar la medianoche (por ejemplo de 22:00 a 07:00).</p>
      {error && <div className="banner error" role="alert">{error.detail}</div>}
      {saved && <div className="banner info" role="status">Preferencias guardadas.</div>}
      <div className="field"><label htmlFor="tz">Zona horaria</label>
        <select id="tz" value={tz} onChange={(e) => setTz(e.target.value)}>{timeZones(tz).map((z) => <option key={z}>{z}</option>)}</select>
        <button type="button" className="linkbtn" style={{ justifySelf: "start", padding: 0 }} onClick={() => setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TZ)}>Usar la zona de este navegador</button></div>
      <label className="check"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Activar horario de silencio</label>
      <div className="form-grid">
        <div className="field"><label htmlFor="qs">Desde</label><input id="qs" type="time" value={start} disabled={!enabled} onChange={(e) => setStart(e.target.value)} /></div>
        <div className="field"><label htmlFor="qe">Hasta</label><input id="qe" type="time" value={end} disabled={!enabled} onChange={(e) => setEnd(e.target.value)} /></div>
      </div>
      {enabled && !invalid && <p className="muted">Silencio de {start} a {end}{crossesMidnight(start, end) ? ", cruza la medianoche y termina al día siguiente" : ""}, hora de {tz}.</p>}
      {invalid && <p className="banner error" role="alert">El inicio y el fin no pueden ser iguales.</p>}
      <div><button className="btn" disabled={busy || invalid}>{busy ? "Guardando" : "Guardar"}</button></div>
    </form>
  );
}
