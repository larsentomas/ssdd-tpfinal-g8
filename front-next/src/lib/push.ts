import { notificationsApi } from "@/lib/api/notifications";

const STORE = "g8.push.sub";
type Stored = { endpoint: string; id: string };
const read = (): Stored | null => { try { return JSON.parse(localStorage.getItem(STORE) ?? "null"); } catch { return null; } };

export type PushSupport = { ok: true } | { ok: false; reason: "insecure" | "unsupported" };
export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return { ok: false, reason: "unsupported" };
  if (!window.isSecureContext) return { ok: false, reason: "insecure" };
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return { ok: false, reason: "unsupported" };
  return { ok: true };
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

/** Suscripcion actual de este navegador (o null). */
export async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function enablePush(): Promise<void> {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("PERMISSION_" + perm.toUpperCase());
  const reg = await registration();
  const { publicKey } = await notificationsApi.pushPublicKey();
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  const json = sub.toJSON();
  const { id } = await notificationsApi.subscribePush({ endpoint: sub.endpoint, keys: { p256dh: json.keys!.p256dh, auth: json.keys!.auth } });
  localStorage.setItem(STORE, JSON.stringify({ endpoint: sub.endpoint, id } satisfies Stored));
}

export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  if (sub) {
    let stored = read();
    if (!stored || stored.endpoint !== sub.endpoint) {
      // Sin id local: el POST es idempotente por endpoint y devuelve el id.
      const j = sub.toJSON();
      const { id } = await notificationsApi.subscribePush({ endpoint: sub.endpoint, keys: { p256dh: j.keys!.p256dh, auth: j.keys!.auth } });
      stored = { endpoint: sub.endpoint, id };
    }
    await notificationsApi.unsubscribePush(stored.id);
    await sub.unsubscribe();
  }
  localStorage.removeItem(STORE);
}

/**
 * Cierre de sesion: borra la suscripcion del backend y la del navegador, para que este
 * navegador deje de recibir avisos de la cuenta y otra cuenta pueda suscribirse
 * (si no, el backend responde 409 SUBSCRIPTION_IN_USE). Best-effort: nunca bloquea el logout.
 */
export async function releasePushOnLogout(): Promise<void> {
  if (!pushSupport().ok) return;
  try { await disablePush(); } catch { /* sin conexion o token vencido: el logout sigue igual */ }
}
