export type RotaLanguage = "rw" | "en" | "fr";

export type RotaCoreCategory =
  | "road_signs"
  | "right_of_way"
  | "speed_limits"
  | "intersections";

export type RotaCategory = "all" | RotaCoreCategory | (string & {});

export type RotaDifficulty = "all" | "easy" | "medium" | "hard";
export type RotaDifficultyLevel = Exclude<RotaDifficulty, "all">;

export interface RotaCategoryRecord {
  slug: string;
  labels: Record<RotaLanguage, string>;
  examCategoryId?: string | null;
  isBuiltin: boolean;
}

export type RotaPhase =
  | "lobby"
  | "spinning"
  | "asking"
  | "question"
  | "judging"
  | "reveal"
  | "summary";

export type RotaEntryMode = "friends" | "playroom";

export type RotaRoomVisibility = "public" | "private";

export type RotaQuestionMode = "bank" | "explain_term" | "custom";

export type RotaResponseType = "mcq" | "open_ended";

export type RotaTrickStyle = "direct" | "scenario" | "mistake" | "custom";

export type RotaOptionLetter = "A" | "B" | "C" | "D";

export type RotaJudgeMode = "ai" | "manual";

export interface RotaPlayer {
  id: string;
  name: string;
  username?: string | null;
  avatarUrl?: string | null;
  color: string;
  isBot: boolean;
  isHost: boolean;
  score: number;
  streak: number;
  bestStreak: number;
  correctCount: number;
  answeredCount: number;
  lastDelta: number | null;
  lastWasFloored?: boolean;
  lastOutcome?: "correct" | "wrong" | "timeout" | "skipped" | null;
}

export interface RotaSettings {
  language: RotaLanguage;
  category: RotaCategory;
  difficulty: RotaDifficulty;
  useDifficulty: boolean;
  enabledDifficulties: RotaDifficultyLevel[];
  rounds: number;
  unlimitedRounds?: boolean;
  timerSeconds: number;
  streakBonus: boolean;
  autoPickQuestions: boolean;
  judgeMode?: RotaJudgeMode;
}

export interface RotaOptionItem {
  letter: RotaOptionLetter;
  text: string;
  imageUrl?: string | null;
}

export interface RotaPublicQuestion {
  id: string;
  mode: RotaQuestionMode;
  responseType: RotaResponseType;
  prompt: string;
  category: string;
  difficulty: Exclude<RotaDifficulty, "all">;
  term?: string | null;
  trickStyle?: RotaTrickStyle | null;
  options: RotaOptionItem[];
  imageUrl?: string | null;
  svgSignId?: string | null;
  askedByPlayerId: string;
  askedByName: string;
  startedAt: number;
  deadlineAt: number;
}

export interface RotaServerQuestion extends RotaPublicQuestion {
  correctAnswer?: RotaOptionLetter | null;
  referenceAnswer?: string | null;
  explanation?: string | null;
}

export interface RotaPendingReply {
  playerId: string;
  playerName: string;
  text: string;
  skipped: boolean;
  submittedAt: number;
  judgeDeadlineAt: number;
}

export interface RotaSpinState {
  winnerPlayerId: string;
  winnerIndex: number;
  targetAngle: number;
  durationMs: number;
  startedAt: number;
  nonce: number;
}

export interface RotaRevealState {
  playerId: string;
  playerName: string;
  questionPrompt: string;
  questionMode: RotaQuestionMode;
  responseType: RotaResponseType;
  term?: string | null;
  selectedOption?: RotaOptionLetter | null;
  submittedText?: string | null;
  correctAnswer?: RotaOptionLetter | null;
  correctAnswerText?: string | null;
  isCorrect: boolean;
  timedOut: boolean;
  skipped: boolean;
  delta: number;
  wasFloored: boolean;
  newScore: number;
  newStreak: number;
  explanation: string;
  judgeNote?: string | null;
  judgedByName?: string | null;
  revealedAt: number;
}

export interface RotaHistoryEntry {
  round: number;
  playerId: string;
  playerName: string;
  questionPrompt: string;
  term?: string | null;
  responseType: RotaResponseType;
  isCorrect: boolean;
  timedOut: boolean;
  skipped: boolean;
  delta: number;
  explanation: string;
  correctAnswerText?: string | null;
  submittedSummary: string;
}

export interface RotaRoomSummary {
  code: string;
  entryMode: RotaEntryMode;
  visibility?: RotaRoomVisibility;
  phase: RotaPhase;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  language: RotaLanguage;
  category: RotaCategory;
  rounds: number;
  unlimitedRounds?: boolean;
  isMember: boolean;
  isInvited: boolean;
  updatedAt: number;
}

export interface RotaClientRoom {
  code: string;
  entryMode: RotaEntryMode;
  visibility?: RotaRoomVisibility;
  hostId: string;
  phase: RotaPhase;
  settings: RotaSettings;
  players: RotaPlayer[];
  invitedUserIds?: string[];
  invitedPlayers?: Array<{ id: string; name: string }>;
  roundIndex: number;
  totalRounds: number;
  questionerPlayerId: string | null;
  activePlayerId: string | null;
  askDeadlineAt: number | null;
  currentSpin: RotaSpinState | null;
  currentQuestion: RotaPublicQuestion | null;
  pendingReply: RotaPendingReply | null;
  referenceForJudge: {
    referenceAnswer: string | null;
    explanation: string | null;
  } | null;
  lastReveal: RotaRevealState | null;
  history: RotaHistoryEntry[];
  updatedAt: number;
  expiresAt: number;
  version: number;
}

export interface RotaStoredRoom extends Omit<RotaClientRoom, "currentQuestion" | "referenceForJudge"> {
  currentQuestion: RotaServerQuestion | null;
  usedQuestionIds: string[];
  invitedUserIds: string[];
  invitedPlayers?: Array<{ id: string; name: string }>;
  lastWinnerId: string | null;
  wheelAngle: number;
}

export interface RotaQuestionSearchItem {
  id: string;
  prompt: string;
  category: string;
  difficulty: Exclude<RotaDifficulty, "all">;
  options: RotaOptionItem[];
  correctAnswer: RotaOptionLetter;
  explanation: string;
  imageUrl?: string | null;
  svgSignId?: string | null;
  source: "navo" | "rota";
}

export interface RotaGlossaryTerm {
  id: string;
  term: Record<RotaLanguage, string>;
  definition: Record<RotaLanguage, string>;
  trickPrompts: Record<
    RotaLanguage,
    {
      direct: string;
      scenario: string;
      mistake: string;
    }
  >;
  category: Exclude<RotaCategory, "all">;
  difficulty: Exclude<RotaDifficulty, "all">;
  svgSignId?: string | null;
}

export const ROTA_PLAYER_COLORS = [
  "#3B6E8C", // matte steel blue
  "#3F7D58", // matte sage green
  "#9E6B32", // matte ochre
  "#6B5B95", // matte plum slate
  "#8C4A4A", // matte clay red
  "#2F7B7B", // matte deep teal
  "#6F6248", // matte olive stone
  "#54657A", // matte slate
] as const;

export const ROTA_MIN_PLAYERS = 2;
export const ROTA_MAX_PLAYERS = 8;

const SAFE_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateRotaRoomCode(): string {
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += SAFE_CODE_CHARS[Math.floor(Math.random() * SAFE_CODE_CHARS.length)];
  }
  return `NAVO-${suffix}`;
}

export function normalizeRotaRoomCode(raw: unknown): string {
  const cleaned = String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "-")
    .replace(/[^A-Z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned) return "";
  const alnumCount = cleaned.replace(/-/g, "").length;
  if (alnumCount < 4 || cleaned.length > 16) return "";
  return cleaned;
}

export function normalizeRotaLanguage(lang?: string | null): RotaLanguage {
  const l = String(lang || "").toLowerCase();
  if (l === "fr" || l === "french" || l === "français" || l === "francais") return "fr";
  if (l === "en" || l === "english") return "en";
  return "rw";
}

export function isValidImageUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined" || trimmed === "N/A") return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

export function getPointsForDifficulty(
  difficulty: Exclude<RotaDifficulty, "all">
): number {
  if (difficulty === "hard") return 150;
  if (difficulty === "medium") return 120;
  return 100;
}

export const ROTA_PENALTY_POINTS = 50;
export const ROTA_STREAK_BONUS_STEP = 25;
export const ROTA_STREAK_BONUS_CAP = 100;
