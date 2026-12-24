import type { ExamResultDetails } from "./types";

interface CacheEntry {
  details: ExamResultDetails;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 500;
const COMPLETE_TTL_MS = 5 * 60 * 1000;
const PENDING_TTL_MS = 30 * 1000;

const codeResultCache = new Map<string, CacheEntry>();

export function getCachedResult(code: string): ExamResultDetails | undefined {
  const entry = codeResultCache.get(code);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    codeResultCache.delete(code);
    return undefined;
  }
  return entry.details;
}

export function setCachedResult(code: string, details: ExamResultDetails): void {
  if (codeResultCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = codeResultCache.keys().next().value;
    if (oldestKey) codeResultCache.delete(oldestKey);
  }
  const isIncomplete =
    details.status === "N/A" ||
    details.status === "PENDING_APPROVAL" ||
    details.status === "FETCH_FAILED" ||
    details.grade === "N/A" ||
    details.grade === "PENDING";
  const ttl = isIncomplete ? PENDING_TTL_MS : COMPLETE_TTL_MS;
  codeResultCache.set(code, { details, expiresAt: Date.now() + ttl });
}

export function hasCachedResult(code: string): boolean {
  return getCachedResult(code) !== undefined;
}
