import type {
  NavoLeagueArchive,
  NavoLeagueAttemptResult,
  NavoLeagueCandidatePublic,
  NavoLeagueClientQuestion,
  NavoLeagueConfig,
  NavoLeagueDeletionState,
  NavoLeagueJoinDeadlineState,
  NavoLeagueLeaderboardEntry,
  NavoLeaguePagination,
  NavoLeaguePeriodState,
  NavoLeagueQualification,
  NavoLeagueScheduleState,
  NavoLeagueSummary,
} from "@/lib/navo-league";

export type LocFn = (en: string, rw: string, fr: string) => string;

export interface NavoLeagueOverviewResponse {
  disabled: boolean;
  config: NavoLeagueConfig;
  period?: NavoLeaguePeriodState;
  joinDeadline?: NavoLeagueJoinDeadlineState;
  deletion?: NavoLeagueDeletionState;
  leagues?: NavoLeagueSummary[];
  enrolledSeasonId?: string | null;
  enrolledSeasonName?: string | null;
  serverNow: string;
  schedule: NavoLeagueScheduleState;
  qualification: NavoLeagueQualification;
  candidates: NavoLeagueCandidatePublic[];
  candidatePagination?: NavoLeaguePagination;
  readyCandidatesCount: number;
  inProgressCandidatesCount: number;
  leaderboard: NavoLeagueLeaderboardEntry[];
  attempts: NavoLeagueAttemptResult[];
  archives?: NavoLeagueArchive[];
}

export interface ActiveQuizSession {
  sessionId: string;
  seasonId: string;
  seasonName: string;
  durationMinutes: number;
  passingPercentage: number;
  questions: NavoLeagueClientQuestion[];
  startedAt: number;
}

export function formatCountdown(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    days: pad(days),
    hours: pad(hours),
    minutes: pad(minutes),
    seconds: pad(seconds),
    rawDays: days,
  };
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

export function formatExamTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
