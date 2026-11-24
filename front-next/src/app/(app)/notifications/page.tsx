import { Suspense } from "react";
import { RequireNotifications } from "@/components/require-notifications";
import { FeedView } from "@/features/notifications/feed-view";
export default function NotificationsPage() { return <RequireNotifications><Suspense><FeedView /></Suspense></RequireNotifications>; }
