import type { ReactNode } from "react";
import type { ApiError } from "@/lib/api/problem";

export function LoadingRows({ rows = 3 }: { rows?: number }) {
  return <div className="stack" aria-busy="true" aria-label="Cargando">{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" />)}</div>;
}

/** Muestra el detalle RFC 9457 (detail + errores por campo) y un reintento. */
export function ErrorState({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  return (
    <div className="banner error stack" role="alert">
      <p><strong>{error.title || "Error"}</strong>: {error.detail}</p>
      {error.errors?.length ? <ul>{error.errors.map((e) => <li key={e.field + e.message}>{e.field}: {e.message}</li>)}</ul> : null}
      <p className="muted">Código {error.code}{error.status ? `, HTTP ${error.status}` : ""}</p>
      {onRetry && <div><button className="btn ghost small" onClick={onRetry}>Reintentar</button></div>}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return <div className="empty panel"><h3>{title}</h3>{hint && <p className="muted">{hint}</p>}{action}</div>;
}
