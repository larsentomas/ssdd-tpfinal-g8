import { api, pageQuery } from "./client";
import type { AuthToken, Capabilities, Device, EmbedToken, EmbedTokenRequest, PairingCode, Page, PageQuery, Pet, PetInput, User } from "@/types/models";

// Las 14 rutas comunes (spec seccion 7)
export const authApi = {
  register: (b: { email: string; password: string; name: string; phone?: string }) => api<AuthToken>("/auth/register", { method: "POST", body: b, auth: false }),
  login: (b: { email: string; password: string }) => api<AuthToken>("/auth/login", { method: "POST", body: b, auth: false }),
  me: () => api<User>("/auth/me"),
};
export const petsApi = {
  list: (q?: PageQuery) => api<Page<Pet>>("/pets", { query: pageQuery(q) }),
  get: (id: string) => api<Pet>(`/pets/${id}`),
  create: (b: PetInput) => api<Pet>("/pets", { method: "POST", body: b }),
  update: (id: string, b: Partial<PetInput>) => api<Pet>(`/pets/${id}`, { method: "PATCH", body: b }),
  remove: (id: string) => api(`/pets/${id}`, { method: "DELETE" }),
  linkDevice: (id: string, deviceId: string) => api<Pet>(`/pets/${id}/device`, { method: "PUT", body: { deviceId } }),
  unlinkDevice: (id: string) => api(`/pets/${id}/device`, { method: "DELETE" }),
};
export const devicesApi = {
  createPairingCode: (label?: string) => api<PairingCode>("/pairing-codes", { method: "POST", body: label ? { label } : {} }),
  list: (q?: PageQuery) => api<Page<Device>>("/devices", { query: pageQuery(q) }),
};
export const mapApi = {
  /** Unico origen del token que consume @ovenbird/react. */
  embedToken: (b: EmbedTokenRequest = {}) => api<EmbedToken>("/embed-token", { method: "POST", body: b }),
};
export const capabilitiesApi = {
  get: () => api<Capabilities>("/capabilities", { auth: false }),
};
