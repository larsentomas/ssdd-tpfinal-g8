import type { Species } from "@/types/models";

export const SPECIES_LABEL: Record<Species, string> = { dog: "Perro", cat: "Gato", other: "Otro" };
const dt = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short" });
export const formatDateTime = (iso?: string | null) => (iso ? dt.format(new Date(iso)) : "Sin datos");
export const formatDate = (iso?: string | null) => (iso ? new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(iso)) : "");
/** "2020-03-01T00:00:00.000Z" -> "2020-03-01" para <input type="date"> */
export const toDateInput = (iso?: string | null) => (iso ? iso.slice(0, 10) : "");
