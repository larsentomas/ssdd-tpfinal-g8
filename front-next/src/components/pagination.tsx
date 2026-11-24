"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { Page } from "@/types/models";

/** La pagina vive en la URL (?page=N). */
export function usePageParam() {
  const n = Number(useSearchParams().get("page") ?? 1);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

export function Pagination({ meta }: { meta: Page<unknown>["meta"] }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const pages = Math.max(1, Math.ceil(meta.total / meta.limit));
  if (pages <= 1) return null;
  const href = (p: number) => { const q = new URLSearchParams(sp.toString()); q.set("page", String(p)); return `${pathname}?${q}`; };
  return (
    <nav className="pager" aria-label="Paginación">
      {meta.page > 1 ? <Link className="btn ghost small" href={href(meta.page - 1)}>Anterior</Link> : <span />}
      <span className="muted num">Página {meta.page} de {pages}</span>
      {meta.page < pages ? <Link className="btn ghost small" href={href(meta.page + 1)}>Siguiente</Link> : <span />}
    </nav>
  );
}
