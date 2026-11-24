import type { Problem, ProblemFieldError } from "@/types/models";

/** Error RFC 9457 normalizado. Siempre tiene status/code/detail aunque el servidor no mande problem+json. */
export class ApiError extends Error implements Problem {
  type: string; title: string; status: number; detail: string; code: string; errors?: ProblemFieldError[];
  constructor(p: Problem) {
    super(p.detail || p.title);
    this.name = "ApiError";
    Object.assign(this, p);
    this.type = p.type; this.title = p.title; this.status = p.status; this.detail = p.detail; this.code = p.code; this.errors = p.errors;
  }
  fieldError(field: string) { return this.errors?.find((e) => e.field === field)?.message; }
}

export async function parseProblem(res: Response): Promise<ApiError> {
  const ct = res.headers.get("content-type") ?? "";
  let body: Partial<Problem> & { message?: string } = {};
  if (ct.includes("json")) { try { body = await res.json(); } catch { /* cuerpo vacio */ } }
  return new ApiError({
    type: body.type ?? "about:blank",
    title: body.title ?? res.statusText ?? "Error",
    status: body.status ?? res.status,
    detail: body.detail ?? body.message ?? res.statusText ?? "Error inesperado",
    code: body.code ?? (res.status === 404 ? "NOT_FOUND" : res.status === 401 ? "UNAUTHORIZED" : "UNKNOWN_ERROR"),
    errors: body.errors,
  });
}
export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;
