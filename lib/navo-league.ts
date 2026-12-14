export interface NavoLeagueConfig {
  enabled: boolean;
  seasonId: string;
  seasonName: string;
  requiredCourses: number;
  requiredDays: number;
  qualificationMonths: number;
  periodStartAt: string | null;
  customMessage: string | null;
  scheduledAt: string | null;
  questionCount: number;
  durationMinutes: number;
  passingPercentage: number;
  updatedAt: string;
}

export const DEFAULT_NAVO_LEAGUE_CONFIG: NavoLeagueConfig = {
  enabled: true,
  seasonId: "season-1",
  seasonName: "Navo League Championship",
  requiredCourses: 6,
  requiredDays: 6,
  qualificationMonths: 1,
  periodStartAt: null,
  customMessage: null,
  scheduledAt: null,
  questionCount: 20,
  durationMinutes: 20,
  passingPercentage: 70,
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

const KIGALI_OFFSET_MS = 2 * 60 * 60 * 1000;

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
  config: Pick<NavoLeagueConfig, "qualificationMonths" | "periodStartAt">,
  nowMs: number = Date.now()
): NavoLeaguePeriodState {
  const qualificationMonths = Math.min(
    24,
    Math.max(1, Math.round(Number(config?.qualificationMonths) || 1))
  );
  const parsedStart = config?.periodStartAt ? new Date(config.periodStartAt).getTime() : NaN;
  const currentMonthStartIso = getCurrentKigaliMonthStartIso(nowMs);
  // Always align qualification start to the 1st of the Kigali month
  const anchoredStartMs = Number.isFinite(parsedStart)
    ? new Date(getCurrentKigaliMonthStartIso(parsedStart)).getTime()
    : new Date(currentMonthStartIso).getTime();
  const rawEndMs = addKigaliMonthsMs(anchoredStartMs, qualificationMonths);

  // When a 1-month window has rolled past month-end, automatically roll forward to current month start
  const shouldRollToCurrentMonth =
    qualificationMonths === 1 && nowMs >= rawEndMs;
  const periodStartMs = shouldRollToCurrentMonth
    ? new Date(currentMonthStartIso).getTime()
    : anchoredStartMs;
  const periodEndMs = shouldRollToCurrentMonth
    ? addKigaliMonthsMs(periodStartMs, 1)
    : rawEndMs;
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

export function getDefaultNavoLeagueInviteMessage(
  language: string,
  opts: {
    seasonName?: string;
    requiredCourses: number;
    requiredDays: number;
    qualificationMonths: number;
  }
): string {
  const lang = String(language || "").toLowerCase();
  const isRw = lang === "kinyarwanda" || lang === "rw";
  const isFr = lang === "french" || lang === "fr";
  const months = Math.max(1, Math.round(Number(opts.qualificationMonths) || 1));
  const courses = Math.max(1, Math.round(Number(opts.requiredCourses) || 6));
  const days = Math.max(1, Math.round(Number(opts.requiredDays) || 6));

  if (isRw) {
    return months === 1
      ? `Injira muri ${opts.seasonName || "Navo League"}! Tsinda amasomo ${courses} kandi wige iminsi ${days} muri uku kwezi kugira ngo winjire mu irushanwa rya Navo League.`
      : `Injira muri ${opts.seasonName || "Navo League"}! Tsinda amasomo ${courses} kandi wige iminsi ${days} mu mezi ${months} kugira ngo winjire mu irushanwa rya Navo League.`;
  }
  if (isFr) {
    return months === 1
      ? `Rejoignez ${opts.seasonName || "Navo League"} ! Réussissez ${courses} cours et étudiez ${days} jours ce mois-ci pour participer à la compétition.`
      : `Rejoignez ${opts.seasonName || "Navo League"} ! Réussissez ${courses} cours et étudiez ${days} jours sur ${months} mois pour participer à la compétition.`;
  }
  return months === 1
    ? `Join ${opts.seasonName || "Navo League"}! Pass ${courses} courses and study ${days} days this month to qualify for the championship exam and compete on the leaderboard.`
    : `Join ${opts.seasonName || "Navo League"}! Pass ${courses} courses and study ${days} days within this ${months}-month period to qualify for the championship exam.`;
}

export function computeReadinessPercent(
  coursesPassed: number,
  requiredCourses: number,
  studyDays: number,
  requiredDays: number
): number {
  const reqC = Math.max(1, Number(requiredCourses) || 1);
  const reqD = Math.max(1, Number(requiredDays) || 1);
  if (coursesPassed >= reqC && studyDays >= reqD) {
    return 100;
  }
  const cRatio = Math.min(1, Math.max(0, coursesPassed) / reqC);
  const dRatio = Math.min(1, Math.max(0, studyDays) / reqD);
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
