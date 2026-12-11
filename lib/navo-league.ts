export interface NavoLeagueConfig {
  enabled: boolean;
  seasonId: string;
  seasonName: string;
  requiredCourses: number;
  requiredDays: number;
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

export interface NavoLeagueQualification {
  userId: string;
  coursesPassed: number;
  requiredCourses: number;
  studyDays: number;
  requiredDays: number;
  readinessPercent: number;
  autoQualified: boolean;
  adminUnlocked: boolean;
  isQualified: boolean;
  isWinner: boolean;
  status: "qualified" | "in_progress" | "winner";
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
  coursesPassed: number;
  requiredCourses: number;
  studyDays: number;
  requiredDays: number;
  readinessPercent: number;
  autoQualified: boolean;
  adminUnlocked: boolean;
  isQualified: boolean;
  isWinner: boolean;
  status: "qualified" | "in_progress" | "winner";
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
