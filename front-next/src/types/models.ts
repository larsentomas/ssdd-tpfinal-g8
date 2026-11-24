// Modelos base (spec seccion 6)
export interface AuthToken { accessToken: string; tokenType: "Bearer"; expiresIn: number }
export interface User { id: string; email: string; name: string; phone?: string | null }
export type Species = "dog" | "cat" | "other";
export interface Pet {
  id: string; name: string; species: Species; breed?: string | null; birthDate?: string | null;
  photoUrl?: string | null; deviceId: string | null; createdAt: string; updatedAt: string;
}
export type PetInput = Pick<Pet, "name" | "species"> & Partial<Pick<Pet, "breed" | "birthDate" | "photoUrl">>;
export interface Device { deviceId: string; name: string; productId: string; online: boolean; lastSeenAt: string | null; petId: string | null }
export interface PairingCode { code: string; expiresAt: string }
export interface EmbedToken { token: string; expiresAt: string }
export interface EmbedTokenRequest { deviceIds?: string[]; petId?: string; ttlS?: number }
export interface Capabilities { apiVersion: string; variants: string[] }
export interface Page<T> { data: T[]; meta: { page: number; limit: number; total: number } }
export interface PageQuery { page?: number; limit?: number }
export interface ProblemFieldError { field: string; message: string }
export interface Problem { type: string; title: string; status: number; detail: string; code: string; errors?: ProblemFieldError[] }
