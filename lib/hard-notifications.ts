export type HardAlertSeverity = "info" | "warning" | "critical";
export type HardAlertTarget = "all" | "student" | "admin" | "specific";

export interface HardAlertRecord {
  id: string;
  title: string;
  message: string;
  severity: HardAlertSeverity;
  target: HardAlertTarget;
  targetUserIds?: string[];
  actionUrl?: string | null;
  actionLabel?: string | null;
  playSound: boolean;
  sendPush: boolean;
  active: boolean;
  createdAt: string;
  createdBy: string;
}

export interface HardAlertAckEntry {
  userId: string;
  userName: string;
  email: string | null;
  acknowledgedAt: string;
}

export interface HardAlertAdminItem extends HardAlertRecord {
  ackCount: number;
  recentAcks: HardAlertAckEntry[];
}

export interface BrowserPushSubscriptionJSON {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

/**
 * Only allow safe internal paths (starting with "/" but not "//") or http(s) URLs.
 */
export function sanitizeActionUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed.slice(0, 300);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString().slice(0, 300);
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Convert a base64url VAPID public key into a Uint8Array for PushManager.subscribe().
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = typeof window !== "undefined" ? window.atob(base64) : "";
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
