"use client";

import { createClient } from "@/lib/supabase/client";
import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth-utils";

const supabase = createClient();

export interface Notification {
  id: string;
  title: string;
  message: string;
  type: string;
  priority: "urgent" | "normal" | "low";
  created_at: string;
  is_read: boolean;
  sender_name?: string;
  related_entity_type?: string;
  related_entity_id?: string;
  action_url?: string;
  target_user_id?: string;
  target_role?: string;
  data?: Record<string, any>;
}

function isTransientFetchOrAuthMissing(error: any): boolean {
  if (!error) return false;
  const name = String(error?.name || "");
  const msg = String(error?.message || "").toLowerCase();
  return (
    name === "AuthSessionMissingError" ||
    name === "AuthRetryableFetchError" ||
    error?.status === 0 ||
    msg.includes("auth session missing") ||
    msg.includes("failed to fetch") ||
    msg.includes("load failed") ||
    msg.includes("network")
  );
}

async function getAuthUser() {
  try {
    const user = await getCurrentUser();
    return user;
  } catch (error: any) {
    if (isTransientFetchOrAuthMissing(error)) {
      return null;
    }
    throw error;
  }
}

export async function getNotifications(unreadOnly = false, limit = 50) {
  const user = await getAuthUser();
  if (!user) {
    return { notifications: [], unread_count: 0 };
  }

  const userIsAdmin = isAdmin(user);

  const orConditions = [
    `target_user_id.eq.${user.id}`,
    "target_role.eq.all",
    ...(userIsAdmin ? ["target_role.eq.admin"] : ["target_role.eq.student"]),
  ];

  const targetFilter = orConditions.join(",");

  let notifications: any[] | null = null;
  try {
    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .or(targetFilter)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      if (isTransientFetchOrAuthMissing(error)) {
        return { notifications: [], unread_count: 0 };
      }
      throw error;
    }
    notifications = data;
  } catch (err: any) {
    if (isTransientFetchOrAuthMissing(err)) {
      return { notifications: [], unread_count: 0 };
    }
    throw err;
  }

  let readIds = new Set<string>();

  if (notifications && notifications.length > 0) {
    try {
      const { data: readStatuses, error: readError } = await supabase
        .from("notification_reads")
        .select("notification_id")
        .eq("user_id", user.id)
        .in(
          "notification_id",
          notifications.map((n: { id: string }) => n.id)
        );

      if (readError) {
        if (!isTransientFetchOrAuthMissing(readError)) {
          console.warn("Error fetching read statuses:", readError);
        }
      }

      readIds = new Set<string>(readStatuses?.map((r: { notification_id: string }) => r.notification_id) || []);
    } catch (readErr: any) {
      if (!isTransientFetchOrAuthMissing(readErr)) {
        console.warn("Error fetching read statuses:", readErr);
      }
    }
  }

  const isModuleOrLessonNotification = (n: any) => {
    const type = (n.type || "").toLowerCase();
    const entityType = (n.related_entity_type || "").toLowerCase();
    const title = (n.title || "").toLowerCase();
    const msg = (n.message || "").toLowerCase();
    return (
      type === "new_module" ||
      type === "new_lesson" ||
      type === "module" ||
      type === "lesson" ||
      type === "course_update" ||
      entityType === "module" ||
      entityType === "lesson" ||
      entityType === "course" ||
      title.includes("new module") ||
      title.includes("new lesson") ||
      title.includes("module nshya") ||
      title.includes("isomo rishya") ||
      title.includes("nouveau module") ||
      title.includes("nouvelle leçon") ||
      msg.includes("new module") ||
      msg.includes("new lesson") ||
      msg.includes("module nshya") ||
      msg.includes("isomo rishya")
    );
  };

  const filtered = userIsAdmin
    ? notifications || []
    : (notifications || []).filter((n: any) => !isModuleOrLessonNotification(n));

  const withReadStatus =
    filtered.map((n: { id: string } & Record<string, unknown>) => ({
      ...n,
      is_read: readIds.has(n.id),
    }));

  const result = unreadOnly
    ? withReadStatus.filter((n: { is_read: boolean }) => !n.is_read)
    : withReadStatus;

  return {
    notifications: result as Notification[],
    unread_count: withReadStatus.filter((n: { is_read: boolean }) => !n.is_read).length,
  };
}

export async function markNotificationAsRead(notificationId: string) {
  const user = await getAuthUser();
  if (!user) throw new Error("Unauthorized");

  const { error } = await supabase
    .from("notification_reads")
    .upsert(
      {
        notification_id: notificationId,
        user_id: user.id,
      },
      { onConflict: "notification_id,user_id" }
    );

  if (error) throw error;
}

export async function markAllNotificationsAsRead() {
  const user = await getAuthUser();
  if (!user) throw new Error("Unauthorized");

  const { data: notifications } = await supabase
    .from("notifications")
    .select("id")
    .or(`target_user_id.eq.${user.id},target_role.eq.all`);

  if (!notifications || notifications.length === 0) {
    return { success: true, marked_count: 0 };
  }

  const readRecords = notifications.map((n: { id: string }) => ({
    notification_id: n.id,
    user_id: user.id,
  }));

  const { error } = await supabase
    .from("notification_reads")
    .upsert(readRecords, { onConflict: "notification_id,user_id" });

  if (error) throw error;

  return { success: true, marked_count: notifications.length };
}

export async function deleteNotification(notificationId: string) {
  const user = await getAuthUser();
  if (!user) throw new Error("Unauthorized");

  if (!isAdmin(user)) throw new Error("Admin access required");

  const { error } = await supabase
    .from("notifications")
    .delete()
    .eq("id", notificationId);

  if (error) throw error;
}
