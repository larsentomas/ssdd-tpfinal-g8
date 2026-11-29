"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { notificationsApi } from "@/lib/api/notifications";
import { petsApi } from "@/lib/api/endpoints";
import { useAsync, toApiError } from "@/hooks/use-async";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { Pagination, usePageParam } from "@/components/pagination";
import { formatDateTime } from "@/lib/format";
import { RULE_BADGE, RULE_LABEL } from "./labels";
import { useUnread } from "./unread-provider";
import { RULE_TYPES, type RuleType } from "@/types/notifications";
import { useState } from "react";

const POLL_MS = 20_000;

export function FeedView() {
  const sp = useSearchParams(); const router = useRouter(); const pathname = usePathname();
  const page = usePageParam();
  const petId = sp.get("pet") || undefined;
  const rawType = sp.get("type");
  const type = RULE_TYPES.includes(rawType as RuleType) ? (rawType as RuleType) : undefined;
  const unread = sp.get("unread") === "1";
  const { refresh: refreshCount } = useUnread();
  const [actionError, setActionError] = useState<string | null>(null);

  const feed = useAsync(() => notificationsApi.feed({ page, limit: 20, petId, type, unread: unread || undefined }), [page, petId, type, unread]);
  const pets = useAsync(() => petsApi.list({ page: 1, limit: 100 }).catch(() => null), []);

  // Polling mientras la sesion esta activa y la pestana visible
  const { reload } = feed;
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) { reload(); refreshCount(); } }, POLL_MS);
    return () => clearInterval(t);
  }, [reload, refreshCount]);

  const setParam = (k: string, v: string | null) => {
    const q = new URLSearchParams(sp.toString()); q.delete("page");
    if (v) q.set(k, v); else q.delete(k);
    router.replace(`${pathname}?${q}`, { scroll: false });
  };
  async function markRead(id: string) {
    setActionError(null);
    try { await notificationsApi.markRead(id); reload(); refreshCount(); } catch (e) { setActionError(toApiError(e).detail); }
  }

  return (
    <div className="stack">
      <div className="page-head"><h1>Alertas</h1><Link className="btn ghost" href="/notifications/settings">Preferencias</Link></div>

      <div className="panel filters" role="search" aria-label="Filtros">
        <div className="field"><label htmlFor="f-pet">Mascota</label>
          <select id="f-pet" value={petId ?? ""} onChange={(e) => setParam("pet", e.target.value || null)}>
            <option value="">Todas</option>{pets.data?.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="field"><label htmlFor="f-type">Tipo</label>
          <select id="f-type" value={type ?? ""} onChange={(e) => setParam("type", e.target.value || null)}>
            <option value="">Todos</option>{RULE_TYPES.map((t) => <option key={t} value={t}>{RULE_LABEL[t]}</option>)}</select></div>
        <label className="check"><input type="checkbox" checked={unread} onChange={(e) => setParam("unread", e.target.checked ? "1" : null)} /> Solo no leídas</label>
      </div>

      {actionError && <div className="banner error" role="alert">{actionError}</div>}
      {feed.loading && !feed.data && <LoadingRows />}
      {feed.error && <ErrorState error={feed.error} onRetry={feed.reload} />}
      {feed.data && feed.data.data.length === 0 && (
        <EmptyState title={unread || petId || type ? "Nada con estos filtros" : "Todo tranquilo"} hint="Los avisos de batería baja, sin conexión y de regreso aparecen acá." />
      )}
      {feed.data && feed.data.data.length > 0 && (
        <div className="panel">
          <table className="table">
            <thead><tr><th>Aviso</th><th>Mascota</th><th>Cuándo</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {feed.data.data.map((n) => (
                <tr key={n.id} className={n.readAt ? "" : "unread"}>
                  <td data-label="Aviso"><span className={`badge ${RULE_BADGE[n.type] ?? "neutral"}`}>{RULE_LABEL[n.type] ?? n.type}</span>{" "}
                    {!n.readAt && <span className="badge neutral">Nueva</span>}<br /><span>{n.message}</span></td>
                  <td data-label="Mascota">{n.petId ? <Link href={`/pets/${n.petId}`}>{n.petName}</Link> : <span className="muted">{n.petName} (eliminada)</span>}</td>
                  <td data-label="Cuándo" className="num">{formatDateTime(n.createdAt)}</td>
                  <td className="actions">{!n.readAt && <button className="btn ghost small" onClick={() => markRead(n.id)}>Marcar leída</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination meta={feed.data.meta} />
        </div>
      )}
    </div>
  );
}
