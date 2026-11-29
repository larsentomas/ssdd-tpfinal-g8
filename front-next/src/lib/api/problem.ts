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

/**
 * Mensajes en espanol por `code` (RFC 9457). El backend del grupo responde `detail` en ingles y los de
 * otros grupos pueden usar cualquier idioma: si el code es conocido se muestra este texto, si no, el `detail`
 * original. VALIDATION_ERROR no se traduce porque su detail trae que campo fallo.
 */
const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "Email o contraseña incorrectos.",
  EMAIL_ALREADY_EXISTS: "Ya existe una cuenta con ese email.",
  EMAIL_TAKEN: "Ya existe una cuenta con ese email.",
  UNAUTHORIZED: "Tu sesión venció. Volvé a iniciar sesión.",
  RATE_LIMITED: "Demasiados intentos. Esperá un momento y probá de nuevo.",
  PET_NOT_FOUND: "No encontramos esa mascota.",
  DEVICE_NOT_FOUND: "No encontramos ese collar.",
  DEVICE_FORBIDDEN: "Ese collar no pertenece a tu cuenta.",
  DEVICE_ALREADY_LINKED: "Ese collar ya está vinculado a otra mascota.",
  PET_ALREADY_HAS_DEVICE: "Esta mascota ya tiene un collar. Desvinculalo antes de elegir otro.",
  NO_LINKED_DEVICES: "Todavía no hay collares vinculados para mostrar en el mapa.",
  TOO_MANY_DEVICES: "Se pueden mostrar hasta 50 collares a la vez.",
  DEVICE_SELECTION_MISMATCH: "La mascota y el collar seleccionados no coinciden.",
  PAIRING_IN_PROGRESS: "Ya hay un emparejamiento en curso. Esperá a que termine o venza (10 minutos) y probá de nuevo.",
  PAIRING_AMBIGUOUS: "Aparecieron varios collares nuevos a la vez y no se pudo saber cuál es el tuyo. Contactá a la cátedra para resolverlo.",
  OVENBIRD_ERROR: "La plataforma Ovenbird no pudo completar la operación. Probá de nuevo en unos minutos.",
  OVENBIRD_UNAVAILABLE: "La plataforma Ovenbird no está disponible en este momento. Probá de nuevo en unos minutos.",
  NOTIFICATION_NOT_FOUND: "No encontramos ese aviso.",
  RULE_NOT_FOUND: "No encontramos esa regla.",
  INVALID_RULE_PARAMETER: "Ese parámetro no corresponde a esta regla.",
  INVALID_TIMEZONE: "La zona horaria no es válida.",
  INVALID_QUIET_HOURS: "El horario de silencio debe tener inicio y fin distintos.",
  PUSH_NOT_CONFIGURED: "El servidor no tiene las notificaciones push configuradas.",
  INVALID_PUSH_ENDPOINT: "Este navegador usa un servicio de push que el servidor no admite.",
  INVALID_PUSH_KEYS: "La suscripción push del navegador no es válida. Probá desactivar y volver a activar.",
  SUBSCRIPTION_IN_USE: "Este navegador tiene push activado con otra cuenta. Cerrá esa sesión primero.",
  NOT_FOUND: "No encontramos lo que buscabas.",
  NETWORK_ERROR: "No se pudo conectar con el servidor.",
};

export async function parseProblem(res: Response): Promise<ApiError> {
  const ct = res.headers.get("content-type") ?? "";
  let body: Partial<Problem> & { message?: string } = {};
  if (ct.includes("json")) { try { body = await res.json(); } catch { /* cuerpo vacio */ } }
  const code = body.code ?? (res.status === 404 ? "NOT_FOUND" : res.status === 401 ? "UNAUTHORIZED" : "UNKNOWN_ERROR");
  const serverError = (body.status ?? res.status) >= 500 && !MESSAGES[code];
  return new ApiError({
    type: body.type ?? "about:blank",
    // Titulo generico en espanol: el `title` del servidor es solo una categoria y puede venir en otro idioma.
    title: (body.status ?? res.status) >= 500 ? "Error del servidor" : "No se pudo completar",
    status: body.status ?? res.status,
    detail: MESSAGES[code] ?? (serverError ? "El servidor tuvo un problema. Probá de nuevo en unos minutos." : body.detail ?? body.message ?? res.statusText ?? "Error inesperado"),
    code,
    errors: body.errors,
  });
}
export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;
