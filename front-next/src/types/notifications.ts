// Variante `notifications` (alineado con back-nest/src/notifications.ts y dtos.ts)
export type RuleType = "low_battery" | "offline" | "back_online";
export const RULE_TYPES: RuleType[] = ["low_battery", "offline", "back_online"];

export interface QuietHours { enabled: boolean; start: string; end: string } // "HH:mm"
export interface NotificationSettings { timezone: string; quiet: QuietHours }
export type NotificationSettingsPatch = Partial<{ timezone: string; quiet: QuietHours }>;

export interface NotificationRule {
  type: RuleType; enabled: boolean; push: boolean; email: boolean;
  threshold: number | null;       // solo low_battery (1..95)
  delaySeconds: number | null;    // solo offline (0..600)
  cooldownSeconds: number;        // 0..86400
}
export type NotificationRulePatch = Partial<Pick<NotificationRule, "enabled" | "push" | "email" | "threshold" | "delaySeconds" | "cooldownSeconds">>;

export interface AppNotification {
  id: string; petId: string | null; petName: string; deviceId: string | null; type: RuleType;
  message: string; context: Record<string, unknown> | null; createdAt: string; readAt: string | null;
}
export interface NotificationFeedQuery { page?: number; limit?: number; petId?: string; type?: RuleType; unread?: boolean }
export interface PushPublicKey { publicKey: string }
export interface PushSubscriptionInput { endpoint: string; keys: { p256dh: string; auth: string } }
export interface PushSubscriptionRef { id: string }
