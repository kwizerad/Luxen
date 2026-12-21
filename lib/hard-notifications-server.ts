import crypto from "crypto";
import { setVapidDetails, sendNotification } from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CACHE_KEYS, invalidateCache } from "@/lib/server-cache";
import {
  sanitizeActionUrl,
  type BrowserPushSubscriptionJSON,
  type HardAlertAckEntry,
  type HardAlertAdminItem,
  type HardAlertRecord,
  type HardAlertSeverity,
  type HardAlertTarget,
} from "@/lib/hard-notifications";

const HARD_ALERTS_KEY = "navo_hard_alerts_v1";
const HARD_ALERT_ACKS_KEY = "navo_hard_alert_acks_v1";
const PUSH_SUBS_KEY = "navo_push_subscriptions_v1";

const MAX_ALERTS_STORED = 50;
const MAX_DEVICES_PER_USER = 5;

export interface StoredPushSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string | null;
  createdAt: string;
}

type AckStore = Record<string, Record<string, HardAlertAckEntry>>;
type PushSubStore = Record<string, StoredPushSubscription[]>;

function getVapidConfig() {
  const publicKey = (
    process.env.VAPID_PUBLIC_KEY ||
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    ""
  ).trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const subject = (process.env.VAPID_SUBJECT || "mailto:admin@navo.rw").trim();
  return { publicKey, privateKey, subject };
}

export function isWebPushConfigured(): boolean {
  const { publicKey, privateKey } = getVapidConfig();
  return Boolean(publicKey && privateKey);
}

export function getPublicVapidKey(): string {
  return getVapidConfig().publicKey;
}

function configureWebPush(): boolean {
  const { publicKey, privateKey, subject } = getVapidConfig();
  if (!publicKey || !privateKey) return false;
  setVapidDetails(subject, publicKey, privateKey);
  return true;
}

async function readConfigJson<T>(
  adminSupabase: SupabaseClient,
  key: string,
  fallback: T
): Promise<T> {
  try {
    const { data, error } = await adminSupabase
      .from("system_config")
      .select("value")
      .eq("key", key)
      .maybeSingle();
    if (error || !data?.value) return fallback;
    const parsed = JSON.parse(String(data.value));
    if (parsed === null || typeof parsed !== "object") return fallback;
    return parsed as T;
  } catch {
    return fallback;
  }
}

async function writeConfigJson(
  adminSupabase: SupabaseClient,
  key: string,
  value: unknown,
  description: string
): Promise<void> {
  const { error } = await adminSupabase.from("system_config").upsert(
    {
      key,
      value: JSON.stringify(value),
      description,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );
  if (error) throw error;
  invalidateCache(CACHE_KEYS.SYSTEM_CONFIG_ALL);
}

export async function readHardAlerts(adminSupabase: SupabaseClient): Promise<HardAlertRecord[]> {
  const list = await readConfigJson<HardAlertRecord[]>(adminSupabase, HARD_ALERTS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export async function readHardAlertAcks(adminSupabase: SupabaseClient): Promise<AckStore> {
  const store = await readConfigJson<AckStore>(adminSupabase, HARD_ALERT_ACKS_KEY, {});
  return store && !Array.isArray(store) ? store : {};
}

export async function readPushSubscriptions(
  adminSupabase: SupabaseClient
): Promise<PushSubStore> {
  const store = await readConfigJson<PushSubStore>(adminSupabase, PUSH_SUBS_KEY, {});
  return store && !Array.isArray(store) ? store : {};
}

export function isAlertTargetedToUser(
  alert: HardAlertRecord,
  userId: string,
  isAdminUser: boolean
): boolean {
  if (!alert.active) return false;
  if (alert.target === "all") return true;
  if (alert.target === "admin") return isAdminUser;
  if (alert.target === "student") return !isAdminUser;
  if (alert.target === "specific") {
    return Array.isArray(alert.targetUserIds) && alert.targetUserIds.includes(userId);
  }
  return false;
}

export async function getPendingHardAlertsForUser(
  adminSupabase: SupabaseClient,
  userId: string,
  isAdminUser: boolean
): Promise<HardAlertRecord[]> {
  const [alerts, acks] = await Promise.all([
    readHardAlerts(adminSupabase),
    readHardAlertAcks(adminSupabase),
  ]);
  return alerts.filter(
    (alert) =>
      isAlertTargetedToUser(alert, userId, isAdminUser) && !acks[alert.id]?.[userId]
  );
}

export async function acknowledgeHardAlert(
  adminSupabase: SupabaseClient,
  alertId: string,
  user: { id: string; userName: string; email: string | null }
): Promise<boolean> {
  const [alerts, acks] = await Promise.all([
    readHardAlerts(adminSupabase),
    readHardAlertAcks(adminSupabase),
  ]);
  const exists = alerts.some((a) => a.id === alertId);
  if (!exists) return false;

  const bucket = acks[alertId] || {};
  bucket[user.id] = {
    userId: user.id,
    userName: user.userName.slice(0, 120) || "Student",
    email: user.email,
    acknowledgedAt: new Date().toISOString(),
  };
  acks[alertId] = bucket;

  await writeConfigJson(
    adminSupabase,
    HARD_ALERT_ACKS_KEY,
    acks,
    "Read receipts for acknowledged hard in-app alerts"
  );
  return true;
}

export function validatePushSubscription(
  input: unknown
): BrowserPushSubscriptionJSON | null {
  if (!input || typeof input !== "object") return null;
  const sub = input as Record<string, any>;
  if (typeof sub.endpoint !== "string" || !sub.endpoint.trim()) return null;
  try {
    const parsed = new URL(sub.endpoint.trim());
    if (parsed.protocol !== "https:") return null;
  } catch {
    return null;
  }
  const keys = sub.keys;
  if (!keys || typeof keys !== "object") return null;
  if (typeof keys.p256dh !== "string" || !keys.p256dh.trim()) return null;
  if (typeof keys.auth !== "string" || !keys.auth.trim()) return null;

  return {
    endpoint: sub.endpoint.trim().slice(0, 1000),
    expirationTime: typeof sub.expirationTime === "number" ? sub.expirationTime : null,
    keys: {
      p256dh: keys.p256dh.trim().slice(0, 400),
      auth: keys.auth.trim().slice(0, 200),
    },
  };
}

export async function saveUserPushSubscription(
  adminSupabase: SupabaseClient,
  userId: string,
  sub: BrowserPushSubscriptionJSON,
  userAgent?: string | null
): Promise<number> {
  const store = await readPushSubscriptions(adminSupabase);
  const existing = Array.isArray(store[userId]) ? store[userId] : [];
  const filtered = existing.filter((item) => item.endpoint !== sub.endpoint);
  filtered.unshift({
    ...sub,
    userAgent: userAgent ? userAgent.slice(0, 180) : null,
    createdAt: new Date().toISOString(),
  });
  store[userId] = filtered.slice(0, MAX_DEVICES_PER_USER);

  await writeConfigJson(
    adminSupabase,
    PUSH_SUBS_KEY,
    store,
    "Browser Web Push subscriptions per user"
  );
  return store[userId].length;
}

export async function removeUserPushSubscription(
  adminSupabase: SupabaseClient,
  userId: string,
  endpoint?: string | null
): Promise<number> {
  const store = await readPushSubscriptions(adminSupabase);
  const existing = Array.isArray(store[userId]) ? store[userId] : [];
  if (!endpoint) {
    delete store[userId];
  } else {
    const next = existing.filter((item) => item.endpoint !== endpoint);
    if (next.length === 0) delete store[userId];
    else store[userId] = next;
  }
  await writeConfigJson(
    adminSupabase,
    PUSH_SUBS_KEY,
    store,
    "Browser Web Push subscriptions per user"
  );
  return store[userId]?.length || 0;
}

export async function getUserPushSubscriptionCount(
  adminSupabase: SupabaseClient,
  userId: string
): Promise<number> {
  const store = await readPushSubscriptions(adminSupabase);
  return Array.isArray(store[userId]) ? store[userId].length : 0;
}

export async function sendWebPushForAlert(
  adminSupabase: SupabaseClient,
  alert: HardAlertRecord
): Promise<{ sent: number; failed: number; removed: number; configured: boolean }> {
  if (!configureWebPush()) {
    return { sent: 0, failed: 0, removed: 0, configured: false };
  }

  const store = await readPushSubscriptions(adminSupabase);
  const allUserIds = Object.keys(store);
  if (allUserIds.length === 0) {
    return { sent: 0, failed: 0, removed: 0, configured: true };
  }

  // Resolve target user IDs
  let allowedIds: Set<string> | null = null;
  if (alert.target === "specific") {
    allowedIds = new Set(alert.targetUserIds || []);
  } else if (alert.target === "admin" || alert.target === "student") {
    const { data: profiles } = await adminSupabase
      .from("user_profiles")
      .select("id, role")
      .in("id", allUserIds);
    allowedIds = new Set();
    for (const p of profiles || []) {
      const isAdmin = String(p.role || "").toLowerCase() === "admin";
      if ((alert.target === "admin" && isAdmin) || (alert.target === "student" && !isAdmin)) {
        allowedIds.add(p.id);
      }
    }
  }

  const payload = JSON.stringify({
    id: alert.id,
    title: alert.title,
    body: alert.message,
    severity: alert.severity,
    url: sanitizeActionUrl(alert.actionUrl) || "/dashboard",
    requireInteraction: alert.severity === "critical" || alert.severity === "warning",
    tag: `navo-hard-alert-${alert.id}`,
  });

  let sent = 0;
  let failed = 0;
  let removed = 0;
  const deadEndpoints = new Set<string>();

  for (const userId of allUserIds) {
    if (allowedIds && !allowedIds.has(userId)) continue;
    const subs = store[userId] || [];
    for (const sub of subs) {
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
            expirationTime: sub.expirationTime ?? undefined,
          },
          payload,
          { urgency: alert.severity === "critical" ? "high" : "normal", TTL: 86_400 }
        );
        sent += 1;
      } catch (err: any) {
        failed += 1;
        const statusCode = Number(err?.statusCode || err?.status || 0);
        if (statusCode === 404 || statusCode === 410) {
          deadEndpoints.add(sub.endpoint);
        }
      }
    }
  }

  if (deadEndpoints.size > 0) {
    for (const userId of Object.keys(store)) {
      const before = store[userId].length;
      const next = store[userId].filter((s) => !deadEndpoints.has(s.endpoint));
      removed += before - next.length;
      if (next.length === 0) delete store[userId];
      else store[userId] = next;
    }
    await writeConfigJson(
      adminSupabase,
      PUSH_SUBS_KEY,
      store,
      "Browser Web Push subscriptions per user"
    );
  }

  return { sent, failed, removed, configured: true };
}

export async function createHardAlert(
  adminSupabase: SupabaseClient,
  input: {
    title: string;
    message: string;
    severity: HardAlertSeverity;
    target: HardAlertTarget;
    targetUserIds?: string[];
    actionUrl?: string | null;
    actionLabel?: string | null;
    playSound?: boolean;
    sendPush?: boolean;
    createdBy: string;
  }
) {
  const alerts = await readHardAlerts(adminSupabase);
  const record: HardAlertRecord = {
    id: `ha_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
    title: input.title.trim().slice(0, 140),
    message: input.message.trim().slice(0, 1000),
    severity: input.severity,
    target: input.target,
    targetUserIds:
      input.target === "specific" && Array.isArray(input.targetUserIds)
        ? Array.from(new Set(input.targetUserIds.map((id) => id.trim()).filter(Boolean))).slice(
            0,
            200
          )
        : undefined,
    actionUrl: sanitizeActionUrl(input.actionUrl),
    actionLabel: input.actionLabel?.trim().slice(0, 48) || null,
    playSound: input.playSound !== false,
    sendPush: Boolean(input.sendPush),
    active: true,
    createdAt: new Date().toISOString(),
    createdBy: input.createdBy,
  };

  const next = [record, ...alerts].slice(0, MAX_ALERTS_STORED);
  await writeConfigJson(
    adminSupabase,
    HARD_ALERTS_KEY,
    next,
    "Urgent hard in-app alerts requiring student acknowledgment"
  );

  let pushResult = {
    sent: 0,
    failed: 0,
    removed: 0,
    configured: isWebPushConfigured(),
  };
  if (record.sendPush) {
    pushResult = await sendWebPushForAlert(adminSupabase, record);
  }

  return { alert: record, pushResult };
}

export async function getAdminHardAlertsOverview(adminSupabase: SupabaseClient): Promise<{
  alerts: HardAlertAdminItem[];
  pushConfigured: boolean;
  totalSubscribedUsers: number;
  totalSubscribedDevices: number;
}> {
  const [alerts, acks, subs] = await Promise.all([
    readHardAlerts(adminSupabase),
    readHardAlertAcks(adminSupabase),
    readPushSubscriptions(adminSupabase),
  ]);

  const items: HardAlertAdminItem[] = alerts.map((alert) => {
    const entries = Object.values(acks[alert.id] || {}).sort(
      (a, b) => new Date(b.acknowledgedAt).getTime() - new Date(a.acknowledgedAt).getTime()
    );
    return {
      ...alert,
      ackCount: entries.length,
      recentAcks: entries.slice(0, 20),
    };
  });

  const subUsers = Object.keys(subs);
  const totalSubscribedDevices = subUsers.reduce((sum, uid) => sum + (subs[uid]?.length || 0), 0);

  return {
    alerts: items,
    pushConfigured: isWebPushConfigured(),
    totalSubscribedUsers: subUsers.length,
    totalSubscribedDevices,
  };
}

export async function setHardAlertActiveState(
  adminSupabase: SupabaseClient,
  alertId: string,
  active: boolean
): Promise<HardAlertRecord | null> {
  const alerts = await readHardAlerts(adminSupabase);
  const idx = alerts.findIndex((a) => a.id === alertId);
  if (idx < 0) return null;
  alerts[idx] = { ...alerts[idx], active };
  await writeConfigJson(
    adminSupabase,
    HARD_ALERTS_KEY,
    alerts,
    "Urgent hard in-app alerts requiring student acknowledgment"
  );
  return alerts[idx];
}

export async function deleteHardAlert(
  adminSupabase: SupabaseClient,
  alertId: string
): Promise<boolean> {
  const [alerts, acks] = await Promise.all([
    readHardAlerts(adminSupabase),
    readHardAlertAcks(adminSupabase),
  ]);
  const nextAlerts = alerts.filter((a) => a.id !== alertId);
  if (nextAlerts.length === alerts.length) return false;
  delete acks[alertId];

  await Promise.all([
    writeConfigJson(
      adminSupabase,
      HARD_ALERTS_KEY,
      nextAlerts,
      "Urgent hard in-app alerts requiring student acknowledgment"
    ),
    writeConfigJson(
      adminSupabase,
      HARD_ALERT_ACKS_KEY,
      acks,
      "Read receipts for acknowledged hard in-app alerts"
    ),
  ]);
  return true;
}
