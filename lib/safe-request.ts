import type { NextRequest } from "next/server";

/**
 * Safely parse a JSON request body without throwing on empty, truncated,
 * or non-JSON payloads. Returns `null` when parsing fails or the body is empty.
 */
export async function parseJsonBody<T = Record<string, unknown>>(
  req: Request | NextRequest
): Promise<T | null> {
  try {
    const text = await req.text();
    if (!text || !text.trim()) return null;
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== "object") return null;
    return parsed as T;
  } catch {
    return null;
  }
}

/**
 * Extract the best-effort client IP from common reverse-proxy headers.
 */
export function extractRequestIp(req: Request | NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "unknown";
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();
let lastPruneMs = 0;

function pruneExpiredBuckets(now: number) {
  if (now - lastPruneMs < 60_000) return;
  lastPruneMs = now;
  for (const [key, bucket] of rateBuckets.entries()) {
    if (bucket.resetAt <= now) {
      rateBuckets.delete(key);
    }
  }
  // Bound memory in case of high-cardinality IP spray
  if (rateBuckets.size > 5000) {
    const entries = Array.from(rateBuckets.entries());
    entries.sort((a, b) => a[1].resetAt - b[1].resetAt);
    for (let i = 0; i < 1000 && i < entries.length; i++) {
      rateBuckets.delete(entries[i][0]);
    }
  }
}

/**
 * Lightweight in-memory fixed-window rate limiter keyed by namespace + client IP.
 */
export function checkRateLimit(
  namespace: string,
  identifier: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  pruneExpiredBuckets(now);

  const key = `${namespace}:${identifier}`;
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    const bucket: RateBucket = { count: 1, resetAt: now + windowMs };
    rateBuckets.set(key, bucket);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - 1),
      resetAt: bucket.resetAt,
    };
  }

  existing.count += 1;
  const allowed = existing.count <= maxRequests;
  return {
    allowed,
    remaining: Math.max(0, maxRequests - existing.count),
    resetAt: existing.resetAt,
  };
}
