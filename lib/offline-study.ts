"use client";

import type { CourseLesson, CourseModule } from "@/lib/database.types";
import { extractCourseMediaAndCleanContent, getLessonThumbnail } from "@/lib/course-media";
import { studentCache } from "@/lib/student-cache";
import { preloadImages } from "@/components/smart-image";

const OFFLINE_CACHE_NAME = "navo-offline-study-v1";
const OFFLINE_MANIFEST_KEY = "offline_study_pack_v1";
const OFFLINE_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

export interface OfflineStudyLanguagePack {
  language: string;
  courseTitle: string;
  modulesCount: number;
  lessonsCount: number;
  imagesCached: number;
  savedAt: number;
}

export interface OfflineStudyManifest {
  packs: Record<string, OfflineStudyLanguagePack>;
}

export interface RoadSignCard {
  id: string;
  title: string;
  moduleTitle: string;
  moduleId: string;
  lessonId: string;
  imageUrl: string;
  meaning: string;
  estimatedMinutes: number;
}

function stripTagsAndEntities(raw: string): string {
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractTextFromTiptap(node: unknown): string {
  if (!node) return "";
  if (typeof node === "string") return stripTagsAndEntities(node);
  if (Array.isArray(node)) {
    return node.map(extractTextFromTiptap).filter(Boolean).join("\n");
  }
  if (typeof node === "object") {
    const obj = node as Record<string, unknown>;
    let out = typeof obj.text === "string" ? obj.text : "";
    if (Array.isArray(obj.content)) {
      const childText = obj.content.map(extractTextFromTiptap).filter(Boolean).join(" ");
      out = out ? `${out} ${childText}` : childText;
    }
    if (obj.type === "paragraph" || obj.type === "heading" || obj.type === "listItem") {
      return out.trim() + "\n";
    }
    return out;
  }
  return "";
}

function cleanToReadableMeaning(cleanContent: unknown): string {
  if (!cleanContent) return "";
  if (typeof cleanContent === "string") {
    return stripTagsAndEntities(cleanContent);
  }
  if (typeof cleanContent === "object") {
    return extractTextFromTiptap(cleanContent).replace(/\n{3,}/g, "\n\n").trim();
  }
  return "";
}

function parseRawTopics(raw: unknown): Array<{ id?: string; title?: string; content?: unknown; estimated_minutes?: number }> {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return [];
}

/**
 * Extracts clean Road Sign flashcards directly from the student's loaded course modules/lessons.
 */
export function extractRoadSignFlashcards(
  modules: Array<CourseModule & { lessons: CourseLesson[] }>
): RoadSignCard[] {
  const cards: RoadSignCard[] = [];
  const seenIds = new Set<string>();

  for (const mod of modules || []) {
    for (const lesson of mod.lessons || []) {
      const topics = parseRawTopics(lesson.topics);
      const lessonThumb = getLessonThumbnail(lesson);

      if (topics.length > 0) {
        topics.forEach((tp, idx) => {
          const media = extractCourseMediaAndCleanContent(lesson, tp.content ?? lesson.content);
          const imageUrl = media.images[0] || lessonThumb || "";
          if (!imageUrl) return;
          const meaning =
            cleanToReadableMeaning(media.cleanContent) ||
            cleanToReadableMeaning(extractCourseMediaAndCleanContent(lesson, lesson.content).cleanContent) ||
            lesson.title;
          const id = `${lesson.id}:${tp.id || idx}`;
          if (seenIds.has(id)) return;
          seenIds.add(id);
          cards.push({
            id,
            title: (tp.title || lesson.title || "Road Sign").trim(),
            moduleTitle: mod.title,
            moduleId: mod.id,
            lessonId: lesson.id,
            imageUrl,
            meaning,
            estimatedMinutes: tp.estimated_minutes || lesson.estimated_reading_minutes || 2,
          });
        });
      } else {
        const media = extractCourseMediaAndCleanContent(lesson, lesson.content);
        const imageUrl = media.images[0] || lessonThumb || "";
        if (!imageUrl) continue;
        const meaning = cleanToReadableMeaning(media.cleanContent) || lesson.title;
        if (seenIds.has(lesson.id)) continue;
        seenIds.add(lesson.id);
        cards.push({
          id: lesson.id,
          title: lesson.title.trim(),
          moduleTitle: mod.title,
          moduleId: mod.id,
          lessonId: lesson.id,
          imageUrl,
          meaning,
          estimatedMinutes: lesson.estimated_reading_minutes || 2,
        });
      }
    }
  }

  return cards;
}

function getKnownSignsStorageKey(userId: string, lang: string): string {
  return `navo_known_signs_${userId}_${lang}`;
}

export function getKnownRoadSignIds(userId: string | null | undefined, lang: string): Set<string> {
  if (!userId || typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(getKnownSignsStorageKey(userId, lang));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function saveKnownRoadSignIds(
  userId: string | null | undefined,
  lang: string,
  ids: Set<string>
): void {
  if (!userId || typeof window === "undefined") return;
  try {
    localStorage.setItem(getKnownSignsStorageKey(userId, lang), JSON.stringify(Array.from(ids)));
  } catch {}
}

export async function getOfflineStudyManifest(): Promise<OfflineStudyManifest> {
  if (typeof window === "undefined") return { packs: {} };
  try {
    const localRaw = localStorage.getItem(OFFLINE_MANIFEST_KEY);
    if (localRaw) {
      const parsed = JSON.parse(localRaw) as OfflineStudyManifest;
      if (parsed && parsed.packs) return parsed;
    }
  } catch {}

  const cached = await studentCache
    .read<OfflineStudyManifest>(OFFLINE_MANIFEST_KEY, {
      tier: "public",
      maxAgeMs: OFFLINE_MAX_AGE_MS,
    })
    .catch(() => null);
  return cached?.data || { packs: {} };
}

function collectCourseImages(modules: Array<CourseModule & { lessons: CourseLesson[] }>): string[] {
  const urls = new Set<string>();
  for (const mod of modules || []) {
    for (const lesson of mod.lessons || []) {
      const thumb = getLessonThumbnail(lesson);
      if (thumb) urls.add(thumb);
      const media = extractCourseMediaAndCleanContent(lesson, lesson.content);
      media.images.forEach((u) => urls.add(u));
      const topics = parseRawTopics(lesson.topics);
      for (const tp of topics) {
        if (tp?.content) {
          const tm = extractCourseMediaAndCleanContent(null, tp.content);
          tm.images.forEach((u) => urls.add(u));
        }
      }
    }
  }
  return Array.from(urls).filter((u) => u && !u.startsWith("data:"));
}

/**
 * Saves an entire course (modules, lessons, road signs text + images) to IndexedDB and Cache Storage
 * for true offline studying on mobile and desktop.
 */
export async function saveCourseForOfflineStudy(
  course: {
    title: string;
    language?: string;
    modules: Array<CourseModule & { lessons: CourseLesson[] }>;
  },
  language: string,
  sequentialUnlockEnabled = true,
  onProgress?: (pct: number) => void
): Promise<OfflineStudyLanguagePack> {
  onProgress?.(10);

  // 1. Write full course payload into durable IndexedDB catalog cache
  await studentCache.write(
    `course_catalog_${language}`,
    { course, sequentialUnlockEnabled },
    { tier: "public", category: "course_catalog" }
  );

  // Also save lightweight road sign flashcards snapshot for instant offline access (even from /offline)
  const cards = extractRoadSignFlashcards(course.modules || []);
  await studentCache.write(
    `offline_flashcards_${language}`,
    cards,
    { tier: "public", category: "course_catalog" }
  );
  onProgress?.(30);

  // 2. Pre-warm and cache all same-origin & accessible sign/lesson images in Cache Storage
  const imageUrls = collectCourseImages(course.modules || []).slice(0, 120);
  preloadImages(imageUrls.slice(0, 40));

  let cachedImagesCount = 0;
  if (typeof window !== "undefined" && "caches" in window && imageUrls.length > 0) {
    try {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      const batchSize = 8;
      for (let i = 0; i < imageUrls.length; i += batchSize) {
        const batch = imageUrls.slice(i, i + batchSize);
        await Promise.allSettled(
          batch.map(async (url) => {
            try {
              const existing = await cache.match(url);
              if (existing) {
                cachedImagesCount++;
                return;
              }
              const isSameOrigin = url.startsWith("/") || url.startsWith(window.location.origin);
              const res = await fetch(url, {
                mode: isSameOrigin ? "same-origin" : "no-cors",
                cache: "force-cache",
              });
              if (res && (res.ok || res.type === "opaque")) {
                await cache.put(url, res);
                cachedImagesCount++;
              }
            } catch {}
          })
        );
        const pct = 30 + Math.round(((i + batch.length) / imageUrls.length) * 65);
        onProgress?.(Math.min(95, pct));
      }
    } catch {}
  }

  const lessonsCount = (course.modules || []).reduce(
    (sum, m) => sum + (m.lessons?.length || 0),
    0
  );

  const pack: OfflineStudyLanguagePack = {
    language,
    courseTitle: course.title,
    modulesCount: course.modules?.length || 0,
    lessonsCount,
    imagesCached: cachedImagesCount,
    savedAt: Date.now(),
  };

  const manifest = await getOfflineStudyManifest();
  manifest.packs[language] = pack;

  try {
    localStorage.setItem(OFFLINE_MANIFEST_KEY, JSON.stringify(manifest));
  } catch {}
  await studentCache.write(OFFLINE_MANIFEST_KEY, manifest, {
    tier: "public",
    category: "course_catalog",
  });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("navo-offline-updated"));
  }

  onProgress?.(100);
  return pack;
}

export async function clearOfflineStudyPack(language: string): Promise<void> {
  const manifest = await getOfflineStudyManifest();
  delete manifest.packs[language];
  try {
    localStorage.setItem(OFFLINE_MANIFEST_KEY, JSON.stringify(manifest));
  } catch {}
  await studentCache.write(OFFLINE_MANIFEST_KEY, manifest, {
    tier: "public",
    category: "course_catalog",
  });
  await studentCache.remove(`offline_flashcards_${language}`, { tier: "public" });
  if (Object.keys(manifest.packs).length === 0 && typeof window !== "undefined" && "caches" in window) {
    await caches.delete(OFFLINE_CACHE_NAME).catch(() => false);
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("navo-offline-updated"));
  }
}

export async function getAnyOfflineFlashcards(
  userId?: string | null,
  preferredLanguage?: string
): Promise<{
  language: string;
  cards: RoadSignCard[];
} | null> {
  if (!userId) return null;

  const vaultRes = await studentCache
    .read<{
      userId?: string;
      viewedRoadSignIds?: string[];
      viewedTopicKeys?: string[];
      viewedLessonIds?: string[];
    }>("offline_viewed_vault_v1", {
      tier: "private",
      userId,
      maxAgeMs: OFFLINE_MAX_AGE_MS,
    })
    .catch(() => null);
  const vault = vaultRes?.data?.userId === userId ? vaultRes.data : null;

  const langs = Array.from(
    new Set([preferredLanguage, "Kinyarwanda", "English", "French"].filter(Boolean) as string[])
  );

  for (const lang of langs) {
    const progressRes = await studentCache
      .read<{ completedKeys?: string[] }>(`course_progress_${lang}`, {
        tier: "private",
        userId,
        maxAgeMs: OFFLINE_MAX_AGE_MS,
      })
      .catch(() => null);
    const completedKeys = new Set(progressRes?.data?.completedKeys || []);

    const hasAnyViewedMarkers =
      Boolean(
        vault &&
          ((vault.viewedRoadSignIds && vault.viewedRoadSignIds.length > 0) ||
            (vault.viewedTopicKeys && vault.viewedTopicKeys.length > 0) ||
            (vault.viewedLessonIds && vault.viewedLessonIds.length > 0))
      ) || completedKeys.size > 0;

    if (!hasAnyViewedMarkers) continue;

    let allCards: RoadSignCard[] = [];
    const res = await studentCache
      .read<RoadSignCard[]>(`offline_flashcards_${lang}`, {
        tier: "public",
        maxAgeMs: OFFLINE_MAX_AGE_MS,
      })
      .catch(() => null);
    if (res?.data && res.data.length > 0) {
      allCards = res.data;
    } else {
      const cat = await studentCache
        .read<{ course?: { modules?: Array<CourseModule & { lessons: CourseLesson[] }> } }>(
          `course_catalog_${lang}`,
          { tier: "public", maxAgeMs: OFFLINE_MAX_AGE_MS }
        )
        .catch(() => null);
      if (cat?.data?.course?.modules) {
        allCards = extractRoadSignFlashcards(cat.data.course.modules);
      }
    }

    if (allCards.length === 0) continue;

    const signSet = new Set(vault?.viewedRoadSignIds || []);
    const topicSet = new Set(vault?.viewedTopicKeys || []);
    const lessonSet = new Set(vault?.viewedLessonIds || []);

    const viewedCards = allCards.filter(
      (c) =>
        signSet.has(c.id) ||
        signSet.has(c.lessonId) ||
        topicSet.has(c.id) ||
        lessonSet.has(c.lessonId) ||
        completedKeys.has(c.id) ||
        completedKeys.has(c.lessonId)
    );

    if (viewedCards.length > 0) {
      return { language: lang, cards: viewedCards };
    }
  }
  return null;
}
