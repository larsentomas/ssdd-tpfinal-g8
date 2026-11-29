"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { devicesApi } from "@/lib/api/endpoints";
import { useAsync, toApiError } from "@/hooks/use-async";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { Pagination, usePageParam } from "@/components/pagination";
import { formatDateTime } from "@/lib/format";
import type { ApiError } from "@/lib/api/problem";
import type { PairingCode } from "@/types/models";

function Remaining({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000));
  return s === 0 ? <span className="badge offline">Venció</span> : <span className="badge online num">Vence en {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>;
}

function Pairing({ onDone }: { onDone: () => void }) {
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<PairingCode | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  async function create() {
    setBusy(true); setError(null);
    try { setCode(await devicesApi.createPairingCode(label.trim() || undefined)); } catch (e) { setError(toApiError(e)); } finally { setBusy(false); }
  }
  return (
    <section className="panel stack" aria-label="Emparejar collar">
      <h2>Emparejar un collar nuevo</h2>
      {error && <ErrorState error={error} onRetry={create} />}
      {!code ? (
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div className="field" style={{ flex: "1 1 14rem" }}><label htmlFor="label">Nombre del collar (opcional)</label>
            <input id="label" value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} placeholder="Collar de Luna" /></div>
          <button className="btn" disabled={busy} onClick={create}>{busy ? "Generando" : "Generar código"}</button>
        </div>
      ) : (
        <div className="stack">
          <div className="row"><span className="code" aria-label="Código de emparejamiento">{code.code}</span><Remaining expiresAt={code.expiresAt} /></div>
          <p className="muted">Vence el {formatDateTime(code.expiresAt)}.</p>
          <ol className="stack" style={{ paddingLeft: "1.25rem", margin: 0 }}>
            <li>Encendé la unidad y tenela cerca de tu celular con Bluetooth activado.</li>
            <li>Abrí la app móvil <strong>Ovenbird Smart</strong> e iniciá el alta de un dispositivo nuevo.</li>
            <li>Ingresá este código antes de que venza.</li>
            <li>Cuando la app confirme, volvé acá y actualizá la lista: el collar aparece libre para vincular a una mascota.</li>
          </ol>
          <div className="row"><button className="btn" onClick={onDone}>Actualizar lista</button><button className="btn ghost" onClick={() => setCode(null)}>Generar otro</button></div>
        </div>
      )}
    </section>
  );
}

export function DevicesView() {
  const page = usePageParam();
  const devices = useAsync(() => devicesApi.list({ page, limit: 20 }), [page]);
  return (
    <div className="stack">
      <div className="page-head"><h1>Collares</h1></div>
      <Pairing onDone={devices.reload} />
      <section className="stack" aria-label="Dispositivos">
        <h2>Tus dispositivos</h2>
        {devices.loading && !devices.data && <LoadingRows />}
        {devices.error && <ErrorState error={devices.error} onRetry={devices.reload} />}
        {devices.data && devices.data.data.length === 0 && <EmptyState title="Sin dispositivos" hint="Generá un código y completá el alta desde la app Ovenbird Smart." />}
        {devices.data && devices.data.data.length > 0 && (
          <div className="panel">
            <table className="table">
              <thead><tr><th>Nombre</th><th>Estado</th><th>Última señal</th><th>Mascota</th></tr></thead>
              <tbody>
                {devices.data.data.map((d) => (
                  <tr key={d.deviceId}>
                    <td data-label="Nombre"><strong>{d.name}</strong><br /><span className="muted">{d.deviceId}</span></td>
                    <td data-label="Estado"><span className={`badge ${d.online ? "online" : "offline"}`}>{d.online ? "En línea" : "Sin conexión"}</span></td>
                    <td data-label="Última señal">{formatDateTime(d.lastSeenAt)}</td>
                    <td data-label="Mascota">{d.petId ? <Link href={`/pets/${d.petId}`}>Ver mascota</Link> : <span className="badge neutral">Libre</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination meta={devices.data.meta ?? { page, limit: 20, total: devices.data.data.length }} />
          </div>
        )}
      </section>
    </div>
  );
}
