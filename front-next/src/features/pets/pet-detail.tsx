"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { devicesApi, petsApi } from "@/lib/api/endpoints";
import { useAsync, toApiError } from "@/hooks/use-async";
import { ErrorState, LoadingRows } from "@/components/states";
import { formatDateTime } from "@/lib/format";
import { PetForm } from "./pet-form";
import { useAuth } from "@/providers/auth-provider";
import { RulesPanel } from "@/features/notifications/rules-panel";
import type { ApiError } from "@/lib/api/problem";
import type { Device, Pet } from "@/types/models";

export function PetDetail({ petId }: { petId: string }) {
  const pet = useAsync(() => petsApi.get(petId), [petId]);
  if (pet.loading && !pet.data) return <LoadingRows />;
  if (pet.error) return <div className="stack"><Link href="/pets">Volver a mascotas</Link><ErrorState error={pet.error} onRetry={pet.reload} /></div>;
  if (!pet.data) return null;
  return <Loaded pet={pet.data} reload={pet.reload} />;
}

function Loaded({ pet, reload }: { pet: Pet; reload: () => void }) {
  const [saved, setSaved] = useState(false);
  const { hasCapability } = useAuth();
  return (
    <div className="stack">
      <Link href="/pets">Volver a mascotas</Link>
      <h1>{pet.name}</h1>
      <section className="panel stack" aria-label="Datos">
        <h2>Datos</h2>
        {saved && <div className="banner info" role="status">Cambios guardados.</div>}
        <PetForm initial={pet} submitLabel="Guardar cambios" onSubmit={async (b) => { await petsApi.update(pet.id, b); setSaved(true); reload(); }} />
      </section>
      <DevicePanel pet={pet} reload={reload} />
      {hasCapability("notifications") && <section className="panel"><RulesPanel petId={pet.id} /></section>}
      <DeletePanel pet={pet} />
    </div>
  );
}

function DevicePanel({ pet, reload }: { pet: Pet; reload: () => void }) {
  const devices = useAsync(() => devicesApi.list({ page: 1, limit: 100 }), [pet.deviceId]);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await fn(); setPick(""); reload(); } catch (e) { setError(toApiError(e)); } finally { setBusy(false); }
  }
  const all: Device[] = devices.data?.data ?? [];
  const current = all.find((d) => d.deviceId === pet.deviceId);
  const free = all.filter((d) => d.petId === null);

  return (
    <section className="panel stack" aria-label="Collar">
      <h2>Collar</h2>
      {error && <div className="banner error" role="alert">{error.detail}</div>}
      {devices.error && <ErrorState error={devices.error} onRetry={devices.reload} />}
      {pet.deviceId ? (
        <div className="row between">
          <div>
            <strong>{current?.name ?? pet.deviceId}</strong>
            <p className="muted">{current ? `${current.online ? "En línea" : "Sin conexión"}, última señal: ${formatDateTime(current.lastSeenAt)}` : `ID ${pet.deviceId}`}</p>
          </div>
          <button className="btn ghost" disabled={busy} onClick={() => run(() => petsApi.unlinkDevice(pet.id))}>Desvincular</button>
        </div>
      ) : devices.loading && !devices.data ? <LoadingRows rows={1} />
      : free.length > 0 ? (
        <div className="row">
          <div className="field" style={{ flex: "1 1 14rem" }}>
            <label htmlFor="device">Collares libres</label>
            <select id="device" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Elegí un collar</option>
              {free.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.name} ({d.online ? "en línea" : "sin conexión"})</option>)}
            </select>
          </div>
          <button className="btn" disabled={!pick || busy} onClick={() => run(() => petsApi.linkDevice(pet.id, pick))}>{busy ? "Vinculando" : "Vincular"}</button>
        </div>
      ) : !devices.error && (
        <p className="muted">No hay collares libres. <Link href="/devices">Generá un código de emparejamiento</Link> para registrar uno nuevo.</p>
      )}
    </section>
  );
}

function DeletePanel({ pet }: { pet: Pet }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  async function remove() {
    setBusy(true); setError(null);
    try { await petsApi.remove(pet.id); router.replace("/pets"); } catch (e) { setError(toApiError(e)); setBusy(false); }
  }
  return (
    <section className="panel stack" aria-label="Eliminar">
      <h2>Eliminar mascota</h2>
      {error && <div className="banner error" role="alert">{error.detail}</div>}
      {!confirm ? <div><button className="btn ghost" onClick={() => setConfirm(true)}>Eliminar</button></div> : (
        <>
          <p>Se elimina {pet.name} y se desvincula su collar. No se puede deshacer.</p>
          <div className="row"><button className="btn danger" disabled={busy} onClick={remove}>{busy ? "Eliminando" : "Sí, eliminar"}</button>
            <button className="btn ghost" onClick={() => setConfirm(false)}>Cancelar</button></div>
        </>
      )}
    </section>
  );
}

