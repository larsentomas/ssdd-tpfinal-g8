import { HttpException } from '@nestjs/common';
export function fail(status: number, code: string, detail: string): never {
  throw new HttpException({ code, message: detail }, status);
}
export function petView(p: any) {
  return {
    id: p.id,
    name: p.name,
    species: p.species,
    breed: p.breed,
    birthDate: p.birth_date,
    photoUrl: p.photo_url,
    deviceId: p.device_id,
    createdAt: new Date(p.created_at).toISOString(),
    updatedAt: new Date(p.updated_at).toISOString(),
  };
}
export function userView(u: any) {
  return { id: u.id, email: u.email, name: u.name, phone: u.phone };
}
export function pageView(data: unknown[], page: number, limit: number, total: number) {
  return { data, meta: { page, limit, total } };
}
