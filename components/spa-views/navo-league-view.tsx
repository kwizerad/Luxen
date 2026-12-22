"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  Award,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  FileCheck2,
  Flame,
  Loader2,
  Lock,
  LogOut,
  Medal,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Timer,
  Trophy,
  Unlock,
  UserPlus,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { authFetch } from "@/lib/e2e-crypto";
import { isPromptInCooldown, setPromptCooldown } from "@/lib/skip-cooldown";
import {
  formatKigaliDate,
  formatKigaliDateTime,
  getDeadlineReminderState,
  getDeletionWarningState,
  getJoinDeadlineState,
  getParticipationPeriodState,
  getScheduleState,
  KIGALI_TZ_LABEL,
  type NavoLeagueAttemptResult,
  type NavoLeagueSummary,
} from "@/lib/navo-league";
import {
  formatCountdown,
  formatDuration,
  type ActiveQuizSession,
  type LocFn,
  type NavoLeagueOverviewResponse,
} from "@/components/navo-league/league-utils";
import { LeagueNoticesPanel } from "@/components/navo-league/league-notices-panel";
import { LeagueArchivePanel } from "@/components/navo-league/league-archive-panel";
import { LeagueSwitchDialog } from "@/components/navo-league/league-switch-dialog";
import { LeagueExamArena } from "@/components/navo-league/league-exam-arena";
import { LeagueCertificateModal } from "@/components/navo-league/league-certificate-modal";

interface NavoLeagueViewProps {
  navigate: (view: string, params?: Record<string, string>) => void;
}

const CANDIDATE_PAGE_SIZE = 15;

export function NavoLeagueView({ navigate }: NavoLeagueViewProps) {
  const { user } = useAuth();
  const { language } = useLanguage();
  const langLower = String(language || "Kinyarwanda").toLowerCase();
  const isRw = langLower === "kinyarwanda" || langLower === "rw";
  const isFr = langLower === "french" || langLower === "fr";
  const loc: LocFn = useCallback(
    (en: string, rw: string, fr: string) => (isRw ? rw : isFr ? fr : en),
    [isRw, isFr]
  );

  const [overview, setOverview] = useState<NavoLeagueOverviewResponse | null>(null);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Tab & panel states
  const [peopleTab, setPeopleTab] = useState<"candidates" | "leaderboard" | "history">(
    "candidates"
  );
  const [candidateFilter, setCandidateFilter] = useState<"ready" | "studying">("ready");
  const [searchQuery, setSearchQuery] = useState("");
  const [candidatePage, setCandidatePage] = useState(1);
  const [showNotices, setShowNotices] = useState(false);
  const [showArchives, setShowArchives] = useState(false);
  const [seenNoticeIds, setSeenNoticeIds] = useState<Set<string>>(() => new Set());
  const [reminderDismissed, setReminderDismissed] = useState(false);

  // Membership dialogs
  const [joiningLeague, setJoiningLeague] = useState(false);
  const [quittingLeague, setQuittingLeague] = useState(false);
  const [showQuitDialog, setShowQuitDialog] = useState(false);
  const [pendingSwitchTarget, setPendingSwitchTarget] =
    useState<NavoLeagueSummary | null>(null);

  // Certificate modal
  const [certOpen, setCertOpen] = useState(false);
  const [certMeta, setCertMeta] = useState<{
    score: number;
    durationSeconds?: number | null;
    achievedAt?: string | null;
    rank?: number | null;
  } | null>(null);

  // Competition Exam Arena state
  const [session, setSession] = useState<ActiveQuizSession | null>(null);
  const [startingExam, setStartingExam] = useState(false);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [timeLeftSec, setTimeLeftSec] = useState(0);
  const [submittingExam, setSubmittingExam] = useState(false);
  const [latestResult, setLatestResult] = useState<NavoLeagueAttemptResult | null>(null);
  const hasAutoSubmittedRef = useRef(false);
  const didSyncExternalRef = useRef(false);

  const loadSeenNotices = useCallback(
    (seasonId: string) => {
      if (!user?.id || !seasonId || typeof window === "undefined") {
        setSeenNoticeIds(new Set());
        return;
      }
      try {
        const raw = localStorage.getItem(`navo_league_seen_notices_${user.id}_${seasonId}`);
        if (!raw) {
          setSeenNoticeIds(new Set());
          return;
        }
        const parsed = JSON.parse(raw);
        setSeenNoticeIds(new Set(Array.isArray(parsed) ? parsed : []));
      } catch {
        setSeenNoticeIds(new Set());
      }
    },
    [user?.id]
  );

  const markAllNoticesRead = useCallback(() => {
    const sid = overview?.config?.seasonId;
    if (!user?.id || !sid) return;
    const allIds = (
      overview?.config?.notices && overview.config.notices.length > 0
        ? overview.config.notices
        : overview?.config?.lastNotice
        ? [overview.config.lastNotice]
        : []
    ).map((n) => n.id);
    const next = new Set(seenNoticeIds);
    for (const id of allIds) next.add(id);
    setSeenNoticeIds(next);
    try {
      localStorage.setItem(
        `navo_league_seen_notices_${user.id}_${sid}`,
        JSON.stringify(Array.from(next).slice(-100))
      );
    } catch {
      // ignore
    }
  }, [overview?.config?.lastNotice, overview?.config?.notices, overview?.config?.seasonId, seenNoticeIds, user?.id]);

  const fetchOverview = useCallback(
    async (manual = false, seasonIdOverride?: string) => {
      if (manual) setRefreshing(true);
      else setLoading(true);
      try {
        const targetSid = seasonIdOverride ?? selectedSeasonId;
        const url = targetSid
          ? `/api/navo-league?seasonId=${encodeURIComponent(targetSid)}`
          : "/api/navo-league";
        const res = await authFetch(url, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json) {
          throw new Error(json?.error || "Failed to load Navo League");
        }
        setOverview(json);
        if (json?.config?.seasonId) {
          setSelectedSeasonId(json.config.seasonId);
          loadSeenNotices(json.config.seasonId);
        }
        if (json?.serverNow) {
          const srv = new Date(json.serverNow).getTime();
          if (Number.isFinite(srv)) {
            setServerOffsetMs(srv - Date.now());
          }
        }
      } catch (err) {
        if (manual) {
          toast.error(
            err instanceof Error
              ? err.message
              : loc("Failed to load Navo League", "Ntibyakunze gufungura Navo League", "Échec du chargement")
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [loadSeenNotices, loc, selectedSeasonId]
  );

  // Clean up stale exam-active flags and load overview on mount
  useEffect(() => {
    try {
      sessionStorage.removeItem("exam-active");
      sessionStorage.removeItem("waiting-chamber-active");
    } catch {
      // ignore
    }
    void fetchOverview(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external study ledger once per visit
  useEffect(() => {
    if (didSyncExternalRef.current || !user?.id || !overview?.config?.seasonId) return;
    didSyncExternalRef.current = true;
    try {
      const rawLessons = localStorage.getItem("luxen_external_lesson_progress");
      const rawExams = localStorage.getItem("luxen_external_module_exams");
      if (!rawLessons && !rawExams) return;
      const completedLessons: string[] = [];
      const passedModuleIds: string[] = [];
      if (rawLessons) {
        const parsed = JSON.parse(rawLessons);
        if (parsed && typeof parsed === "object") {
          for (const [k, v] of Object.entries(parsed)) {
            if (v && (v === true || (v as any).completed)) {
              completedLessons.push(k);
            }
          }
        }
      }
      if (rawExams) {
        const parsed = JSON.parse(rawExams);
        if (parsed && typeof parsed === "object") {
          for (const [k, v] of Object.entries(parsed)) {
            if (v && ((v as any).passed === true || Number((v as any).bestScore) >= 60)) {
              passedModuleIds.push(k);
            }
          }
        }
      }
      if (completedLessons.length > 0 || passedModuleIds.length > 0) {
        void authFetch("/api/navo-league", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "sync_external",
            seasonId: overview.config.seasonId,
            completedLessons: completedLessons.slice(0, 200),
            passedModuleIds: passedModuleIds.slice(0, 100),
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => {
            if (j?.overview) setOverview(j.overview);
          })
          .catch(() => {});
      }
    } catch {
      // ignore local storage parse issues
    }
  }, [overview?.config?.seasonId, user?.id]);

  // Listen for admin config updates
  useEffect(() => {
    const onConfigUpdated = () => {
      void fetchOverview(true);
    };
    window.addEventListener("navo-league-config-updated", onConfigUpdated);
    return () => window.removeEventListener("navo-league-config-updated", onConfigUpdated);
  }, [fetchOverview]);

  // 1-second clock for countdown timers
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Check 24h deadline reminder skip cooldown
  useEffect(() => {
    const sid = overview?.config?.seasonId;
    if (!user?.id || !sid) {
      setReminderDismissed(false);
      return;
    }
    const key = `navo_league_deadline_reminder_${user.id}_${sid}`;
    setReminderDismissed(isPromptInCooldown(key));
  }, [overview?.config?.seasonId, user?.id]);

  // Reset pagination when filters change
  useEffect(() => {
    setCandidatePage(1);
  }, [candidateFilter, searchQuery, selectedSeasonId]);

  const handleSubmitExam = useCallback(
    async (autoSubmitted = false) => {
      if (!session || submittingExam) return;
      setSubmittingExam(true);
      try {
        const durationSeconds = Math.max(
          1,
          Math.round((Date.now() - session.startedAt) / 1000)
        );
        const res = await authFetch("/api/navo-league", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "submit",
            sessionId: session.sessionId,
            answers,
            durationSeconds,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json) {
          throw new Error(json?.error || "Failed to submit exam");
        }
        try {
          sessionStorage.removeItem("exam-active");
        } catch {
          // ignore
        }
        if (json.result) {
          setLatestResult(json.result);
        }
        if (json.overview) {
          setOverview(json.overview);
        } else {
          await fetchOverview(true, session.seasonId);
        }
        setSession(null);
        setAnswers({});
        setQuestionIndex(0);
        setPeopleTab("leaderboard");
        if (json.result?.passed) {
          toast.success(
            loc(
              `Congratulations! You passed with ${json.result.scorePercentage}%!`,
              `Uratsinze! Wabonye ${json.result.scorePercentage}%!`,
              `Félicitations ! Réussi avec ${json.result.scorePercentage}% !`
            )
          );
        } else if (autoSubmitted) {
          toast.info(
            loc("Time is up — exam submitted.", "Igihe cyarangiye — ikizamini cyoherejwe.", "Temps écoulé — examen soumis.")
          );
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to submit exam");
      } finally {
        setSubmittingExam(false);
      }
    },
    [answers, fetchOverview, loc, session, submittingExam]
  );

  // Active exam countdown timer
  useEffect(() => {
    if (!session) return;
    const tick = window.setInterval(() => {
      setTimeLeftSec((prev) => {
        if (prev <= 1) {
          if (!hasAutoSubmittedRef.current) {
            hasAutoSubmittedRef.current = true;
            void handleSubmitExam(true);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(tick);
  }, [handleSubmitExam, session]);

  const handleJoinLeague = async (targetSeasonId: string, switchActive = false) => {
    setJoiningLeague(true);
    try {
      const res = await authFetch("/api/navo-league", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "join",
          seasonId: targetSeasonId,
          switchActive,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) {
        throw new Error(json?.error || "Failed to join league");
      }
      if (json.overview) {
        setOverview(json.overview);
        setSelectedSeasonId(json.seasonId || targetSeasonId);
        loadSeenNotices(json.seasonId || targetSeasonId);
      }
      setPendingSwitchTarget(null);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
      }
      toast.success(
        loc(
          "Joined league! Your progress tracking is now active.",
          "Winjiye mu irushanwa! Iterambere ryawe ryatangiye kubarwa.",
          "Ligue rejointe ! Votre progression est suivie."
        )
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not join league");
    } finally {
      setJoiningLeague(false);
    }
  };

  const handleQuitLeague = async () => {
    if (!overview?.config?.seasonId) return;
    setQuittingLeague(true);
    try {
      const res = await authFetch("/api/navo-league", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "quit",
          seasonId: overview.config.seasonId,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) {
        throw new Error(json?.error || "Failed to leave league");
      }
      if (json.overview) {
        setOverview(json.overview);
      }
      setShowQuitDialog(false);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
      }
      toast.info(loc("You left the league.", "Wasohotse mu irushanwa.", "Vous avez quitté la ligue."));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to leave league");
    } finally {
      setQuittingLeague(false);
    }
  };

  const handleStartExam = async () => {
    if (!overview?.config?.seasonId) return;
    setStartingExam(true);
    try {
      const res = await authFetch("/api/navo-league", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          seasonId: overview.config.seasonId,
          language: language || "Kinyarwanda",
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.questions?.length) {
        throw new Error(json?.error || "Could not start competition exam");
      }
      hasAutoSubmittedRef.current = false;
      setLatestResult(null);
      setAnswers({});
      setQuestionIndex(0);
      setTimeLeftSec(Math.max(60, Number(json.durationMinutes || 20) * 60));
      setSession({
        sessionId: json.sessionId,
        seasonId: json.seasonId || overview.config.seasonId,
        seasonName: overview.config.seasonName,
        durationMinutes: Number(json.durationMinutes || 20),
        passingPercentage: Number(json.passingPercentage || 70),
        questions: json.questions,
        startedAt: Date.now(),
      });
      try {
        sessionStorage.setItem("exam-active", "true");
      } catch {
        // ignore
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start exam");
    } finally {
      setStartingExam(false);
    }
  };

  const handleOpenMistakeBank = () => {
    try {
      sessionStorage.setItem("navo_open_mistake_bank", "true");
    } catch {
      // ignore
    }
    navigate("exams");
  };

  const handleDismissReminder = () => {
    const sid = overview?.config?.seasonId;
    if (user?.id && sid) {
      setPromptCooldown(`navo_league_deadline_reminder_${user.id}_${sid}`);
    }
    setReminderDismissed(true);
  };

  const openCertificateFor = (opts: {
    score: number;
    durationSeconds?: number | null;
    achievedAt?: string | null;
    rank?: number | null;
  }) => {
    setCertMeta(opts);
    setCertOpen(true);
  };

  const filteredCandidates = useMemo(() => {
    const all = overview?.candidates || [];
    const byTab = all.filter((c) =>
      candidateFilter === "ready" ? c.isReady : !c.isReady
    );
    const q = searchQuery.trim().toLowerCase();
    if (!q) return byTab;
    return byTab.filter((c) => c.displayName.toLowerCase().includes(q));
  }, [candidateFilter, overview?.candidates, searchQuery]);

  const totalCandidatePages = Math.max(
    1,
    Math.ceil(filteredCandidates.length / CANDIDATE_PAGE_SIZE)
  );
  const safeCandidatePage = Math.min(candidatePage, totalCandidatePages);
  const paginatedCandidates = useMemo(() => {
    const start = (safeCandidatePage - 1) * CANDIDATE_PAGE_SIZE;
    return filteredCandidates.slice(start, start + CANDIDATE_PAGE_SIZE);
  }, [filteredCandidates, safeCandidatePage]);

  if (loading && !overview) {
    return (
      <div className="min-h-[380px] flex flex-col items-center justify-center gap-3 text-slate-500">
        <Loader2 className="h-7 w-7 animate-spin text-amber-500" />
        <p className="text-sm font-medium">
          {loc("Loading Navo League...", "Turimo gufungura Navo League...", "Chargement de Navo League...")}
        </p>
      </div>
    );
  }

  // Render active exam arena when student is taking the championship exam
  if (session) {
    return (
      <LeagueExamArena
        session={session}
        questionIndex={questionIndex}
        answers={answers}
        timeLeftSec={timeLeftSec}
        submitting={submittingExam}
        onSelectAnswer={(qid, letter) => setAnswers((prev) => ({ ...prev, [qid]: letter }))}
        onJumpTo={setQuestionIndex}
        onSubmit={(auto) => void handleSubmitExam(Boolean(auto))}
        loc={loc}
      />
    );
  }

  if (!overview || overview.disabled) {
    return (
      <div className="max-w-3xl mx-auto space-y-5 py-8">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-8 text-center space-y-4">
          <Trophy className="h-10 w-10 text-amber-500/70 mx-auto" />
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {loc("No Active Navo League", "Nta Navo League Ihari Ubu", "Aucune ligue active")}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {loc(
                "Check back soon for the next championship season. You can still browse past seasons below.",
                "Garuka vuba ku irushanwa ritaha. Ushobora kureba amateka y'ibihe byashize hasi.",
                "Revenez bientôt pour la prochaine saison. Consultez les archives ci-dessous."
              )}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchOverview(true)}
            disabled={refreshing}
            className="min-h-[40px] gap-1.5"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            <span>{loc("Refresh", "Vugurura", "Actualiser")}</span>
          </Button>
        </div>
        {(overview?.archives?.length || 0) > 0 && (
          <LeagueArchivePanel archives={overview?.archives || []} loc={loc} />
        )}
      </div>
    );
  }

  const adjustedNow = nowMs + serverOffsetMs;
  const config = overview.config;
  const qualification = overview.qualification;
  const leagues = overview.leagues || [];
  const archives = overview.archives || [];
  const notices =
    config.notices && config.notices.length > 0
      ? config.notices
      : config.lastNotice
      ? [config.lastNotice]
      : [];
  const unreadNoticesCount = notices.filter((n) => !seenNoticeIds.has(n.id)).length;

  const period = getParticipationPeriodState(config, adjustedNow);
  const joinDeadline = getJoinDeadlineState(config.joinDeadlineAt, adjustedNow);
  const deletion = getDeletionWarningState(config, adjustedNow);
  const schedule = getScheduleState(config.scheduledAt, adjustedNow);

  const examCd = formatCountdown(schedule.msRemaining);
  const deleteCd = formatCountdown(deletion.msRemaining);

  const examReminder = getDeadlineReminderState(config.scheduledAt, adjustedNow);
  const joinReminder = getDeadlineReminderState(config.joinDeadlineAt, adjustedNow);
  const showDeadlineReminder =
    !reminderDismissed &&
    !deletion.pendingDeletion &&
    ((qualification.hasJoined && examReminder.withinWindow) ||
      (!qualification.hasJoined && joinReminder.withinWindow));

  const enrolledLeagueSummary = overview.enrolledSeasonId
    ? leagues.find((l) => l.seasonId === overview.enrolledSeasonId) || null
    : null;
  const isEnrolledInThis = qualification.hasJoined;
  const isEnrolledElsewhere =
    Boolean(overview.enrolledSeasonId) && overview.enrolledSeasonId !== config.seasonId;

  const myLeaderboardIndex = overview.leaderboard.findIndex(
    (entry) => entry.userId === user?.id
  );
  const myLeaderboardEntry =
    myLeaderboardIndex >= 0 ? overview.leaderboard[myLeaderboardIndex] : null;
  const myRank = myLeaderboardIndex >= 0 ? myLeaderboardIndex + 1 : null;
  const displayStudentName =
    String(user?.user_metadata?.full_name || "").trim() ||
    [user?.user_metadata?.first_name, user?.user_metadata?.last_name]
      .filter(Boolean)
      .join(" ")
      .trim() ||
    String(user?.user_metadata?.name || "").trim() ||
    user?.email?.split("@")[0] ||
    "Student";

  const canTakeExam =
    isEnrolledInThis &&
    qualification.isQualified &&
    schedule.isOpen &&
    !deletion.pendingDeletion;

  const handleJoinClick = () => {
    const targetSummary = leagues.find((l) => l.seasonId === config.seasonId) || null;
    if (isEnrolledElsewhere && targetSummary && enrolledLeagueSummary) {
      setPendingSwitchTarget(targetSummary);
      return;
    }
    void handleJoinLeague(config.seasonId, false);
  };

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-12 px-1 sm:px-0">
      {/* Multi-League Selector Strip */}
      {leagues.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {leagues.map((lg) => {
            const active = lg.seasonId === config.seasonId;
            return (
              <button
                key={lg.seasonId}
                type="button"
                onClick={() => void fetchOverview(true, lg.seasonId)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer flex items-center gap-2 max-w-full ${
                  active
                    ? lg.pendingDeletion
                      ? "bg-rose-500/15 border-rose-500/50 text-rose-600 dark:text-rose-400"
                      : "bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white"
                    : lg.pendingDeletion
                    ? "border-rose-500/35 bg-rose-500/[0.06] text-rose-600 dark:text-rose-400"
                    : "border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] text-slate-700 dark:text-slate-200 hover:border-amber-500/50"
                }`}
              >
                <span className="truncate max-w-[180px]">{lg.seasonName}</span>
                {lg.hasJoined && (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Removal Warning Banner */}
      {deletion.pendingDeletion && (
        <div className="rounded-xl border border-rose-500/50 bg-gradient-to-r from-rose-500/15 via-amber-500/10 to-transparent p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-9 h-9 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 tabular-nums">
                {loc("Scheduled Removal", "Irushanwa Rizavanwaho", "Suppression prévue")} ·{" "}
                {deleteCd.days}d {deleteCd.hours}h {deleteCd.minutes}m
              </p>
              <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-white break-words">
                {config.lastNotice?.message ||
                  loc(
                    "This league is scheduled for removal soon.",
                    "Iri rushanwa rirakurwaho vuba.",
                    "Cette ligue sera bientôt supprimée."
                  )}
              </p>
              {deletion.scheduledDeleteAt && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                  {formatKigaliDateTime(deletion.scheduledDeleteAt, true)}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 24-Hour Deadline Reminder (with 3-day skip cooldown) */}
      {showDeadlineReminder && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/[0.08] px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Timer className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <p className="text-xs sm:text-sm font-medium text-slate-900 dark:text-white truncate sm:whitespace-normal">
              {qualification.hasJoined
                ? loc(
                    `Exam starts in less than 24 hours (${formatKigaliDateTime(config.scheduledAt, true)}).`,
                    `Ikizamini kiratangira mu masaha ari munsi ya 24 (${formatKigaliDateTime(config.scheduledAt, true)}).`,
                    `L'examen commence dans moins de 24h (${formatKigaliDateTime(config.scheduledAt, true)}).`
                  )
                : loc(
                    `Join deadline closes in less than 24 hours (${formatKigaliDateTime(config.joinDeadlineAt, true)}).`,
                    `Itariki yo kwinjira irarangira mu masaha ari munsi ya 24 (${formatKigaliDateTime(config.joinDeadlineAt, true)}).`,
                    `Les inscriptions ferment dans moins de 24h (${formatKigaliDateTime(config.joinDeadlineAt, true)}).`
                  )}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleDismissReminder}
            className="min-h-[36px] min-w-[36px] p-0 shrink-0 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            aria-label={loc("Dismiss reminder for 3 days", "Bika iminsi 3", "Masquer 3 jours")}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* Focused Minimal Hero: Title, Join Deadline, Big Exam Countdown & Buttons */}
      <section
        className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${
          deletion.pendingDeletion
            ? "border-rose-500/45 bg-gradient-to-br from-rose-950/90 via-[#1f1017] to-[#0f172a] text-white"
            : "border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-white"
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          {/* Title & Join Deadline */}
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  deletion.pendingDeletion
                    ? "bg-rose-500 text-white"
                    : "bg-amber-500/15 text-amber-500"
                }`}
              >
                <Trophy className="h-5 w-5" />
              </span>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight truncate">
                {config.seasonName}
              </h1>
            </div>

            <div
              className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums ${
                deletion.pendingDeletion
                  ? "text-rose-100/80"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              {joinDeadline.hasDeadline ? (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 shrink-0" />
                  {joinDeadline.isExpired
                    ? loc("Join closed", "Kwinjira byarangiye", "Inscriptions closes")
                    : `${loc("Join by", "Kwinjira mbere ya", "Clôture")} ${formatKigaliDateTime(
                        joinDeadline.joinDeadlineAt,
                        true
                      )}`}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 shrink-0" />
                  {loc("Ends", "Birangira", "Fin")} {formatKigaliDate(period.periodEndAt, true)}
                </span>
              )}
              {schedule.hasSchedule && (
                <>
                  <span>·</span>
                  <span>{formatKigaliDateTime(schedule.scheduledAt, true)}</span>
                </>
              )}
            </div>
          </div>

          {/* Big Remaining Time Countdown */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {schedule.hasSchedule && !schedule.isOpen ? (
              <div className="flex items-center gap-2 sm:gap-3 tabular-nums">
                {[
                  { val: examCd.days, label: loc("Days", "Iminsi", "Jours") },
                  { val: examCd.hours, label: loc("Hrs", "Amasaha", "H") },
                  { val: examCd.minutes, label: loc("Min", "Iminota", "Min") },
                  { val: examCd.seconds, label: loc("Sec", "Amaseg.", "Sec") },
                ].map((unit, idx) => (
                  <div key={unit.label} className="flex items-center gap-2 sm:gap-3">
                    <div className="text-center min-w-[46px] sm:min-w-[58px]">
                      <div className="text-2xl sm:text-4xl font-black font-mono leading-none tracking-tight">
                        {unit.val}
                      </div>
                      <div
                        className={`text-[10px] font-semibold uppercase tracking-wider mt-1 ${
                          deletion.pendingDeletion
                            ? "text-rose-200/70"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      >
                        {unit.label}
                      </div>
                    </div>
                    {idx < 3 && (
                      <span
                        className={`text-xl sm:text-3xl font-bold -mt-4 ${
                          deletion.pendingDeletion
                            ? "text-rose-300/60"
                            : "text-slate-300 dark:text-slate-700"
                        }`}
                      >
                        :
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-left lg:text-right">
                <p className="text-2xl sm:text-3xl font-black tracking-tight text-emerald-500">
                  {loc("Exam Open", "Ikizamini Kirafunguye", "Examen ouvert")}
                </p>
                <p
                  className={`text-[11px] tabular-nums ${
                    deletion.pendingDeletion
                      ? "text-rose-200/80"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {config.questionCount} {loc("questions", "ibibazo", "questions")} ·{" "}
                  {config.durationMinutes} min · {config.passingPercentage}% {loc("pass", "gutsinda", "réussite")}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Action Buttons Row */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200/70 dark:border-slate-800">
          {!isEnrolledInThis ? (
            <Button
              type="button"
              disabled={joiningLeague || joinDeadline.isExpired || deletion.pendingDeletion}
              onClick={handleJoinClick}
              className="min-h-[40px] gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {joiningLeague ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              <span>
                {isEnrolledElsewhere
                  ? loc("Switch & Join", "Hindura Winjire", "Changer et rejoindre")
                  : loc("Join League", "Injira mu Irushanwa", "Rejoindre")}
              </span>
            </Button>
          ) : canTakeExam ? (
            <Button
              type="button"
              disabled={startingExam}
              onClick={() => void handleStartExam()}
              className="min-h-[40px] gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
            >
              {startingExam ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              <span>{loc("Start Exam", "Tangira Ikizamini", "Commencer l'examen")}</span>
            </Button>
          ) : (
            <Button
              type="button"
              onClick={() => navigate("courses")}
              className="min-h-[40px] gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <BookOpen className="h-4 w-4" />
              <span>{loc("Continue Courses", "Komeza Amasomo", "Continuer les cours")}</span>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchOverview(true)}
            disabled={refreshing}
            className="min-h-[40px] gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>{loc("Refresh", "Vugurura", "Actualiser")}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const next = !showNotices;
              setShowNotices(next);
              if (next) setShowArchives(false);
            }}
            className="min-h-[40px] gap-1.5"
          >
            <Bell className="h-3.5 w-3.5" />
            <span className="tabular-nums">
              {loc("Notices", "Amatangazo", "Avis")}
              {unreadNoticesCount > 0 ? ` (${unreadNoticesCount})` : ""}
            </span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const next = !showArchives;
              setShowArchives(next);
              if (next) setShowNotices(false);
            }}
            className="min-h-[40px] gap-1.5"
          >
            <Archive className="h-3.5 w-3.5" />
            <span className="tabular-nums">
              {loc("Past Seasons", "Amateka", "Archives")}
              {archives.length > 0 ? ` (${archives.length})` : ""}
            </span>
          </Button>

          {isEnrolledInThis && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowQuitDialog(true)}
              className="min-h-[40px] gap-1.5 text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10 sm:ml-auto"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{loc("Leave", "Sohoka", "Quitter")}</span>
            </Button>
          )}
        </div>
      </section>

      {/* Expandable Notices History Panel */}
      {showNotices && (
        <LeagueNoticesPanel
          notices={notices}
          seenIds={seenNoticeIds}
          onMarkAllRead={markAllNoticesRead}
          loc={loc}
        />
      )}

      {/* Expandable Past Seasons Archive Panel */}
      {showArchives && <LeagueArchivePanel archives={archives} loc={loc} />}

      {/* Latest Exam Result Banner */}
      {latestResult && (
        <div
          className={`rounded-xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            latestResult.passed
              ? "border-emerald-500/40 bg-emerald-500/10"
              : "border-rose-500/40 bg-rose-500/10"
          }`}
        >
          <div className="flex items-start gap-3">
            {latestResult.passed ? (
              <Award className="h-6 w-6 text-emerald-500 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="h-6 w-6 text-rose-500 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                {latestResult.passed
                  ? loc(
                      `Passed! ${latestResult.scorePercentage}% (${latestResult.correctAnswers}/${latestResult.totalQuestions})`,
                      `Watsinze! ${latestResult.scorePercentage}% (${latestResult.correctAnswers}/${latestResult.totalQuestions})`,
                      `Réussi ! ${latestResult.scorePercentage}% (${latestResult.correctAnswers}/${latestResult.totalQuestions})`
                    )
                  : loc(
                      `Score: ${latestResult.scorePercentage}% — Try again`,
                      `Amanota: ${latestResult.scorePercentage}% — Ongera ugerageze`,
                      `Score : ${latestResult.scorePercentage}% — Réessayez`
                    )}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                {formatDuration(latestResult.durationSeconds)} ·{" "}
                {formatKigaliDateTime(latestResult.completedAt, true)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {latestResult.passed && (
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  openCertificateFor({
                    score: latestResult.scorePercentage,
                    durationSeconds: latestResult.durationSeconds,
                    achievedAt: latestResult.completedAt,
                    rank: myRank,
                  })
                }
                className="min-h-[38px] gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
              >
                <Award className="h-4 w-4" />
                <span>{loc("Certificate", "Icyemezo", "Certificat")}</span>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setLatestResult(null)}
              className="min-h-[38px]"
            >
              {loc("Dismiss", "Funga", "Fermer")}
            </Button>
          </div>
        </div>
      )}

      {/* Qualification Progress + Warm-Up Shortcut */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {loc("Your Qualification Progress", "Iterambere Ryawe ryo Kwinjira", "Votre progression")}
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                ·{" "}
                {!qualification.hasJoined
                  ? loc("Locked until join", "Rifunze kugeza winjiye", "Verrouillé")
                  : qualification.isWinner
                  ? loc("Champion", "Uwatsinze", "Champion")
                  : qualification.isQualified
                  ? loc("Qualified", "Witeguye", "Qualifié")
                  : loc("In progress", "Uri mu rugendo", "En cours")}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {!qualification.hasJoined
                ? loc(
                    "Your progress stays locked at 0% until you join. Activity starts counting once you register.",
                    "Iterambere ryawe rifunze kuri 0% kugeza winjiye. Ibyo wakoze bizatangira kubarwa guhera igihe winjiriye.",
                    "Votre progression reste à 0% jusqu'à votre inscription."
                  )
                : config.countingMode === "after_join" && qualification.joinedAt
                ? `${loc("Counting from join:", "Bibarwa guhera winjiye:", "Depuis inscription :")} ${formatKigaliDate(
                    qualification.joinedAt,
                    true
                  )}`
                : `${loc("Period:", "Igihe:", "Période :")} ${formatKigaliDate(
                    period.periodStartAt
                  )} → ${formatKigaliDate(period.periodEndAt, true)}`}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {qualification.isWinner && myLeaderboardEntry && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  openCertificateFor({
                    score: myLeaderboardEntry.bestScore,
                    durationSeconds: myLeaderboardEntry.bestDurationSeconds,
                    achievedAt: myLeaderboardEntry.achievedAt,
                    rank: myRank,
                  })
                }
                className="min-h-[38px] gap-1.5 border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
              >
                <Award className="h-3.5 w-3.5" />
                <span>{loc("Certificate", "Icyemezo", "Certificat")}</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleOpenMistakeBank}
              className="min-h-[38px] gap-1.5"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              <span>{loc("Review Weak Topics", "Subiramo Ibikugora", "Réviser mes erreurs")}</span>
            </Button>
          </div>
        </div>

        {/* Big Readiness Bar */}
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-3xl font-black tracking-tight text-slate-900 dark:text-white">
              {qualification.readinessPercent}%
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {qualification.isQualified
                ? loc("All requirements met", "Ibisabwa byose byujujwe", "Tout est rempli")
                : !qualification.hasJoined
                ? loc("Join to unlock tracking", "Injira utangire kubarwa", "Rejoignez pour suivre")
                : loc("Keep going", "Komeza umurego", "Continuez")}
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                !qualification.hasJoined
                  ? "bg-slate-300 dark:bg-slate-700"
                  : qualification.isQualified
                  ? "bg-emerald-500"
                  : "bg-amber-500"
              }`}
              style={{ width: `${qualification.readinessPercent}%` }}
            />
          </div>
        </div>

        {/* Metric Bars */}
        <div
          className={`grid grid-cols-1 gap-4 ${
            qualification.requiredExams > 0 ? "sm:grid-cols-3" : "sm:grid-cols-2"
          }`}
        >
          {[
            {
              icon: BookOpen,
              color: "text-emerald-500",
              bar: "bg-emerald-500",
              label: loc("Courses Passed", "Amasomo Watsinze", "Cours réussis"),
              val: qualification.coursesPassed,
              req: qualification.requiredCourses,
            },
            {
              icon: Flame,
              color: "text-amber-500",
              bar: "bg-amber-500",
              label: loc("Study Days", "Iminsi Wize", "Jours d'étude"),
              val: qualification.studyDays,
              req: qualification.requiredDays,
            },
            ...(qualification.requiredExams > 0
              ? [
                  {
                    icon: FileCheck2,
                    color: "text-cyan-500",
                    bar: "bg-cyan-500",
                    label: loc("Passed Practice Exams", "Ibizamini Watsinze", "Examens réussis"),
                    val: qualification.examsPassed,
                    req: qualification.requiredExams,
                  },
                ]
              : []),
          ].map((m) => {
            const Icon = m.icon;
            const pct = Math.min(100, Math.round((m.val / Math.max(1, m.req)) * 100));
            return (
              <div key={m.label} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300 truncate">
                    <Icon className={`h-3.5 w-3.5 shrink-0 ${m.color}`} />
                    <span className="truncate">{m.label}</span>
                  </span>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                    {m.val} / {m.req}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      !qualification.hasJoined ? "bg-slate-300 dark:bg-slate-700" : m.bar
                    }`}
                    style={{ width: `${qualification.hasJoined ? pct : 0}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Candidates, Leaderboard & History Section (Responsive Flex — zero mobile word collisions) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Users className="h-4 w-4 text-amber-500 shrink-0" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                {loc("Competitors & Standings", "Abandi Bahatana", "Participants et classement")}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: "candidates",
                    label: `${loc("Candidates", "Abahatana", "Candidats")} (${
                      overview.readyCandidatesCount + overview.inProgressCandidatesCount
                    })`,
                  },
                  {
                    id: "leaderboard",
                    label: `${loc("Standings", "Urutonde", "Classement")} (${overview.leaderboard.length})`,
                  },
                  {
                    id: "history",
                    label: `${loc("History", "Amateka", "Historique")} (${overview.attempts.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPeopleTab(tab.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    peopleTab === tab.id
                      ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {peopleTab === "candidates" && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setCandidateFilter("ready")}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    candidateFilter === "ready"
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {loc("Ready", "Biteguye", "Prêts")} ({overview.readyCandidatesCount})
                </button>
                <button
                  type="button"
                  onClick={() => setCandidateFilter("studying")}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    candidateFilter === "studying"
                      ? "bg-amber-600 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {loc("Studying", "Barimo Kwiga", "En cours")} ({overview.inProgressCandidatesCount})
                </button>
              </div>

              <div className="relative flex-1 min-w-0">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={loc(
                    "Search student...",
                    "Shakisha umunyeshuri...",
                    "Rechercher un élève..."
                  )}
                  className="pl-9 h-9 text-xs"
                />
              </div>
            </div>
          )}
        </div>

        {/* Candidates Tab */}
        {peopleTab === "candidates" && (
          <>
            {paginatedCandidates.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                {candidateFilter === "ready"
                  ? loc(
                      "No qualified students yet.",
                      "Nta banyeshuri biteguye baraboneka.",
                      "Aucun élève qualifié pour le moment."
                    )
                  : loc(
                      "No matching students studying right now.",
                      "Nta banyeshuri barimo kwiga bahuye n'ishakisha.",
                      "Aucun élève correspondant."
                    )}
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {paginatedCandidates.map((cand) => (
                  <div
                    key={cand.userId}
                    className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar className="h-9 w-9 shrink-0">
                        {cand.avatarUrl && (
                          <AvatarImage src={cand.avatarUrl} alt={cand.displayName} />
                        )}
                        <AvatarFallback className="text-[11px] font-bold">
                          {cand.initials}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {cand.displayName}
                          {cand.userId === user?.id ? ` (${loc("You", "Wowe", "Vous")})` : ""}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                          {cand.coursesPassed}/{cand.requiredCourses}{" "}
                          {loc("courses", "amasomo", "cours")} · {cand.studyDays}/{cand.requiredDays}{" "}
                          {loc("days", "iminsi", "jours")}
                          {cand.requiredExams > 0
                            ? ` · ${cand.examsPassed}/${cand.requiredExams} ${loc("exams", "ibizamini", "examens")}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      {cand.isReady ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          {cand.adminUnlocked ? (
                            <Unlock className="h-3.5 w-3.5" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5" />
                          )}
                          <span>100%</span>
                        </span>
                      ) : (
                        <span className="text-xs font-bold font-mono text-amber-600 dark:text-amber-400">
                          {cand.readinessPercent}%
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {filteredCandidates.length > CANDIDATE_PAGE_SIZE && (
              <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                  {(safeCandidatePage - 1) * CANDIDATE_PAGE_SIZE + 1}–
                  {Math.min(
                    safeCandidatePage * CANDIDATE_PAGE_SIZE,
                    filteredCandidates.length
                  )}{" "}
                  / {filteredCandidates.length}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeCandidatePage <= 1}
                    onClick={() => setCandidatePage((p) => Math.max(1, p - 1))}
                    className="min-h-[36px] px-2.5 gap-1"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>{loc("Prev", "Ibanza", "Préc.")}</span>
                  </Button>
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {safeCandidatePage}/{totalCandidatePages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeCandidatePage >= totalCandidatePages}
                    onClick={() =>
                      setCandidatePage((p) => Math.min(totalCandidatePages, p + 1))
                    }
                    className="min-h-[36px] px-2.5 gap-1"
                  >
                    <span>{loc("Next", "Ikurikira", "Suiv.")}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}

        {/* Leaderboard Tab */}
        {peopleTab === "leaderboard" && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {overview.leaderboard.length === 0 ? (
              <div className="px-4 py-10 text-center space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                <Trophy className="h-7 w-7 mx-auto text-amber-500/50" />
                <p>
                  {loc(
                    "No championship scores recorded yet.",
                    "Nta manota y'irushanwa arandikwa.",
                    "Aucun score enregistré pour le moment."
                  )}
                </p>
              </div>
            ) : (
              overview.leaderboard.map((entry, idx) => {
                const rank = idx + 1;
                const isMine = entry.userId === user?.id;
                return (
                  <div
                    key={entry.id}
                    className={`px-4 sm:px-5 py-3 flex items-center justify-between gap-3 ${
                      isMine ? "bg-amber-500/[0.06]" : ""
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                          rank === 1
                            ? "bg-amber-500 text-white"
                            : rank === 2
                            ? "bg-slate-400 text-white"
                            : rank === 3
                            ? "bg-orange-700 text-white"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                        }`}
                      >
                        {rank <= 3 ? <Medal className="h-3.5 w-3.5" /> : `#${rank}`}
                      </span>
                      <Avatar className="h-8 w-8 shrink-0">
                        {entry.avatarUrl && (
                          <AvatarImage src={entry.avatarUrl} alt={entry.displayName} />
                        )}
                        <AvatarFallback className="text-[11px] font-bold">
                          {entry.initials}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{entry.displayName}</span>
                          {entry.passed && <Crown className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDuration(entry.bestDurationSeconds)} · {entry.attemptsCount}{" "}
                          {loc("run(s)", "incuro", "essai(s)")}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span className="text-sm font-bold font-mono text-slate-900 dark:text-white">
                        {entry.bestScore}%
                      </span>
                      {isMine && entry.passed && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            openCertificateFor({
                              score: entry.bestScore,
                              durationSeconds: entry.bestDurationSeconds,
                              achievedAt: entry.achievedAt,
                              rank,
                            })
                          }
                          className="min-h-[36px] px-2.5 gap-1 text-xs border-amber-500/40 text-amber-600 dark:text-amber-400"
                        >
                          <Award className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">
                            {loc("Certificate", "Icyemezo", "Certificat")}
                          </span>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Attempt History Tab */}
        {peopleTab === "history" && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {overview.attempts.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                {loc(
                  "You haven't taken this league's exam yet.",
                  "Nturakora ikizamini cy'iri rushanwa.",
                  "Vous n'avez pas encore passé cet examen."
                )}
              </div>
            ) : (
              overview.attempts.map((att) => (
                <div
                  key={att.id}
                  className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-slate-900 dark:text-white tabular-nums">
                      {att.correctAnswers}/{att.totalQuestions}{" "}
                      {loc("correct", "by'ukuri", "correct(s)")} ·{" "}
                      {formatDuration(att.durationSeconds)}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatKigaliDateTime(att.completedAt, true)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span
                      className={`text-sm font-bold font-mono ${
                        att.passed ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"
                      }`}
                    >
                      {att.scorePercentage}%
                    </span>
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {att.passed
                        ? loc("Passed", "Watsinze", "Réussi")
                        : loc("Failed", "Ntibyakunze", "Échoué")}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </section>

      {/* Timezone Footer Note */}
      <p className="text-center text-[11px] text-slate-400 dark:text-slate-500 flex items-center justify-center gap-1.5 tabular-nums">
        <Clock className="h-3 w-3" />
        <span>
          {loc(
            `All dates and deadlines are shown in ${KIGALI_TZ_LABEL}.`,
            `Amatariki n'igihe byose biri ku isaha ya ${KIGALI_TZ_LABEL}.`,
            `Toutes les dates sont affichées en ${KIGALI_TZ_LABEL}.`
          )}
        </span>
      </p>

      {/* Leave League Confirmation */}
      <AlertDialog open={showQuitDialog} onOpenChange={setShowQuitDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {loc("Leave this league?", "Sohoka muri iri rushanwa?", "Quitter cette ligue ?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {loc(
                "You can rejoin later before the join deadline. Your progress will stay locked until you rejoin.",
                "Ushobora kongera kwinjira mbere y'uko itariki yo kwinjira irangira.",
                "Vous pourrez revenir avant la clôture des inscriptions."
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={quittingLeague}>
              {loc("Cancel", "Bireke", "Annuler")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={quittingLeague}
              onClick={() => void handleQuitLeague()}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {quittingLeague ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
              ) : null}
              {loc("Leave League", "Sohoka", "Quitter")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Side-by-Side Switch League Comparison Dialog */}
      <LeagueSwitchDialog
        open={Boolean(pendingSwitchTarget)}
        onOpenChange={(open) => {
          if (!open) setPendingSwitchTarget(null);
        }}
        currentLeague={enrolledLeagueSummary}
        targetLeague={pendingSwitchTarget}
        busy={joiningLeague}
        onConfirmSwitch={() => {
          if (pendingSwitchTarget) {
            void handleJoinLeague(pendingSwitchTarget.seasonId, true);
          }
        }}
        loc={loc}
      />

      {/* Winner Certificate Modal */}
      <LeagueCertificateModal
        open={certOpen}
        onOpenChange={setCertOpen}
        studentName={displayStudentName}
        seasonName={config.seasonName}
        score={certMeta?.score ?? myLeaderboardEntry?.bestScore ?? 0}
        durationSeconds={certMeta?.durationSeconds ?? myLeaderboardEntry?.bestDurationSeconds}
        achievedAt={certMeta?.achievedAt ?? myLeaderboardEntry?.achievedAt}
        rank={certMeta?.rank ?? myRank}
        loc={loc}
      />
    </div>
  );
}
