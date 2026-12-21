export type NavoLeagueCountingMode = "window" | "after_join";

export interface NavoLeagueNotice {
  id: string;
  type: "update" | "deletion";
  message: string;
  createdAt: string;
}

export interface NavoLeagueConfig {
  enabled: boolean;
  seasonId: string;
  seasonName: string;
  requiredCourses: number;
  requiredDays: number;
  requiredExams: number;
  qualificationMonths: number;
  periodStartAt: string | null;
  periodEndAt: string | null;
  joinDeadlineAt: string | null;
  countingMode: NavoLeagueCountingMode;
  customMessage: string | null;
  scheduledAt: string | null;
  questionCount: number;
  durationMinutes: number;
  passingPercentage: number;
  lastNotice: NavoLeagueNotice | null;
  notices?: NavoLeagueNotice[];
  scheduledDeleteAt: string | null;
  deleteDelayLabel: string | null;
  createdAt?: string;
  updatedAt: string;
}

export interface NavoLeagueArchive {
  archiveId: string;
  seasonId: string;
  seasonName: string;
  archivedAt: string;
  reason: "scheduled_removal" | "manual_archive";
  removalMessage: string | null;
  periodStartAt: string | null;
  periodEndAt: string | null;
  requiredCourses: number;
  requiredDays: number;
  requiredExams: number;
  countingMode: NavoLeagueCountingMode;
  leaderboard: NavoLeagueLeaderboardEntry[];
  notices: NavoLeagueNotice[];
  totalParticipants: number;
  totalWinners: number;
}

export interface NavoLeaguePagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export const DEFAULT_NAVO_LEAGUE_CONFIG: NavoLeagueConfig = {
  enabled: true,
  seasonId: "season-1",
  seasonName: "Navo League Championship",
  requiredCourses: 6,
  requiredDays: 6,
  requiredExams: 0,
  qualificationMonths: 1,
  periodStartAt: null,
  periodEndAt: null,
  joinDeadlineAt: null,
  countingMode: "window",
  customMessage: null,
  scheduledAt: null,
  questionCount: 20,
  durationMinutes: 20,
  passingPercentage: 70,
  lastNotice: null,
  notices: [],
  scheduledDeleteAt: null,
  deleteDelayLabel: null,
  updatedAt: new Date(0).toISOString(),
};

export interface NavoLeagueManualUnlock {
  unlocked: boolean;
  unlockedBy: string | null;
  note: string | null;
  updatedAt: string;
}

export interface NavoLeagueMembership {
  joined: boolean;
  joinedAt: string | null;
  quitAt: string | null;
}

export interface NavoLeagueQualification {
  userId: string;
  hasJoined: boolean;
  joinedAt: string | null;
  quitAt: string | null;
  coursesPassed: number;
  requiredCourses: number;
  studyDays: number;
  requiredDays: number;
  examsPassed: number;
  requiredExams: number;
  readinessPercent: number;
  autoQualified: boolean;
  adminUnlocked: boolean;
  requirementsMet: boolean;
  isQualified: boolean;
  isWinner: boolean;
  status: "qualified" | "in_progress" | "winner" | "not_joined";
  bestScore: number | null;
  bestDurationSeconds: number | null;
  attemptsCount: number;
  lastAttemptAt: string | null;
}

export interface NavoLeagueCandidatePublic {
  userId: string;
  displayName: string;
  initials: string;
  avatarUrl: string | null;
  coursesPassed: number;
  requiredCourses: number;
  studyDays: number;
  requiredDays: number;
  examsPassed: number;
  requiredExams: number;
  readinessPercent: number;
  isReady: boolean;
  adminUnlocked: boolean;
  bestScore: number | null;
}

export interface NavoLeagueAdminStudentRow {
  userId: string;
  displayName: string;
  initials: string;
  username: string | null;
  email: string | null;
  phoneNumber: string | null;
  avatarUrl: string | null;
  hasJoined: boolean;
  joinedAt: string | null;
  quitAt: string | null;
  coursesPassed: number;
  requiredCourses: number;
  studyDays: number;
  requiredDays: number;
  examsPassed: number;
  requiredExams: number;
  readinessPercent: number;
  autoQualified: boolean;
  adminUnlocked: boolean;
  requirementsMet: boolean;
  isQualified: boolean;
  isWinner: boolean;
  status: "qualified" | "in_progress" | "winner" | "not_joined";
  bestScore: number | null;
  bestDurationSeconds: number | null;
  attemptsCount: number;
  lastAttemptAt: string | null;
  unlockNote: string | null;
}

export interface NavoLeagueLeaderboardEntry {
  id: string;
  userId: string;
  seasonId: string;
  displayName: string;
  initials: string;
  avatarUrl: string | null;
  bestScore: number;
  bestDurationSeconds: number;
  correctAnswers: number;
  totalQuestions: number;
  passed: boolean;
  attemptsCount: number;
  achievedAt: string;
}

export interface NavoLeagueClientQuestion {
  id: string;
  question: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  image_url?: string | null;
}

export interface NavoLeagueAttemptResult {
  id: string;
  seasonId: string;
  scorePercentage: number;
  correctAnswers: number;
  totalQuestions: number;
  durationSeconds: number;
  passed: boolean;
  completedAt: string;
  breakdown?: Array<{
    questionId: string;
    question: string;
    selectedAnswer: string | null;
    correctAnswer: string;
    isCorrect: boolean;
    explanation?: string | null;
  }>;
}

export interface NavoLeagueSummary {
  seasonId: string;
  seasonName: string;
  enabled: boolean;
  requiredCourses: number;
  requiredDays: number;
  requiredExams: number;
  qualificationMonths: number;
  periodStartAt: string | null;
  periodEndAt: string | null;
  joinDeadlineAt: string | null;
  countingMode: NavoLeagueCountingMode;
  scheduledAt: string | null;
  hasJoined: boolean;
  joinedAt: string | null;
  isQualified: boolean;
  isWinner: boolean;
  readinessPercent: number;
  coursesPassed: number;
  studyDays: number;
  examsPassed: number;
  pendingDeletion: boolean;
  scheduledDeleteAt: string | null;
  deleteDelayLabel: string | null;
  lastNotice: NavoLeagueNotice | null;
  periodEnded: boolean;
  joinExpired: boolean;
  customMessage: string | null;
}

export interface NavoLeagueScheduleState {
  hasSchedule: boolean;
  scheduledAt: string | null;
  scheduledMs: number | null;
  isOpen: boolean;
  msRemaining: number;
}

export interface NavoLeaguePeriodState {
  qualificationMonths: number;
  periodStartAt: string;
  periodStartMs: number;
  periodEndAt: string;
  periodEndMs: number;
  isActive: boolean;
  isEnded: boolean;
  msRemaining: number;
}

export interface NavoLeagueJoinDeadlineState {
  hasDeadline: boolean;
  joinDeadlineAt: string | null;
  joinDeadlineMs: number | null;
  isExpired: boolean;
  msRemaining: number;
}

export interface NavoLeagueDeletionState {
  pendingDeletion: boolean;
  isExpiredForRemoval: boolean;
  scheduledDeleteAt: string | null;
  scheduledDeleteMs: number | null;
  msRemaining: number;
  deleteDelayLabel: string | null;
}

export const KIGALI_TIMEZONE = "Africa/Kigali";
export const KIGALI_TZ_LABEL = "CAT / Kigali";
const KIGALI_OFFSET_MS = 2 * 60 * 60 * 1000;

export function formatKigaliDate(
  input: string | number | null | undefined,
  includeLabel = false
): string {
  if (input === null || input === undefined || input === "") return "—";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return "—";
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: KIGALI_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
  return includeLabel ? `${formatted} (${KIGALI_TZ_LABEL})` : formatted;
}

export function formatKigaliDateTime(
  input: string | number | null | undefined,
  includeLabel = true
): string {
  if (input === null || input === undefined || input === "") return "—";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return "—";
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: KIGALI_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return includeLabel ? `${formatted} (${KIGALI_TZ_LABEL})` : formatted;
}

export function getDeadlineReminderState(
  input: string | null | undefined,
  nowMs: number = Date.now(),
  thresholdMs: number = 24 * 60 * 60 * 1000
): { withinWindow: boolean; msRemaining: number } {
  if (!input) return { withinWindow: false, msRemaining: 0 };
  const targetMs = new Date(input).getTime();
  if (!Number.isFinite(targetMs)) return { withinWindow: false, msRemaining: 0 };
  const msRemaining = targetMs - nowMs;
  if (msRemaining <= 0 || msRemaining > thresholdMs) {
    return { withinWindow: false, msRemaining: Math.max(0, msRemaining) };
  }
  return { withinWindow: true, msRemaining };
}

export function getCurrentKigaliMonthStartIso(nowMs: number = Date.now()): string {
  const kigali = new Date(nowMs + KIGALI_OFFSET_MS);
  const startUtc = Date.UTC(kigali.getUTCFullYear(), kigali.getUTCMonth(), 1, 0, 0, 0, 0);
  return new Date(startUtc - KIGALI_OFFSET_MS).toISOString();
}

export function addKigaliMonthsMs(startMs: number, months: number): number {
  const safeMonths = Math.min(24, Math.max(1, Math.round(Number(months) || 1)));
  const d = new Date(startMs + KIGALI_OFFSET_MS);
  const origDay = d.getUTCDate();
  const targetMonth = d.getUTCMonth() + safeMonths;
  d.setUTCDate(1);
  d.setUTCMonth(targetMonth);
  const maxDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(origDay, maxDay));
  return d.getTime() - KIGALI_OFFSET_MS;
}

export function getParticipationPeriodState(
  config: Pick<NavoLeagueConfig, "qualificationMonths" | "periodStartAt"> & {
    periodEndAt?: string | null;
  },
  nowMs: number = Date.now()
): NavoLeaguePeriodState {
  const qualificationMonths = Math.min(
    24,
    Math.max(1, Math.round(Number(config?.qualificationMonths) || 1))
  );
  const parsedStart = config?.periodStartAt ? new Date(config.periodStartAt).getTime() : NaN;
  const parsedEnd = config?.periodEndAt ? new Date(config.periodEndAt).getTime() : NaN;

  const hasExplicitStart = Number.isFinite(parsedStart);
  const hasExplicitEnd = Number.isFinite(parsedEnd);

  const periodStartMs = hasExplicitStart
    ? parsedStart
    : new Date(getCurrentKigaliMonthStartIso(nowMs)).getTime();

  const periodEndMs =
    hasExplicitEnd && parsedEnd > periodStartMs
      ? parsedEnd
      : addKigaliMonthsMs(periodStartMs, qualificationMonths);

  const isEnded = nowMs >= periodEndMs;
  const msRemaining = Math.max(0, periodEndMs - nowMs);

  return {
    qualificationMonths,
    periodStartAt: new Date(periodStartMs).toISOString(),
    periodStartMs,
    periodEndAt: new Date(periodEndMs).toISOString(),
    periodEndMs,
    isActive: !isEnded,
    isEnded,
    msRemaining,
  };
}

export function getJoinDeadlineState(
  joinDeadlineAt: string | null | undefined,
  nowMs: number = Date.now()
): NavoLeagueJoinDeadlineState {
  if (!joinDeadlineAt) {
    return {
      hasDeadline: false,
      joinDeadlineAt: null,
      joinDeadlineMs: null,
      isExpired: false,
      msRemaining: 0,
    };
  }
  const ms = new Date(joinDeadlineAt).getTime();
  if (!Number.isFinite(ms)) {
    return {
      hasDeadline: false,
      joinDeadlineAt: null,
      joinDeadlineMs: null,
      isExpired: false,
      msRemaining: 0,
    };
  }
  const remaining = Math.max(0, ms - nowMs);
  return {
    hasDeadline: true,
    joinDeadlineAt: new Date(ms).toISOString(),
    joinDeadlineMs: ms,
    isExpired: nowMs >= ms,
    msRemaining: remaining,
  };
}

export function getDeletionWarningState(
  config: Pick<NavoLeagueConfig, "scheduledDeleteAt" | "deleteDelayLabel"> | null | undefined,
  nowMs: number = Date.now()
): NavoLeagueDeletionState {
  if (!config?.scheduledDeleteAt) {
    return {
      pendingDeletion: false,
      isExpiredForRemoval: false,
      scheduledDeleteAt: null,
      scheduledDeleteMs: null,
      msRemaining: 0,
      deleteDelayLabel: config?.deleteDelayLabel || null,
    };
  }
  const ms = new Date(config.scheduledDeleteAt).getTime();
  if (!Number.isFinite(ms)) {
    return {
      pendingDeletion: false,
      isExpiredForRemoval: false,
      scheduledDeleteAt: null,
      scheduledDeleteMs: null,
      msRemaining: 0,
      deleteDelayLabel: null,
    };
  }
  const remaining = Math.max(0, ms - nowMs);
  return {
    pendingDeletion: remaining > 0,
    isExpiredForRemoval: remaining === 0,
    scheduledDeleteAt: new Date(ms).toISOString(),
    scheduledDeleteMs: ms,
    msRemaining: remaining,
    deleteDelayLabel: config.deleteDelayLabel || null,
  };
}

export function getDefaultNavoLeagueInviteMessage(
  language: string,
  opts: {
    seasonName?: string;
    requiredCourses: number;
    requiredDays: number;
    requiredExams?: number;
    qualificationMonths: number;
    countingMode?: NavoLeagueCountingMode;
  }
): string {
  const lang = String(language || "").toLowerCase();
  const isRw = lang === "kinyarwanda" || lang === "rw";
  const isFr = lang === "french" || lang === "fr";
  const months = Math.max(1, Math.round(Number(opts.qualificationMonths) || 1));
  const courses = Math.max(1, Math.round(Number(opts.requiredCourses) || 6));
  const days = Math.max(1, Math.round(Number(opts.requiredDays) || 6));
  const exams = Math.max(0, Math.round(Number(opts.requiredExams) || 0));

  if (isRw) {
    const examPart = exams > 0 ? ` n'ibizamini by'imyitozo ${exams}` : "";
    if (opts.countingMode === "after_join") {
      return `Injira muri ${opts.seasonName || "Navo League"}! Tsinda amasomo ${courses}, wige iminsi ${days}${examPart} nyuma yo kwinjira.`;
    }
    return months === 1
      ? `Injira muri ${opts.seasonName || "Navo League"}! Tsinda amasomo ${courses}, wige iminsi ${days}${examPart} kugira ngo winjire mu irushanwa.`
      : `Injira muri ${opts.seasonName || "Navo League"}! Tsinda amasomo ${courses}, wige iminsi ${days}${examPart} mu mezi ${months} kugira ngo winjire mu irushanwa.`;
  }
  if (isFr) {
    const examPart = exams > 0 ? ` et réussir ${exams} examen(s) blanc(s)` : "";
    if (opts.countingMode === "after_join") {
      return `Rejoignez ${opts.seasonName || "Navo League"} ! Réussissez ${courses} cours, étudiez ${days} jours${examPart} après inscription.`;
    }
    return months === 1
      ? `Rejoignez ${opts.seasonName || "Navo League"} ! Réussissez ${courses} cours, étudiez ${days} jours${examPart} ce mois-ci pour participer.`
      : `Rejoignez ${opts.seasonName || "Navo League"} ! Réussissez ${courses} cours, étudiez ${days} jours${examPart} sur ${months} mois pour participer.`;
  }
  const examPart = exams > 0 ? `, and pass ${exams} practice exam${exams === 1 ? "" : "s"}` : "";
  if (opts.countingMode === "after_join") {
    return `Join ${opts.seasonName || "Navo League"}! Pass ${courses} courses, study ${days} days${examPart} after joining to qualify.`;
  }
  return months === 1
    ? `Join ${opts.seasonName || "Navo League"}! Pass ${courses} courses, study ${days} days${examPart} to qualify for the championship exam.`
    : `Join ${opts.seasonName || "Navo League"}! Pass ${courses} courses, study ${days} days${examPart} within this ${months}-month period to qualify.`;
}

export function computeReadinessPercent(
  coursesPassed: number,
  requiredCourses: number,
  studyDays: number,
  requiredDays: number,
  examsPassed: number = 0,
  requiredExams: number = 0
): number {
  const reqC = Math.max(1, Number(requiredCourses) || 1);
  const reqD = Math.max(1, Number(requiredDays) || 1);
  const reqE = Math.max(0, Number(requiredExams) || 0);

  const coursesDone = coursesPassed >= reqC;
  const daysDone = studyDays >= reqD;
  const examsDone = reqE === 0 || examsPassed >= reqE;

  if (coursesDone && daysDone && examsDone) {
    return 100;
  }
  const cRatio = Math.min(1, Math.max(0, coursesPassed) / reqC);
  const dRatio = Math.min(1, Math.max(0, studyDays) / reqD);
  if (reqE > 0) {
    const eRatio = Math.min(1, Math.max(0, examsPassed) / reqE);
    return Math.min(99, Math.max(0, Math.round(((cRatio + dRatio + eRatio) / 3) * 100)));
  }
  return Math.min(99, Math.max(0, Math.round((cRatio * 0.5 + dRatio * 0.5) * 100)));
}

export function getScheduleState(
  scheduledAt: string | null | undefined,
  nowMs: number = Date.now()
): NavoLeagueScheduleState {
  if (!scheduledAt) {
    return {
      hasSchedule: false,
      scheduledAt: null,
      scheduledMs: null,
      isOpen: true,
      msRemaining: 0,
    };
  }
  const ms = new Date(scheduledAt).getTime();
  if (Number.isNaN(ms)) {
    return {
      hasSchedule: false,
      scheduledAt: null,
      scheduledMs: null,
      isOpen: true,
      msRemaining: 0,
    };
  }
  const remaining = Math.max(0, ms - nowMs);
  return {
    hasSchedule: true,
    scheduledAt: new Date(ms).toISOString(),
    scheduledMs: ms,
    isOpen: remaining === 0,
    msRemaining: remaining,
  };
}

export function sortLeaderboardEntries(
  entries: NavoLeagueLeaderboardEntry[]
): NavoLeagueLeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
    if (a.bestDurationSeconds !== b.bestDurationSeconds) {
      return a.bestDurationSeconds - b.bestDurationSeconds;
    }
    return new Date(a.achievedAt).getTime() - new Date(b.achievedAt).getTime();
  });
}

export function getDisplayInitials(name: string): string {
  const parts = String(name || "ST")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}
