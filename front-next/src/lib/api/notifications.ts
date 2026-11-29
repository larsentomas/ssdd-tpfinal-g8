import { api, pageQuery } from "./client";
import type { AppNotification, NotificationFeedQuery, NotificationRule, NotificationRulePatch, NotificationSettings, NotificationSettingsPatch, PushPublicKey, PushSubscriptionInput, PushSubscriptionRef, RuleType } from "@/types/notifications";
import type { Page } from "@/types/models";

// Solo invocar si hasCapability("notifications")
export const notificationsApi = {
  getSettings: () => api<NotificationSettings>("/notification-settings"),
  updateSettings: (b: NotificationSettingsPatch) => api<NotificationSettings>("/notification-settings", { method: "PATCH", body: b }),
  getRules: (petId: string) => api<NotificationRule[]>(`/pets/${petId}/notification-rules`),
  updateRule: (petId: string, type: RuleType, b: NotificationRulePatch) => api<NotificationRule>(`/pets/${petId}/notification-rules/${type}`, { method: "PATCH", body: b }),
  feed: (q: NotificationFeedQuery = {}) => api<Page<AppNotification>>("/notifications", { query: { ...pageQuery(q), petId: q.petId, type: q.type, unread: q.unread } }),
  markRead: (id: string) => api<{ id: string; readAt: string }>(`/notifications/${id}/read`, { method: "PATCH" }),
  pushPublicKey: () => api<PushPublicKey>("/push/public-key"),
  subscribePush: (b: PushSubscriptionInput) => api<PushSubscriptionRef>("/push/subscriptions", { method: "POST", body: b }),
  unsubscribePush: (id: string) => api(`/push/subscriptions/${id}`, { method: "DELETE" }),
};
