import { RequireNotifications } from "@/components/require-notifications";
import { SettingsView } from "@/features/notifications/settings-view";
export default function NotificationSettingsPage() { return <RequireNotifications><SettingsView /></RequireNotifications>; }
