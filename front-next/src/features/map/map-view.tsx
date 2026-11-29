"use client";
import { useCallback, useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BatteryIndicator, DeviceMap, OnlineBadge, OvenbirdProvider, useDeviceStatus } from "@ovenbird/react";
import { mapApi, petsApi } from "@/lib/api/endpoints";
import { OVENBIRD_URL } from "@/lib/config";
import { useAsync } from "@/hooks/use-async";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import type { Pet } from "@/types/models";

/** Fila de mascota con estado en vivo (SSE via useDeviceStatus). */
function PetPick({ pet, selected, onSelect }: { pet: Pet; selected: boolean; onSelect: () => void }) {
  const { status, online, loading, error } = useDeviceStatus(pet.deviceId!);
  const raw = status?.dps?.battery_pct?.value;
  const pct = typeof raw === "number" ? raw : null;
  return (
    <button className="pet-pick" aria-pressed={selected} onClick={onSelect}>
      <strong>{pet.name}</strong>
      {error ? <span className="muted">Sin estado en vivo</span> : loading && !status ? <span className="muted">Conectando</span> : (
        <span className="row">
          <OnlineBadge online={online} lastSeenAt={status?.lastSeenAt} />
          <BatteryIndicator pct={pct} />
        </span>
      )}
    </button>
  );
}

function LiveMap({ pets }: { pets: Pet[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const ids = useMemo(() => pets.map((p) => p.deviceId!), [pets]);
  const key = ids.join(",");
  // getToken estable: el SDK renueva con el cuando el token vence o responde 401.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const getToken = useCallback(async () => (await mapApi.embedToken({ deviceIds: ids })).token, [key]);

  const selectedId = sp.get("pet");
  const selected = pets.find((p) => p.id === selectedId);
  const select = (p: Pet) => { const q = new URLSearchParams(sp.toString()); q.set("pet", p.id); router.replace(`${pathname}?${q}`, { scroll: false }); };

  return (
    <OvenbirdProvider baseUrl={OVENBIRD_URL} getToken={getToken}>
      <div className="live">
        <div className="stack" role="group" aria-label="Mascotas">
          {pets.map((p) => <PetPick key={p.id} pet={p} selected={p.id === selected?.id} onSelect={() => select(p)} />)}
          {!selected && <p className="muted">Elegí una mascota para centrar el mapa en ella.</p>}
        </div>
        <div className="map-box">
          <DeviceMap
            deviceIds={ids}
            followDeviceId={selected?.deviceId ?? undefined}
            showTrail trailMinutes={30} height={440}
            onMarkerClick={(deviceId) => { const p = pets.find((x) => x.deviceId === deviceId); if (p) select(p); }}
            renderPopup={(d) => <strong>{pets.find((p) => p.deviceId === d.deviceId)?.name ?? d.name}</strong>}
          />
        </div>
      </div>
    </OvenbirdProvider>
  );
}

const MAX_EMBED_DEVICES = 50;

export function MapView() {
  const pets = useAsync(() => petsApi.list({ page: 1, limit: 100 }), []);
  const allLinked = (pets.data?.data ?? []).filter((p) => p.deviceId);
  // POST /embed-token acepta como maximo 50 dispositivos (contrato comun).
  const linked = allLinked.slice(0, MAX_EMBED_DEVICES);
  return (
    <div className="stack">
      <div className="page-head"><h1>Mapa en vivo</h1></div>
      {pets.loading && !pets.data && <LoadingRows />}
      {pets.error && <ErrorState error={pets.error} onRetry={pets.reload} />}
      {pets.data && linked.length === 0 && (
        <EmptyState title="Ninguna mascota tiene collar" hint="Vinculá un collar a una mascota para verla en el mapa."
          action={<Link className="btn" href="/pets">Ir a mascotas</Link>} />
      )}
      {allLinked.length > MAX_EMBED_DEVICES && <div className="banner info" role="status">El mapa muestra las primeras {MAX_EMBED_DEVICES} mascotas con collar.</div>}
      {!OVENBIRD_URL && <div className="banner error" role="alert">Falta NEXT_PUBLIC_OVENBIRD_URL en .env.local: el mapa en vivo no puede conectarse a Ovenbird.</div>}
      {OVENBIRD_URL && linked.length > 0 && <LiveMap pets={linked} />}
    </div>
  );
}

