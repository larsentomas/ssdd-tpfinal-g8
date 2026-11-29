"use client";
import Link from "next/link";
import { useState } from "react";
import { devicesApi, petsApi } from "@/lib/api/endpoints";
import { useAsync } from "@/hooks/use-async";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { Pagination, usePageParam } from "@/components/pagination";
import { SPECIES_LABEL } from "@/lib/format";
import { PetForm } from "./pet-form";
import type { Device } from "@/types/models";

export function PetsList() {
  const page = usePageParam();
  const [creating, setCreating] = useState(false);
  const pets = useAsync(() => petsApi.list({ page, limit: 20 }), [page]);
  // Estado de collares: si falla (502/503) la lista de mascotas sigue funcionando.
  const devices = useAsync(() => devicesApi.list({ page: 1, limit: 100 }).catch(() => null), []);
  const byId = new Map<string, Device>((devices.data?.data ?? []).map((d) => [d.deviceId, d]));

  return (
    <div className="stack">
      <div className="page-head"><h1>Mascotas</h1>
        {!creating && <button className="btn" onClick={() => setCreating(true)}>Nueva mascota</button>}</div>

      {creating && (
        <section className="panel stack" aria-label="Nueva mascota">
          <h2>Nueva mascota</h2>
          <PetForm submitLabel="Crear mascota" onCancel={() => setCreating(false)}
            onSubmit={async (b) => { await petsApi.create(b); setCreating(false); pets.reload(); }} />
        </section>
      )}

      {pets.loading && !pets.data && <LoadingRows />}
      {pets.error && <ErrorState error={pets.error} onRetry={pets.reload} />}
      {pets.data && pets.data.data.length === 0 && (
        <EmptyState title="Todavía no hay mascotas" hint="Cargá la primera para vincularle un collar y verla en el mapa."
          action={!creating ? <button className="btn" onClick={() => setCreating(true)}>Agregar mascota</button> : undefined} />
      )}
      {pets.data && pets.data.data.length > 0 && (
        <div className="panel">
          <table className="table">
            <thead><tr><th>Nombre</th><th>Especie</th><th>Collar</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {pets.data.data.map((p) => {
                const d = p.deviceId ? byId.get(p.deviceId) : undefined;
                return (
                  <tr key={p.id}>
                    <td data-label="Nombre"><Link href={`/pets/${p.id}`}><strong>{p.name}</strong></Link></td>
                    <td data-label="Especie">{SPECIES_LABEL[p.species] ?? p.species}{p.breed ? `, ${p.breed}` : ""}</td>
                    <td data-label="Collar">{!p.deviceId ? <span className="badge neutral">Sin collar</span>
                      : d ? <span className={`badge ${d.online ? "online" : "offline"}`}>{d.online ? "En línea" : "Sin conexión"}</span>
                      : <span className="badge neutral">Vinculado</span>}</td>
                    <td className="actions"><Link className="btn ghost small" href={`/pets/${p.id}`}>Abrir</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Pagination meta={pets.data.meta} />
        </div>
      )}
    </div>
  );
}
