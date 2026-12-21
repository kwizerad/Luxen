import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildGlossaryMcqDistractors,
  categoryFromExamCategoryName,
  classifyQuestionCategory,
  getRotaFallbackQuestions,
  ROTA_GLOSSARY,
} from "./questions-bank";
import {
  generateRotaRoomCode,
  getPointsForDifficulty,
  isValidImageUrl,
  normalizeRotaLanguage,
  normalizeRotaRoomCode,
  ROTA_MAX_PLAYERS,
  ROTA_MIN_PLAYERS,
  ROTA_PENALTY_POINTS,
  ROTA_PLAYER_COLORS,
  ROTA_STREAK_BONUS_CAP,
  ROTA_STREAK_BONUS_STEP,
  type RotaCategory,
  type RotaCategoryRecord,
  type RotaClientRoom,
  type RotaDifficulty,
  type RotaDifficultyLevel,
  type RotaEntryMode,
  type RotaLanguage,
  type RotaOptionItem,
  type RotaOptionLetter,
  type RotaPlayer,
  type RotaPublicQuestion,
  type RotaQuestionMode,
  type RotaQuestionSearchItem,
  type RotaResponseType,
  type RotaServerQuestion,
  type RotaSettings,
  type RotaStoredRoom,
  type RotaTrickStyle,
} from "./types";

const ROTA_CATEGORIES_CONFIG_KEY = "navo_rota_categories";

const BUILTIN_ROTA_CATEGORIES: RotaCategoryRecord[] = [
  {
    slug: "road_signs",
    labels: { en: "Road Signs", rw: "Ibyapa", fr: "Panneaux" },
    isBuiltin: true,
  },
  {
    slug: "right_of_way",
    labels: { en: "Right of Way", rw: "Gutambuka mbere", fr: "Priorité de passage" },
    isBuiltin: true,
  },
  {
    slug: "speed_limits",
    labels: { en: "Speed Limits", rw: "Umuvuduko", fr: "Limites de vitesse" },
    isBuiltin: true,
  },
  {
    slug: "intersections",
    labels: { en: "Intersections", rw: "Amasangano", fr: "Intersections" },
    isBuiltin: true,
  },
];

let categoriesCache: { list: RotaCategoryRecord[]; expiresAt: number } | null = null;

const ROOM_KEY_PREFIX = "navo_rota_room_";
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const SPIN_DURATION_MS = 4200;
const ASK_WINDOW_MS = 45_000;
const JUDGE_WINDOW_MS = 30_000;
const BOT_NAMES = ["Sofia", "Kagabo", "Keza", "Mutoni", "Eric", "Grace", "Patrick", "Claudine"];
const BOT_NAMES_RW = ["Sofia", "Kagabo", "Keza", "Mutoni", "Eric", "Grace", "Patrick", "Claudine"];

function roomConfigKey(code: string): string {
  return `${ROOM_KEY_PREFIX}${code}`;
}

export function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function toClientRoomState(
  room: RotaStoredRoom,
  viewerUserId: string
): RotaClientRoom {
  let publicQuestion: RotaPublicQuestion | null = null;
  if (room.currentQuestion) {
    const q = room.currentQuestion;
    publicQuestion = {
      id: q.id,
      mode: q.mode,
      responseType: q.responseType,
      prompt: q.prompt,
      category: q.category,
      difficulty: q.difficulty,
      term: q.term || null,
      trickStyle: q.trickStyle || null,
      options: q.options || [],
      imageUrl: isValidImageUrl(q.imageUrl),
      svgSignId: q.svgSignId || null,
      askedByPlayerId: q.askedByPlayerId,
      askedByName: q.askedByName,
      startedAt: q.startedAt,
      deadlineAt: q.deadlineAt,
    };
  }

  const questionerIsBot = room.players.some(
    (p) => p.id === room.questionerPlayerId && p.isBot
  );
  const canJudge =
    viewerUserId === room.questionerPlayerId ||
    (questionerIsBot && viewerUserId === room.hostId) ||
    viewerUserId === room.hostId;

  const referenceForJudge =
    room.phase === "judging" && canJudge && room.currentQuestion
      ? {
          referenceAnswer: room.currentQuestion.referenceAnswer || null,
          explanation: room.currentQuestion.explanation || null,
        }
      : null;

  const normalizedRoomSettings: RotaSettings = {
    ...room.settings,
    unlimitedRounds: Boolean(room.settings.unlimitedRounds),
    useDifficulty: room.settings.useDifficulty !== false,
    enabledDifficulties:
      Array.isArray(room.settings.enabledDifficulties) && room.settings.enabledDifficulties.length > 0
        ? room.settings.enabledDifficulties
        : ["easy", "medium", "hard"],
  };

  return {
    code: room.code,
    entryMode: room.entryMode,
    hostId: room.hostId,
    phase: room.phase,
    settings: normalizedRoomSettings,
    players: room.players,
    roundIndex: room.roundIndex,
    totalRounds: room.totalRounds,
    questionerPlayerId: room.questionerPlayerId,
    activePlayerId: room.activePlayerId,
    askDeadlineAt: room.askDeadlineAt,
    currentSpin: room.currentSpin,
    currentQuestion: publicQuestion,
    pendingReply: room.pendingReply,
    referenceForJudge,
    lastReveal: room.lastReveal,
    history: room.history.slice(-24),
    updatedAt: room.updatedAt,
    expiresAt: room.expiresAt,
    version: room.version,
  };
}

export async function loadRotaRoom(
  adminClient: SupabaseClient,
  rawCode: string
): Promise<RotaStoredRoom | null> {
  const code = normalizeRotaRoomCode(rawCode);
  if (!code) return null;

  const { data, error } = await adminClient
    .from("system_config")
    .select("value")
    .eq("key", roomConfigKey(code))
    .maybeSingle();

  if (error || !data?.value) return null;
  try {
    const parsed = JSON.parse(String(data.value)) as RotaStoredRoom;
    if (!parsed || typeof parsed !== "object" || !parsed.code) return null;
    if (parsed.expiresAt && parsed.expiresAt < Date.now()) {
      void adminClient.from("system_config").delete().eq("key", roomConfigKey(code));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function saveRotaRoom(
  adminClient: SupabaseClient,
  room: RotaStoredRoom
): Promise<RotaStoredRoom> {
  room.updatedAt = Date.now();
  room.expiresAt = Date.now() + ROOM_TTL_MS;
  room.version = (room.version || 0) + 1;

  const { error } = await adminClient.from("system_config").upsert(
    {
      key: roomConfigKey(room.code),
      value: JSON.stringify(room),
      description: `Rota multiplayer room ${room.code}`,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );
  if (error) {
    throw new Error(error.message || "Failed to save room state");
  }
  return room;
}

export async function deleteRotaRoom(
  adminClient: SupabaseClient,
  code: string
): Promise<void> {
  await adminClient.from("system_config").delete().eq("key", roomConfigKey(code));
}

export async function pruneExpiredRotaRooms(
  adminClient: SupabaseClient
): Promise<void> {
  try {
    const { data } = await adminClient
      .from("system_config")
      .select("key, value")
      .like("key", `${ROOM_KEY_PREFIX}%`)
      .limit(50);

    const now = Date.now();
    const expiredKeys: string[] = [];
    for (const row of data || []) {
      try {
        const parsed = JSON.parse(String(row.value));
        if (!parsed?.expiresAt || parsed.expiresAt < now) {
          expiredKeys.push(row.key);
        }
      } catch {
        expiredKeys.push(row.key);
      }
    }
    if (expiredKeys.length > 0) {
      await adminClient.from("system_config").delete().in("key", expiredKeys);
    }
  } catch {
    // Non-fatal background pruning
  }
}

export async function getUserProfileSnippet(
  adminClient: SupabaseClient,
  user: { id: string; email?: string | null; user_metadata?: Record<string, any> }
): Promise<{ id: string; name: string; username: string | null; avatarUrl: string | null }> {
  try {
    const { data } = await adminClient
      .from("user_profiles")
      .select("full_name, username, avatar_url")
      .eq("id", user.id)
      .maybeSingle();

    const fallbackName =
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email?.split("@")[0] ||
      "Driver";
    return {
      id: user.id,
      name: sanitizeText(data?.full_name || data?.username || fallbackName, 32) || "Driver",
      username: data?.username ? sanitizeText(data.username, 28) : null,
      avatarUrl: isValidImageUrl(data?.avatar_url || user.user_metadata?.avatar_url),
    };
  } catch {
    const fallbackName = user.user_metadata?.full_name || user.email?.split("@")[0] || "Driver";
    return {
      id: user.id,
      name: sanitizeText(fallbackName, 32) || "Driver",
      username: null,
      avatarUrl: isValidImageUrl(user.user_metadata?.avatar_url),
    };
  }
}

export async function ensureRotaCategories(
  adminClient: SupabaseClient,
  forceRefresh = false
): Promise<RotaCategoryRecord[]> {
  if (!forceRefresh && categoriesCache && categoriesCache.expiresAt > Date.now()) {
    return categoriesCache.list;
  }

  let savedList: RotaCategoryRecord[] = [];
  try {
    const { data: cfgRow } = await adminClient
      .from("system_config")
      .select("value")
      .eq("key", ROTA_CATEGORIES_CONFIG_KEY)
      .maybeSingle();
    if (cfgRow?.value) {
      const parsed = JSON.parse(String(cfgRow.value));
      if (Array.isArray(parsed)) {
        savedList = parsed.filter(
          (c) => c && typeof c.slug === "string" && c.labels && typeof c.labels.en === "string"
        );
      }
    }
  } catch {
    // non-fatal
  }

  const builtinBySlug = new Map<string, RotaCategoryRecord>();
  for (const b of BUILTIN_ROTA_CATEGORIES) {
    builtinBySlug.set(b.slug, { ...b, labels: { ...b.labels } });
  }

  const mergedMap = new Map<string, RotaCategoryRecord>();
  for (const c of savedList) {
    const builtin = builtinBySlug.get(c.slug);
    if (builtin) {
      mergedMap.set(c.slug, {
        slug: c.slug,
        labels: {
          en: sanitizeText(c.labels?.en || builtin.labels.en, 48) || builtin.labels.en,
          rw: sanitizeText(c.labels?.rw || builtin.labels.rw, 48) || builtin.labels.rw,
          fr: sanitizeText(c.labels?.fr || builtin.labels.fr, 48) || builtin.labels.fr,
        },
        examCategoryId: c.examCategoryId || null,
        isBuiltin: true,
      });
    } else {
      mergedMap.set(c.slug, {
        slug: c.slug,
        labels: {
          en: sanitizeText(c.labels.en, 48) || c.slug,
          rw: sanitizeText(c.labels.rw || c.labels.en, 48) || c.slug,
          fr: sanitizeText(c.labels.fr || c.labels.en, 48) || c.slug,
        },
        examCategoryId: c.examCategoryId || null,
        isBuiltin: false,
      });
    }
  }
  for (const b of BUILTIN_ROTA_CATEGORIES) {
    if (!mergedMap.has(b.slug)) {
      mergedMap.set(b.slug, { ...b, labels: { ...b.labels } });
    }
  }

  try {
    const { data: existingExamCats } = await adminClient
      .from("exam_categories")
      .select("id, name");

    const byName = new Map<string, { id: string; name: string }>();
    for (const row of existingExamCats || []) {
      if (row.name) byName.set(String(row.name).trim().toLowerCase(), row);
    }

    for (const cat of mergedMap.values()) {
      const match =
        byName.get(cat.labels.en.toLowerCase()) ||
        byName.get(cat.labels.rw.toLowerCase()) ||
        byName.get(cat.labels.fr.toLowerCase());
      if (match) {
        cat.examCategoryId = match.id;
      } else {
        try {
          const { data: inserted } = await adminClient
            .from("exam_categories")
            .insert({
              name: cat.labels.en,
              is_published: false,
            })
            .select("id")
            .maybeSingle();
          if (inserted?.id) {
            cat.examCategoryId = inserted.id;
          }
        } catch {
          // Ignore if exam_categories has custom constraints or concurrent insert
        }
      }
    }

    const listToSave = Array.from(mergedMap.values());
    await adminClient.from("system_config").upsert(
      {
        key: ROTA_CATEGORIES_CONFIG_KEY,
        value: JSON.stringify(listToSave),
        description: "Rota traffic-rules categories registry",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );
    categoriesCache = { list: listToSave, expiresAt: Date.now() + 5 * 60_000 };
    return listToSave;
  } catch {
    const fallback = Array.from(mergedMap.values());
    categoriesCache = { list: fallback, expiresAt: Date.now() + 60_000 };
    return fallback;
  }
}

export async function createOrEnsureRotaCategory(
  adminClient: SupabaseClient,
  rawName: string,
  customLabels?: { en?: string; rw?: string; fr?: string }
): Promise<{ category: RotaCategoryRecord; created: boolean }> {
  const cleanName = sanitizeText(customLabels?.en || rawName, 48);
  const rwName = sanitizeText(customLabels?.rw || cleanName, 48) || cleanName;
  const frName = sanitizeText(customLabels?.fr || cleanName, 48) || cleanName;
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);

  const list = await ensureRotaCategories(adminClient, true);
  const existing = list.find(
    (c) =>
      c.slug === slug ||
      c.labels.en.toLowerCase() === cleanName.toLowerCase() ||
      c.labels.rw.toLowerCase() === cleanName.toLowerCase() ||
      c.labels.fr.toLowerCase() === cleanName.toLowerCase()
  );
  if (existing) {
    return { category: existing, created: false };
  }

  let examCategoryId: string | null = null;
  try {
    const { data: found } = await adminClient
      .from("exam_categories")
      .select("id")
      .ilike("name", cleanName)
      .maybeSingle();
    if (found?.id) {
      examCategoryId = found.id;
    } else {
      const { data: inserted } = await adminClient
        .from("exam_categories")
        .insert({
          name: cleanName,
          is_published: false,
        })
        .select("id")
        .maybeSingle();
      examCategoryId = inserted?.id || null;
    }
  } catch {
    // Non-fatal
  }

  const record: RotaCategoryRecord = {
    slug: slug || `cat_${Date.now().toString(36)}`,
    labels: { en: cleanName, rw: rwName, fr: frName },
    examCategoryId,
    isBuiltin: false,
  };
  const updated = [...list, record];
  await adminClient.from("system_config").upsert(
    {
      key: ROTA_CATEGORIES_CONFIG_KEY,
      value: JSON.stringify(updated),
      description: "Rota traffic-rules categories registry",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );
  categoriesCache = { list: updated, expiresAt: Date.now() + 5 * 60_000 };
  return { category: record, created: true };
}

export async function reorderRotaCategories(
  adminClient: SupabaseClient,
  orderedSlugs: string[]
): Promise<RotaCategoryRecord[]> {
  const list = await ensureRotaCategories(adminClient, true);
  const bySlug = new Map(list.map((c) => [c.slug, c]));
  const reordered: RotaCategoryRecord[] = [];
  const seen = new Set<string>();

  for (const slug of orderedSlugs) {
    const clean = sanitizeText(slug, 48);
    const found = bySlug.get(clean);
    if (found && !seen.has(clean)) {
      reordered.push(found);
      seen.add(clean);
    }
  }
  for (const item of list) {
    if (!seen.has(item.slug)) {
      reordered.push(item);
      seen.add(item.slug);
    }
  }

  await adminClient.from("system_config").upsert(
    {
      key: ROTA_CATEGORIES_CONFIG_KEY,
      value: JSON.stringify(reordered),
      description: "Rota traffic-rules categories registry",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );
  categoriesCache = { list: reordered, expiresAt: Date.now() + 5 * 60_000 };
  return reordered;
}

export async function updateRotaCategory(
  adminClient: SupabaseClient,
  slug: string,
  labels: { en?: string; rw?: string; fr?: string }
): Promise<RotaCategoryRecord[]> {
  const cleanSlug = sanitizeText(slug, 48);
  const list = await ensureRotaCategories(adminClient, true);
  const updated = list.map((c) => {
    if (c.slug !== cleanSlug) return c;
    return {
      ...c,
      labels: {
        en: sanitizeText(labels.en || c.labels.en, 48) || c.labels.en,
        rw: sanitizeText(labels.rw || c.labels.rw, 48) || c.labels.rw,
        fr: sanitizeText(labels.fr || c.labels.fr, 48) || c.labels.fr,
      },
    };
  });

  await adminClient.from("system_config").upsert(
    {
      key: ROTA_CATEGORIES_CONFIG_KEY,
      value: JSON.stringify(updated),
      description: "Rota traffic-rules categories registry",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );
  categoriesCache = { list: updated, expiresAt: Date.now() + 5 * 60_000 };
  return updated;
}

export async function deleteRotaCategory(
  adminClient: SupabaseClient,
  slug: string
): Promise<{ categories: RotaCategoryRecord[]; deleted: boolean }> {
  const cleanSlug = sanitizeText(slug, 48);
  const list = await ensureRotaCategories(adminClient, true);
  const target = list.find((c) => c.slug === cleanSlug);
  if (!target || target.isBuiltin) {
    return { categories: list, deleted: false };
  }
  const updated = list.filter((c) => c.slug !== cleanSlug);
  await adminClient.from("system_config").upsert(
    {
      key: ROTA_CATEGORIES_CONFIG_KEY,
      value: JSON.stringify(updated),
      description: "Rota traffic-rules categories registry",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );
  categoriesCache = { list: updated, expiresAt: Date.now() + 5 * 60_000 };
  return { categories: updated, deleted: true };
}

export function normalizeRotaRounds(raw: unknown, fallback = 8): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(1, Math.min(100, Math.round(num)));
}

export function normalizeRotaTimerSeconds(raw: unknown, fallback = 30): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(5, Math.min(300, Math.round(num)));
}

export function normalizeEnabledDifficulties(raw: unknown): RotaDifficultyLevel[] {
  const valid: RotaDifficultyLevel[] = ["easy", "medium", "hard"];
  if (!Array.isArray(raw)) return [...valid];
  const filtered = Array.from(
    new Set(raw.filter((d): d is RotaDifficultyLevel => valid.includes(d as RotaDifficultyLevel)))
  );
  return filtered;
}

function normalizeSettings(input?: Partial<RotaSettings>): RotaSettings {
  const language = normalizeRotaLanguage(input?.language);
  const rawCat = sanitizeText(input?.category || "all", 48).toLowerCase();
  const category: RotaCategory = rawCat || "all";

  const enabledDifficulties = normalizeEnabledDifficulties(input?.enabledDifficulties);
  const useDifficulty =
    input?.useDifficulty === false
      ? false
      : Array.isArray(input?.enabledDifficulties) && enabledDifficulties.length === 0
      ? false
      : true;

  const validDifficulties: RotaDifficulty[] = ["all", "easy", "medium", "hard"];
  let difficulty: RotaDifficulty = validDifficulties.includes(input?.difficulty as RotaDifficulty)
    ? (input!.difficulty as RotaDifficulty)
    : "all";
  if (!useDifficulty) {
    difficulty = "all";
  } else if (difficulty !== "all" && !enabledDifficulties.includes(difficulty)) {
    difficulty = "all";
  }

  const rounds = normalizeRotaRounds(input?.rounds, 8);
  const unlimitedRounds = Boolean(input?.unlimitedRounds);

  const timerSeconds = normalizeRotaTimerSeconds(input?.timerSeconds, 30);

  return {
    language,
    category,
    difficulty,
    useDifficulty,
    enabledDifficulties: enabledDifficulties.length > 0 ? enabledDifficulties : ["easy", "medium", "hard"],
    rounds,
    unlimitedRounds,
    timerSeconds,
    streakBonus: input?.streakBonus !== false,
    autoPickQuestions: Boolean(input?.autoPickQuestions),
  };
}

function pickPlayerColor(players: RotaPlayer[]): string {
  const used = new Set(players.map((p) => p.color));
  for (const c of ROTA_PLAYER_COLORS) {
    if (!used.has(c)) return c;
  }
  return ROTA_PLAYER_COLORS[players.length % ROTA_PLAYER_COLORS.length];
}

export async function createRotaRoom(
  adminClient: SupabaseClient,
  hostUser: { id: string; email?: string | null; user_metadata?: Record<string, any> },
  options: {
    entryMode?: RotaEntryMode;
    settings?: Partial<RotaSettings>;
    addBot?: boolean;
    inviteUserIds?: string[];
  }
): Promise<RotaStoredRoom> {
  void pruneExpiredRotaRooms(adminClient);

  const profile = await getUserProfileSnippet(adminClient, hostUser);
  const settings = normalizeSettings(options.settings);
  const entryMode: RotaEntryMode = options.entryMode === "friends" ? "friends" : "playroom";

  let code = generateRotaRoomCode();
  for (let i = 0; i < 6; i++) {
    const existing = await loadRotaRoom(adminClient, code);
    if (!existing) break;
    code = generateRotaRoomCode();
  }

  const players: RotaPlayer[] = [
    {
      id: profile.id,
      name: profile.name,
      username: profile.username,
      avatarUrl: profile.avatarUrl,
      color: ROTA_PLAYER_COLORS[0],
      isBot: false,
      isHost: true,
      score: 0,
      streak: 0,
      bestStreak: 0,
      correctCount: 0,
      answeredCount: 0,
      lastDelta: null,
      lastOutcome: null,
    },
  ];

  if (options.addBot) {
    const botPool = settings.language === "rw" ? BOT_NAMES_RW : BOT_NAMES;
    players.push({
      id: `bot-${Date.now().toString(36)}-1`,
      name: `${botPool[0]} (Bot)`,
      avatarUrl: null,
      color: pickPlayerColor(players),
      isBot: true,
      isHost: false,
      score: 0,
      streak: 0,
      bestStreak: 0,
      correctCount: 0,
      answeredCount: 0,
      lastDelta: null,
      lastOutcome: null,
    });
  }

  const room: RotaStoredRoom = {
    code,
    entryMode,
    hostId: profile.id,
    phase: "lobby",
    settings,
    players,
    roundIndex: 0,
    totalRounds: settings.rounds,
    questionerPlayerId: null,
    activePlayerId: null,
    askDeadlineAt: null,
    currentSpin: null,
    currentQuestion: null,
    pendingReply: null,
    lastReveal: null,
    history: [],
    usedQuestionIds: [],
    invitedUserIds: [],
    lastWinnerId: null,
    wheelAngle: 0,
    updatedAt: Date.now(),
    expiresAt: Date.now() + ROOM_TTL_MS,
    version: 0,
  };

  if (Array.isArray(options.inviteUserIds) && options.inviteUserIds.length > 0) {
    await sendRotaFriendInvites(adminClient, room, hostUser.id, profile.name, options.inviteUserIds);
  }

  return saveRotaRoom(adminClient, room);
}

export async function sendRotaFriendInvites(
  adminClient: SupabaseClient,
  room: RotaStoredRoom,
  senderId: string,
  senderName: string,
  rawInviteIds: string[]
): Promise<string[]> {
  const uniqueIds = Array.from(
    new Set(
      rawInviteIds
        .filter((id): id is string => typeof id === "string" && id.trim() !== "" && id !== senderId)
        .slice(0, 7)
    )
  );
  if (uniqueIds.length === 0) return [];

  const { data: acceptedRequests } = await adminClient
    .from("classmate_requests")
    .select("sender_id, receiver_id")
    .eq("status", "accepted")
    .or(`sender_id.eq.${senderId},receiver_id.eq.${senderId}`);

  const friendIds = new Set<string>();
  for (const req of acceptedRequests || []) {
    if (req.sender_id === senderId) friendIds.add(req.receiver_id);
    if (req.receiver_id === senderId) friendIds.add(req.sender_id);
  }

  const invited: string[] = [];
  for (const targetId of uniqueIds) {
    if (!friendIds.has(targetId)) continue;
    invited.push(targetId);
    if (!room.invitedUserIds.includes(targetId)) {
      room.invitedUserIds.push(targetId);
    }
    try {
      await adminClient.from("notifications").insert({
        target_user_id: targetId,
        type: "rota_invite",
        title: "Rota Game Invite",
        message: `${senderName} invited you to play Rota (Room ${room.code}).`,
        data: {
          sender_id: senderId,
          sender_name: senderName,
          room_code: room.code,
          language: room.settings.language,
        },
        sender_id: senderId,
        sender_name: senderName,
        action_url: `/dashboard#rota?code=${encodeURIComponent(room.code)}`,
      });
    } catch {
      // Non-fatal notification insert
    }
  }
  return invited;
}

export async function searchRotaQuestionBank(
  adminClient: SupabaseClient,
  params: {
    language: RotaLanguage;
    category?: RotaCategory;
    difficulty?: RotaDifficulty;
    enabledDifficulties?: RotaDifficultyLevel[];
    useDifficulty?: boolean;
    search?: string;
    limit?: number;
  }
): Promise<RotaQuestionSearchItem[]> {
  await ensureRotaCategories(adminClient);

  const category = params.category || "all";
  const useDifficulty = params.useDifficulty !== false;
  const difficulty = useDifficulty ? params.difficulty || "all" : "all";
  const allowedDiffs =
    useDifficulty && Array.isArray(params.enabledDifficulties) && params.enabledDifficulties.length > 0
      ? new Set(params.enabledDifficulties)
      : null;
  const q = (params.search || "").trim().toLowerCase();
  const limit = Math.max(4, Math.min(40, params.limit || 24));

  const fallbackAll = getRotaFallbackQuestions(params.language, category, difficulty, q).filter(
    (item) => (!allowedDiffs || allowedDiffs.has(item.difficulty))
  );
  const liveItems: RotaQuestionSearchItem[] = [];

  try {
    let query = adminClient
      .from("exam_questions")
      .select(
        "id, question, question_image, option_a, option_b, option_c, option_d, correct_answer, explanation, exam_categories(name)"
      )
      .limit(55);

    if (q) {
      const safe = q.replace(/[%_,]/g, "");
      if (safe.length >= 2) {
        query = query.ilike("question", `%${safe}%`);
      }
    }

    const { data, error } = await query;
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const prompt = sanitizeText(row.question, 320);
        if (!prompt) continue;
        const optA = sanitizeText(row.option_a, 180);
        const optB = sanitizeText(row.option_b, 180);
        const optC = sanitizeText(row.option_c, 180);
        const optD = sanitizeText(row.option_d, 180);
        if (!optA || !optB) continue;

        const imgUrl = isValidImageUrl(row.question_image);
        const catObj = Array.isArray(row.exam_categories)
          ? row.exam_categories[0]
          : row.exam_categories;
        const mappedFromDb = categoryFromExamCategoryName(catObj?.name);
        const inferredCat = mappedFromDb || classifyQuestionCategory(prompt, Boolean(imgUrl));
        if (category !== "all" && inferredCat !== category) continue;

        const correctRaw = String(row.correct_answer || "A").trim().toUpperCase();
        const correctAnswer: RotaOptionLetter =
          correctRaw === "B" || correctRaw === "C" || correctRaw === "D" ? correctRaw : "A";

        const options: RotaOptionItem[] = [
          { letter: "A", text: optA },
          { letter: "B", text: optB },
          { letter: "C", text: optC || "Option C" },
          { letter: "D", text: optD || "Option D" },
        ];

        const inferredDiff: Exclude<RotaDifficulty, "all"> =
          prompt.length > 130 ? "hard" : prompt.length > 75 ? "medium" : "easy";
        if (difficulty !== "all" && inferredDiff !== difficulty) continue;
        if (allowedDiffs && !allowedDiffs.has(inferredDiff)) continue;

        liveItems.push({
          id: `navo-${String(row.id)}`,
          prompt,
          category: inferredCat,
          difficulty: inferredDiff,
          options,
          correctAnswer,
          explanation:
            sanitizeText(row.explanation, 280) ||
            (params.language === "rw"
              ? `Igisubizo cy'ukuri ni ${correctAnswer}.`
              : params.language === "fr"
              ? `La bonne réponse est ${correctAnswer}.`
              : `The correct answer is ${correctAnswer}.`),
          imageUrl: imgUrl,
          svgSignId: null,
          source: "navo",
        });
      }
    }
  } catch {
    // Gracefully rely on fallback bank if live query is unavailable
  }

  const seen = new Set<string>();
  const combined: RotaQuestionSearchItem[] = [];
  for (const item of [...liveItems, ...fallbackAll]) {
    const sig = item.prompt.toLowerCase().slice(0, 64);
    if (seen.has(sig)) continue;
    seen.add(sig);
    combined.push(item);
    if (combined.length >= limit) break;
  }

  // If filtering by a brand-new custom category returned 0 items, fall back to all topics so rounds never stall
  if (combined.length === 0 && category !== "all" && !q) {
    return getRotaFallbackQuestions(params.language, "all", difficulty).slice(0, limit);
  }

  return combined;
}

export async function getRotaQuestionById(
  adminClient: SupabaseClient,
  questionId: string,
  language: RotaLanguage
): Promise<RotaQuestionSearchItem | null> {
  const cleanId = sanitizeText(questionId, 120);
  if (!cleanId) return null;

  const fallback = getRotaFallbackQuestions(language, "all", "all").find((q) => q.id === cleanId);
  if (fallback) return fallback;

  if (cleanId.startsWith("navo-")) {
    const rawId = cleanId.slice(5);
    try {
      const { data: row } = await adminClient
        .from("exam_questions")
        .select(
          "id, question, question_image, option_a, option_b, option_c, option_d, correct_answer, explanation, exam_categories(name)"
        )
        .eq("id", rawId)
        .maybeSingle();

      if (row) {
        const prompt = sanitizeText(row.question, 320);
        const optA = sanitizeText(row.option_a, 180);
        const optB = sanitizeText(row.option_b, 180);
        if (prompt && optA && optB) {
          const imgUrl = isValidImageUrl(row.question_image);
          const catObj = Array.isArray(row.exam_categories)
            ? row.exam_categories[0]
            : row.exam_categories;
          const inferredCat =
            categoryFromExamCategoryName(catObj?.name) ||
            classifyQuestionCategory(prompt, Boolean(imgUrl));
          const correctRaw = String(row.correct_answer || "A").trim().toUpperCase();
          const correctAnswer: RotaOptionLetter =
            correctRaw === "B" || correctRaw === "C" || correctRaw === "D" ? correctRaw : "A";
          const inferredDiff: Exclude<RotaDifficulty, "all"> =
            prompt.length > 130 ? "hard" : prompt.length > 75 ? "medium" : "easy";

          return {
            id: cleanId,
            prompt,
            category: inferredCat,
            difficulty: inferredDiff,
            options: [
              { letter: "A", text: optA },
              { letter: "B", text: optB },
              { letter: "C", text: sanitizeText(row.option_c, 180) || "Option C" },
              { letter: "D", text: sanitizeText(row.option_d, 180) || "Option D" },
            ],
            correctAnswer,
            explanation:
              sanitizeText(row.explanation, 280) ||
              (language === "rw"
                ? `Igisubizo cy'ukuri ni ${correctAnswer}.`
                : language === "fr"
                ? `La bonne réponse est ${correctAnswer}.`
                : `The correct answer is ${correctAnswer}.`),
            imageUrl: imgUrl,
            svgSignId: null,
            source: "navo",
          };
        }
      }
    } catch {
      // Fallback below
    }
  }

  return null;
}

export async function pickRandomBankQuestion(
  adminClient: SupabaseClient,
  room: RotaStoredRoom
): Promise<RotaQuestionSearchItem> {
  const pool = await searchRotaQuestionBank(adminClient, {
    language: room.settings.language,
    category: room.settings.category,
    difficulty: room.settings.difficulty,
    enabledDifficulties: room.settings.enabledDifficulties,
    useDifficulty: room.settings.useDifficulty,
    limit: 30,
  });

  const unused = pool.filter((q) => !room.usedQuestionIds.includes(q.id));
  const candidates = unused.length > 0 ? unused : pool;
  if (candidates.length === 0) {
    const anyFallback = getRotaFallbackQuestions(room.settings.language, "all", "all");
    return anyFallback[Math.floor(Math.random() * anyFallback.length)];
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export async function buildBotQuestionForRoom(
  adminClient: SupabaseClient,
  room: RotaStoredRoom,
  botPlayer: RotaPlayer
): Promise<RotaServerQuestion> {
  // Bots mix bank MCQs (~75%) and glossary Ubusobanuro MCQs (~25%) so solo play stays rich and auto-scored
  const useGlossary = Math.random() < 0.25;
  if (useGlossary) {
    const matchingTerms = ROTA_GLOSSARY.filter((g) => {
      if (room.settings.category !== "all" && g.category !== room.settings.category) return false;
      if (
        room.settings.useDifficulty &&
        room.settings.difficulty !== "all" &&
        g.difficulty !== room.settings.difficulty
      ) {
        return false;
      }
      return true;
    });
    const pool = matchingTerms.length > 0 ? matchingTerms : ROTA_GLOSSARY;
    const pickedTerm = pool[Math.floor(Math.random() * pool.length)];
    const style: RotaTrickStyle = Math.random() < 0.5 ? "direct" : "scenario";
    const built = buildServerQuestionFromAskPayload(room, botPlayer, {
      mode: "explain_term",
      termId: pickedTerm.id,
      trickStyle: style,
      responseType: "mcq",
    });
    if (built.question) return built.question;
  }

  const picked = await pickRandomBankQuestion(adminClient, room);
  room.usedQuestionIds.push(picked.id);
  return buildServerQuestionFromBankItem(
    picked,
    { id: botPlayer.id, name: botPlayer.name },
    room.settings.timerSeconds
  );
}

export function applyScoreOutcome(
  room: RotaStoredRoom,
  player: RotaPlayer,
  outcome: "correct" | "wrong" | "timeout" | "skipped",
  difficulty: Exclude<RotaDifficulty, "all">
): { delta: number; wasFloored: boolean } {
  player.answeredCount += 1;

  if (outcome === "correct") {
    const base = room.settings.useDifficulty ? getPointsForDifficulty(difficulty) : 100;
    const nextStreak = player.streak + 1;
    const bonus = room.settings.streakBonus
      ? Math.min(ROTA_STREAK_BONUS_CAP, (nextStreak - 1) * ROTA_STREAK_BONUS_STEP)
      : 0;
    const delta = base + bonus;
    player.score += delta;
    player.streak = nextStreak;
    player.bestStreak = Math.max(player.bestStreak, nextStreak);
    player.correctCount += 1;
    player.lastDelta = delta;
    player.lastWasFloored = false;
    player.lastOutcome = "correct";
    return { delta, wasFloored: false };
  }

  const before = player.score;
  const after = Math.max(0, before - ROTA_PENALTY_POINTS);
  const delta = after - before; // negative or 0
  const wasFloored = before < ROTA_PENALTY_POINTS;
  player.score = after;
  player.streak = 0;
  player.lastDelta = delta;
  player.lastWasFloored = wasFloored;
  player.lastOutcome = outcome;
  return { delta, wasFloored };
}

export function buildServerQuestionFromBankItem(
  item: RotaQuestionSearchItem,
  askedBy: { id: string; name: string },
  timerSeconds: number
): RotaServerQuestion {
  const now = Date.now();
  return {
    id: item.id,
    mode: "bank",
    responseType: "mcq",
    prompt: item.prompt,
    category: item.category,
    difficulty: item.difficulty,
    options: item.options,
    imageUrl: item.imageUrl || null,
    svgSignId: item.svgSignId || null,
    askedByPlayerId: askedBy.id,
    askedByName: askedBy.name,
    startedAt: now,
    deadlineAt: now + timerSeconds * 1000,
    correctAnswer: item.correctAnswer,
    referenceAnswer: item.options.find((o) => o.letter === item.correctAnswer)?.text || "",
    explanation: item.explanation,
  };
}

export function buildServerQuestionFromAskPayload(
  room: RotaStoredRoom,
  askedBy: RotaPlayer,
  payload: Record<string, any>
): { question?: RotaServerQuestion; error?: string } {
  const mode: RotaQuestionMode =
    payload.mode === "explain_term" || payload.mode === "custom" ? payload.mode : "bank";
  const lang = room.settings.language;
  const now = Date.now();
  const timerMs = room.settings.timerSeconds * 1000;

  if (mode === "explain_term") {
    const termId = sanitizeText(payload.termId, 80);
    const entry = ROTA_GLOSSARY.find((g) => g.id === termId);
    if (!entry) return { error: "Selected road-code term was not found." };

    const trickStyle: RotaTrickStyle =
      payload.trickStyle === "scenario" ||
      payload.trickStyle === "mistake" ||
      payload.trickStyle === "custom"
        ? payload.trickStyle
        : "direct";

    const responseType: RotaResponseType =
      payload.responseType === "mcq" ? "mcq" : "open_ended";

    const prompt =
      trickStyle === "custom" && sanitizeText(payload.customPrompt, 240)
        ? sanitizeText(payload.customPrompt, 240)
        : entry.trickPrompts[lang][trickStyle === "custom" ? "direct" : trickStyle];

    const referenceDefinition = entry.definition[lang];
    let options: RotaOptionItem[] = [];
    let correctAnswer: RotaOptionLetter | null = null;

    if (responseType === "mcq") {
      const distractors = buildGlossaryMcqDistractors(entry.id, lang);
      const rawChoices = [referenceDefinition, ...distractors];
      const letters: RotaOptionLetter[] = ["A", "B", "C", "D"];
      const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
      options = order.map((origIdx, i) => ({
        letter: letters[i],
        text: rawChoices[origIdx],
      }));
      correctAnswer = letters[order.indexOf(0)];
    }

    return {
      question: {
        id: `term-${entry.id}-${now}`,
        mode: "explain_term",
        responseType,
        prompt,
        category: entry.category,
        difficulty: entry.difficulty,
        term: entry.term[lang],
        trickStyle,
        options,
        imageUrl: null,
        svgSignId: entry.svgSignId || null,
        askedByPlayerId: askedBy.id,
        askedByName: askedBy.name,
        startedAt: now,
        deadlineAt: now + timerMs,
        correctAnswer,
        referenceAnswer: referenceDefinition,
        explanation: referenceDefinition,
      },
    };
  }

  if (mode === "custom") {
    const prompt = sanitizeText(payload.prompt, 260);
    if (prompt.length < 5) {
      return { error: "Please write a question of at least 5 characters." };
    }
    const responseType: RotaResponseType =
      payload.responseType === "mcq" ? "mcq" : "open_ended";

    let options: RotaOptionItem[] = [];
    let correctAnswer: RotaOptionLetter | null = null;
    let referenceAnswer = sanitizeText(payload.explanation || payload.referenceAnswer, 260);

    if (responseType === "mcq") {
      const rawOpts = Array.isArray(payload.options) ? payload.options : [];
      const letters: RotaOptionLetter[] = ["A", "B", "C", "D"];
      options = letters.map((letter, idx) => ({
        letter,
        text: sanitizeText(rawOpts[idx], 160),
      }));
      if (options.some((o) => o.text.length === 0)) {
        return { error: "Please fill in all four answer choices (A–D)." };
      }
      const ca = String(payload.correctAnswer || "A").toUpperCase();
      correctAnswer = ca === "B" || ca === "C" || ca === "D" ? ca : "A";
      if (!referenceAnswer) {
        referenceAnswer = options.find((o) => o.letter === correctAnswer)?.text || "";
      }
    }

    return {
      question: {
        id: `custom-${now}`,
        mode: "custom",
        responseType,
        prompt,
        category: room.settings.category !== "all" ? room.settings.category : "right_of_way",
        difficulty: "medium",
        term: null,
        trickStyle: null,
        options,
        imageUrl: null,
        svgSignId: null,
        askedByPlayerId: askedBy.id,
        askedByName: askedBy.name,
        startedAt: now,
        deadlineAt: now + timerMs,
        correctAnswer,
        referenceAnswer: referenceAnswer || null,
        explanation:
          referenceAnswer ||
          (lang === "rw"
            ? "Iki kibazo cyabajijwe n'umukinnyi."
            : lang === "fr"
            ? "Question posée par un joueur."
            : "Player-submitted traffic rule question."),
      },
    };
  }

  return { error: "Use bank lookup for existing questions." };
}

export function performSpin(room: RotaStoredRoom): void {
  const players = room.players;
  if (players.length < ROTA_MIN_PLAYERS) return;

  let eligibleIndices = players.map((_, i) => i);
  if (players.length >= 3 && room.lastWinnerId) {
    const filtered = eligibleIndices.filter((i) => players[i].id !== room.lastWinnerId);
    if (filtered.length > 0) eligibleIndices = filtered;
  }

  const winnerIndex =
    eligibleIndices[Math.floor(Math.random() * eligibleIndices.length)];
  const winner = players[winnerIndex];

  // Questioner is previous winner (if different), otherwise host, otherwise another player
  let questionerId = room.lastWinnerId;
  if (!questionerId || questionerId === winner.id || !players.some((p) => p.id === questionerId)) {
    const fallbackQ = players.find((p) => p.id !== winner.id && p.id === room.hostId)
      || players.find((p) => p.id !== winner.id);
    questionerId = fallbackQ?.id || room.hostId;
  }

  const sliceAngle = 360 / players.length;
  // Wedge `winnerIndex` spans [winnerIndex * sliceAngle, (winnerIndex + 1) * sliceAngle] clockwise from top (0deg).
  // Rotating wheel by targetAngle brings wedge center to 0deg (top pointer).
  const jitter = (Math.random() - 0.5) * sliceAngle * 0.55;
  const wedgeCenter = winnerIndex * sliceAngle + sliceAngle / 2 + jitter;
  const desiredMod = ((360 - wedgeCenter) % 360 + 360) % 360;
  const currentBase = room.wheelAngle || 0;
  const currentMod = ((currentBase % 360) + 360) % 360;
  const deltaMod = ((desiredMod - currentMod) + 360) % 360;
  const extraSpins = 5 + Math.floor(Math.random() * 2); // 5–6 full turns
  const targetAngle = currentBase + extraSpins * 360 + deltaMod;

  room.wheelAngle = targetAngle;
  room.lastWinnerId = winner.id;
  room.activePlayerId = winner.id;
  room.questionerPlayerId = questionerId;
  room.roundIndex = room.roundIndex + 1;
  room.currentQuestion = null;
  room.pendingReply = null;
  room.lastReveal = null;
  room.askDeadlineAt = null;
  room.phase = "spinning";
  room.currentSpin = {
    winnerPlayerId: winner.id,
    winnerIndex,
    targetAngle,
    durationMs: SPIN_DURATION_MS,
    startedAt: Date.now(),
    nonce: (room.currentSpin?.nonce || 0) + 1,
  };
}

export function getAskDeadline(): number {
  return Date.now() + ASK_WINDOW_MS;
}

export function getJudgeDeadline(): number {
  return Date.now() + JUDGE_WINDOW_MS;
}

export function addBotToRoom(room: RotaStoredRoom): { ok: boolean; error?: string } {
  if (room.phase !== "lobby") {
    return { ok: false, error: "Bots can only be added in the lobby." };
  }
  if (room.players.length >= ROTA_MAX_PLAYERS) {
    return { ok: false, error: "Room is full (max 8 players)." };
  }
  const usedNames = new Set(room.players.map((p) => p.name.replace(/\s*\(Bot\)$/i, "")));
  const botPool = room.settings.language === "rw" ? BOT_NAMES_RW : BOT_NAMES;
  const nextName = botPool.find((n) => !usedNames.has(n)) || `Driver ${room.players.length + 1}`;
  room.players.push({
    id: `bot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    name: `${nextName} (Bot)`,
    avatarUrl: null,
    color: pickPlayerColor(room.players),
    isBot: true,
    isHost: false,
    score: 0,
    streak: 0,
    bestStreak: 0,
    correctCount: 0,
    answeredCount: 0,
    lastDelta: null,
    lastOutcome: null,
  });
  return { ok: true };
}
