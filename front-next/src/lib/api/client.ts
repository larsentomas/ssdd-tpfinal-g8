import { API_URL } from "@/lib/config";
import { ApiError, parseProblem } from "./problem";
import { tokenStore } from "./token-store";
import type { PageQuery } from "@/types/models";

type Query = Record<string, string | number | boolean | undefined | null>;
export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Query;
  /** false = no enviar Bearer (rutas publicas). Default true. */
  auth?: boolean;
  signal?: AbortSignal;
}

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: (() => void) | null) => { onUnauthorized = fn; };

function buildUrl(path: string, query?: Query) {
  const url = new URL(API_URL + (path.startsWith("/") ? path : `/${path}`));
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  return url.toString();
}

export async function api<T = void>(path: string, opt: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, query, auth = true, signal } = opt;
  const headers: Record<string, string> = { Accept: "application/json, application/problem+json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = auth ? tokenStore.get() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, query), { method, headers, signal, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError({ type: "about:blank", title: "Sin conexion", status: 0, detail: "No se pudo conectar con el servidor.", code: "NETWORK_ERROR" });
  }
  if (!res.ok) {
    const err = await parseProblem(res);
    if (res.status === 401 && token) { tokenStore.clear(); onUnauthorized?.(); }
    throw err;
  }
  if (res.status === 204 || res.headers.get("content-length") === "0") return undefined as T;
  return (await res.json()) as T;
}

export const pageQuery = (q: PageQuery = {}) => ({ page: q.page ?? 1, limit: q.limit ?? 20 });
