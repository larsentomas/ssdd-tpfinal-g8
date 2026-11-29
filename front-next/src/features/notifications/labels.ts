export const RULE_LABEL = { low_battery: "Batería baja", offline: "Sin conexión", back_online: "De vuelta en línea" } as const;
export const RULE_HINT = {
  low_battery: "Avisa cuando la batería del collar baja del umbral.",
  offline: "Avisa cuando el collar deja de reportar, pasada la demora.",
  back_online: "Avisa cuando el collar vuelve a reportar.",
} as const;
export const RULE_BADGE = { low_battery: "battery", offline: "offline", back_online: "online" } as const;

const FALLBACK = ["America/Argentina/Buenos_Aires", "America/Argentina/Cordoba", "America/Montevideo", "America/Santiago", "America/Sao_Paulo", "America/Bogota", "America/Mexico_City", "America/New_York", "Europe/Madrid", "UTC"];
export const DEFAULT_TZ = "America/Argentina/Buenos_Aires";

export function timeZones(current?: string): string[] {
  let list: string[];
  try { list = (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf("timeZone"); } catch { list = FALLBACK; }
  const set = new Set(list.length ? list : FALLBACK);
  set.add(DEFAULT_TZ); if (current) set.add(current);
  return [...set].sort();
}

export const crossesMidnight = (start: string, end: string) => start > end; // "HH:mm" compara lexicograficamente
