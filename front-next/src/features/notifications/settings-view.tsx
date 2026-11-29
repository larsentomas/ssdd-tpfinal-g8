"use client";
import Link from "next/link";
import { useState } from "react";
import { notificationsApi } from "@/lib/api/notifications";
import { petsApi } from "@/lib/api/endpoints";
import { useAsync } from "@/hooks/use-async";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { PushPanel } from "./push-panel";
import { RulesPanel } from "./rules-panel";
import { SettingsForm } from "./settings-form";

export function SettingsView() {
  const settings = useAsync(() => notificationsApi.getSettings(), []);
  const pets = useAsync(() => petsApi.list({ page: 1, limit: 100 }), []);
  const [petId, setPetId] = useState("");
  const list = pets.data?.data ?? [];
  const selected = petId || list[0]?.id || "";
  return (
    <div className="stack">
      <Link href="/notifications">Volver a alertas</Link>
      <h1>Preferencias de alertas</h1>
      <div className="panel stack">
        {settings.loading && !settings.data && <LoadingRows rows={2} />}
        {settings.error && <ErrorState error={settings.error} onRetry={settings.reload} />}
        {settings.data && <SettingsForm initial={settings.data} onSaved={() => settings.reload()} />}
      </div>
      <div className="panel"><PushPanel /></div>
      <div className="panel stack">
        {pets.loading && !pets.data && <LoadingRows rows={1} />}
        {pets.error && <ErrorState error={pets.error} onRetry={pets.reload} />}
        {pets.data && list.length === 0 && <EmptyState title="Sin mascotas" hint="Creá una mascota para configurar sus alertas." action={<Link className="btn" href="/pets">Ir a mascotas</Link>} />}
        {list.length > 0 && (
          <>
            <div className="field"><label htmlFor="pet">Mascota</label>
              <select id="pet" value={selected} onChange={(e) => setPetId(e.target.value)}>{list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <RulesPanel petId={selected} />
          </>
        )}
      </div>
    </div>
  );
}
