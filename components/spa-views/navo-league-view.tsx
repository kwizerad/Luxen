"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  Flame,
  Loader2,
  Lock,
  LogOut,
  Medal,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Timer,
  Trophy,
  Unlock,
  UserPlus,
  Users,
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
import { SmartImage, preloadImages } from "@/components/smart-image";
import {
  getParticipationPeriodState,
  getScheduleState,
  type NavoLeagueAttemptResult,
  type NavoLeagueCandidatePublic,
  type NavoLeagueClientQuestion,
  type NavoLeagueConfig,
  type NavoLeagueLeaderboardEntry,
  type NavoLeaguePeriodState,
  type NavoLeagueQualification,
} from "@/lib/navo-league";

interface NavoLeagueViewProps {
  navigate: (view: string, params?: Record<string, string>) => void;
}

interface NavoLeagueOverviewResponse {
  disabled?: boolean;
  config: NavoLeagueConfig;
  period?: NavoLeaguePeriodState;
  serverNow: string;
  schedule: ReturnType<typeof getScheduleState>;
  qualification: NavoLeagueQualification;
  candidates: NavoLeagueCandidatePublic[];
  readyCandidatesCount: number;
  inProgressCandidatesCount: number;
  leaderboard: NavoLeagueLeaderboardEntry[];
  attempts: NavoLeagueAttemptResult[];
}

interface ActiveQuizSession {
  sessionId: string;
  seasonId: string;
  durationMinutes: number;
  passingPercentage: number;
  startedAt: string;
  questions: NavoLeagueClientQuestion[];
}

function formatCountdown(msRemaining: number) {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return {
    days: String(days).padStart(2, "0"),
    hours: String(hours).padStart(2, "0"),
    mins: String(mins).padStart(2, "0"),
    secs: String(secs).padStart(2, "0"),
  };
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function formatExamTimer(secondsLeft: number): string {
  const safe = Math.max(0, Math.floor(secondsLeft));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function NavoLeagueView({ navigate }: NavoLeagueViewProps) {
  const { user } = useAuth();
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = useCallback(
    (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en),
    [isRw, isFr]
  );

  const [overview, setOverview] = useState<NavoLeagueOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Candidates & Standings filters
  const [candidateTab, setCandidateTab] = useState<"ready" | "in_progress">("ready");
  const [candidateSearch, setCandidateSearch] = useState("");
  const [rightTab, setRightTab] = useState<"winners" | "attempts">("winners");

  // Active timed exam arena
  const [activeSession, setActiveSession] = useState<ActiveQuizSession | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [examStartedClientMs, setExamStartedClientMs] = useState<number>(0);
  const [examSecondsLeft, setExamSecondsLeft] = useState<number>(0);
  const [startingExam, setStartingExam] = useState(false);
  const [submittingExam, setSubmittingExam] = useState(false);
  const [joiningLeague, setJoiningLeague] = useState(false);
  const [quittingLeague, setQuittingLeague] = useState(false);
  const [quitConfirmOpen, setQuitConfirmOpen] = useState(false);
  const [latestResult, setLatestResult] = useState<NavoLeagueAttemptResult | null>(null);
  const [showBreakdown, setShowBreakdown] = useState(false);

  const externalSyncedRef = useRef(false);
  const autoSubmitTriggeredRef = useRef(false);

  const clearExamSessionFlags = useCallback(() => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("exam-active");
      sessionStorage.removeItem("waiting-chamber-active");
      window.dispatchEvent(new CustomEvent("exam-state-change"));
    }
  }, []);

  const loadOverview = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setRefreshing(true);
      try {
        // On first load, sync any browser-saved external module progress into the server ledger
        if (!externalSyncedRef.current && typeof window !== "undefined") {
          externalSyncedRef.current = true;
          try {
            const rawLessons = localStorage.getItem("luxen_external_lesson_progress");
            const rawExams = localStorage.getItem("luxen_external_module_exams");
            const completedLessons: Array<{ lessonId: string; moduleId: string }> = [];
            const passedModuleIds: string[] = [];

            if (rawLessons) {
              const parsedLessons = JSON.parse(rawLessons);
              if (parsedLessons && typeof parsedLessons === "object") {
                for (const row of Object.values<any>(parsedLessons)) {
                  if (row?.completed && row?.lesson_id && row?.module_id) {
                    completedLessons.push({
                      lessonId: String(row.lesson_id),
                      moduleId: String(row.module_id),
                    });
                  }
                }
              }
            }

            if (rawExams) {
              const parsedExams = JSON.parse(rawExams);
              if (parsedExams && typeof parsedExams === "object") {
                for (const [modId, row] of Object.entries<any>(parsedExams)) {
                  if (row?.exam_passed) {
                    passedModuleIds.push(String(modId));
                  }
                }
              }
            }

            if (completedLessons.length > 0 || passedModuleIds.length > 0) {
              const syncRes = await authFetch("/api/navo-league", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "sync_external",
                  completedLessons,
                  passedModuleIds,
                }),
              });
              const syncJson = await syncRes.json().catch(() => null);
              if (syncRes.ok && syncJson?.overview) {
                if (syncJson.overview.serverNow) {
                  setClockOffsetMs(
                    new Date(syncJson.overview.serverNow).getTime() - Date.now()
                  );
                }
                setOverview(syncJson.overview);
                return;
              }
            }
          } catch {
            // Fall through to normal GET
          }
        }

        const res = await authFetch("/api/navo-league", { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || "Failed to load Navo League");
        }
        if (json?.disabled || json?.config?.enabled === false) {
          navigate("home");
          return;
        }
        if (json?.serverNow) {
          setClockOffsetMs(new Date(json.serverNow).getTime() - Date.now());
        }
        setOverview(json);
      } catch (err) {
        console.error("Failed to fetch Navo League:", err);
        if (!opts?.silent) {
          toast.error(
            loc(
              "Ntibyakunze gufungura amakuru ya Navo League.",
              "Impossible de charger Navo League.",
              "Failed to load Navo League data."
            )
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [loc, navigate]
  );

  useEffect(() => {
    void loadOverview({ silent: true });

    const onUpdated = () => void loadOverview({ silent: true });
    window.addEventListener("navo-study-updated", onUpdated);
    window.addEventListener("navo-league-config-updated", onUpdated);
    window.addEventListener("system-config-updated", onUpdated);
    window.addEventListener("focus", onUpdated);
    return () => {
      window.removeEventListener("navo-study-updated", onUpdated);
      window.removeEventListener("navo-league-config-updated", onUpdated);
      window.removeEventListener("system-config-updated", onUpdated);
      window.removeEventListener("focus", onUpdated);
    };
  }, [loadOverview]);

  // 1-second live tick for schedule countdown and active exam timer
  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Ensure exam-active flag is cleared on unmount
  useEffect(() => {
    return () => {
      clearExamSessionFlags();
    };
  }, [clearExamSessionFlags]);

  const submitActiveExam = useCallback(
    async (isAutoTimeout = false) => {
      if (!activeSession || submittingExam) return;
      setSubmittingExam(true);
      try {
        const elapsedSec = Math.max(
          1,
          Math.round((Date.now() - examStartedClientMs) / 1000)
        );
        const res = await authFetch("/api/navo-league", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "submit",
            sessionId: activeSession.sessionId,
            answers,
            durationSeconds: elapsedSec,
          }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || "Failed to submit competition exam");
        }

        clearExamSessionFlags();
        setActiveSession(null);
        setLatestResult(json.attempt || null);
        setShowBreakdown(false);
        if (json.overview) {
          if (json.overview.serverNow) {
            setClockOffsetMs(new Date(json.overview.serverNow).getTime() - Date.now());
          }
          setOverview(json.overview);
        } else {
          void loadOverview({ silent: true });
        }

        if (isAutoTimeout) {
          toast.info(
            loc(
              "Igihe cyarangiye — ibisubizo byawe byoherejwe.",
              "Temps écoulé — vos réponses ont été soumises.",
              "Time expired — your competition exam was submitted."
            )
          );
        } else if (json.attempt?.passed) {
          toast.success(
            loc(
              "Watsinze ikizamini cya Navo League!",
              "Bravo ! Vous avez réussi l'examen Navo League !",
              "Congratulations! You passed the Navo League exam!"
            )
          );
        } else {
          toast.info(
            loc(
              "Ikizamini cyoherejwe. Reba amanota yawe hasi.",
              "Examen soumis. Consultez votre score ci-dessous.",
              "Competition exam submitted. Review your score below."
            )
          );
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to submit exam");
      } finally {
        setSubmittingExam(false);
      }
    },
    [activeSession, answers, clearExamSessionFlags, examStartedClientMs, loadOverview, loc, submittingExam]
  );

  // Update exam timer countdown
  useEffect(() => {
    if (!activeSession) return;
    const totalSec = activeSession.durationMinutes * 60;
    const elapsed = Math.floor((nowMs - examStartedClientMs) / 1000);
    const remaining = Math.max(0, totalSec - elapsed);
    setExamSecondsLeft(remaining);

    if (remaining === 0 && !autoSubmitTriggeredRef.current && !submittingExam) {
      autoSubmitTriggeredRef.current = true;
      void submitActiveExam(true);
    }
  }, [activeSession, examStartedClientMs, nowMs, submitActiveExam, submittingExam]);

  // Listen to OSWindow close attempts while an exam is running
  useEffect(() => {
    const onCloseRequest = (e: Event) => {
      if (activeSession) {
        e.preventDefault();
        toast.warning(
          loc(
            "Ohereza cyangwa usohoke mu kizamini mbere yo gufunga idirishya.",
            "Soumettez ou quittez l'examen avant de fermer la fenêtre.",
            "Submit or exit your active competition exam before closing."
          )
        );
      }
    };
    window.addEventListener("navo:window-close-request", onCloseRequest);
    return () => window.removeEventListener("navo:window-close-request", onCloseRequest);
  }, [activeSession, loc]);

  const handleStartExam = async () => {
    setStartingExam(true);
    try {
      const apiLang = isRw ? "Kinyarwanda" : isFr ? "French" : "English";
      const res = await authFetch("/api/navo-league", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start", language: apiLang }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Unable to start Navo League exam");
      }
      if (!Array.isArray(json?.questions) || json.questions.length === 0) {
        throw new Error(
          loc(
            "Nta bibazo byabonetse ubu.",
            "Aucune question disponible pour le moment.",
            "No competition questions available right now."
          )
        );
      }

      autoSubmitTriggeredRef.current = false;
      setLatestResult(null);
      setAnswers({});
      setCurrentIdx(0);
      setExamStartedClientMs(Date.now());
      setExamSecondsLeft((json.durationMinutes || 20) * 60);
      preloadImages(
        json.questions
          .map((item: NavoLeagueClientQuestion) => item.image_url)
          .filter((u: unknown): u is string => typeof u === "string" && u.length > 0)
      );

      setActiveSession({
        sessionId: json.sessionId,
        seasonId: json.seasonId,
        durationMinutes: json.durationMinutes,
        passingPercentage: json.passingPercentage,
        startedAt: json.startedAt,
        questions: json.questions,
      });

      if (typeof window !== "undefined") {
        sessionStorage.setItem("exam-active", "true");
        window.dispatchEvent(new CustomEvent("exam-state-change"));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to start competition exam");
    } finally {
      setStartingExam(false);
    }
  };

  const handleExitExamWithoutSubmit = () => {
    clearExamSessionFlags();
    setActiveSession(null);
    setAnswers({});
    setCurrentIdx(0);
  };

  const handleJoinLeague = async () => {
    setJoiningLeague(true);
    try {
      const res = await authFetch("/api/navo-league", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "join" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Unable to join Navo League");
      }
      if (json?.overview) {
        if (json.overview.serverNow) {
          setClockOffsetMs(new Date(json.overview.serverNow).getTime() - Date.now());
        }
        setOverview(json.overview);
      } else {
        await loadOverview({ silent: true });
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
      }
      toast.success(
        loc(
          "Winjiye muri Navo League! Ibisabwa bibarwa guhera ku itangira ry'uku kwezi.",
          "Vous avez rejoint Navo League ! Vos progrès depuis le début du mois comptent.",
          "Joined Navo League! Your progress from the start of the month counts."
        )
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to join Navo League");
    } finally {
      setJoiningLeague(false);
    }
  };

  const handleQuitLeague = async () => {
    setQuittingLeague(true);
    try {
      const res = await authFetch("/api/navo-league", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "quit" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Unable to quit Navo League");
      }
      setQuitConfirmOpen(false);
      if (json?.overview) {
        if (json.overview.serverNow) {
          setClockOffsetMs(new Date(json.overview.serverNow).getTime() - Date.now());
        }
        setOverview(json.overview);
      } else {
        await loadOverview({ silent: true });
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
      }
      toast.info(
        loc(
          "Wasohotse muri Navo League. Ushobora kongera kwinjira igihe icyo ari cyo cyose.",
          "Vous avez quitté Navo League. Vous pouvez rejoindre à nouveau quand vous voulez.",
          "You quit Navo League. You can rejoin whenever you want."
        )
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to quit Navo League");
    } finally {
      setQuittingLeague(false);
    }
  };

  const adjustedNowMs = nowMs + clockOffsetMs;
  const liveSchedule = useMemo(
    () => getScheduleState(overview?.config?.scheduledAt, adjustedNowMs),
    [overview?.config?.scheduledAt, adjustedNowMs]
  );
  const livePeriod = useMemo(
    () =>
      overview?.config
        ? getParticipationPeriodState(overview.config, adjustedNowMs)
        : overview?.period || null,
    [overview?.config, overview?.period, adjustedNowMs]
  );

  const countdown = useMemo(
    () => formatCountdown(liveSchedule.msRemaining),
    [liveSchedule.msRemaining]
  );

  const filteredCandidates = useMemo(() => {
    const list = overview?.candidates || [];
    const byTab = list.filter((c) =>
      candidateTab === "ready" ? c.isReady : !c.isReady
    );
    const q = candidateSearch.trim().toLowerCase();
    if (!q) return byTab;
    return byTab.filter((c) => c.displayName.toLowerCase().includes(q));
  }, [overview?.candidates, candidateTab, candidateSearch]);

  if (loading && !overview) {
    return (
      <div className="p-6 sm:p-8 flex flex-col items-center justify-center min-h-[380px] gap-3 text-muted-foreground">
        <Loader2 className="h-7 w-7 animate-spin text-amber-500" />
        <p className="text-sm font-medium">
          {loc("Harimo gutegurwa Navo League...", "Chargement de Navo League...", "Loading Navo League...")}
        </p>
      </div>
    );
  }

  // Active Timed Competition Exam View
  if (activeSession) {
    const q = activeSession.questions[currentIdx];
    const answeredCount = Object.keys(answers).length;
    const totalQ = activeSession.questions.length;
    const isLowTime = examSecondsLeft <= 60;

    return (
      <div className="flex-1 flex flex-col h-full bg-background">
        {/* Sticky Arena Topbar */}
        <div className="sticky top-0 z-20 border-b border-border/70 bg-card/95 backdrop-blur-md px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
              <Trophy className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground truncate">
                {overview?.config.seasonName || "Navo League Championship"}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {loc("Ikibazo", "Question", "Question")} {currentIdx + 1} / {totalQ} ·{" "}
                {answeredCount} {loc("byasubijwe", "répondu(s)", "answered")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div
              className={`px-3 py-1.5 rounded-xl border font-mono text-sm font-bold flex items-center gap-1.5 tabular-nums ${
                isLowTime
                  ? "bg-rose-500/10 border-rose-500/40 text-rose-600 dark:text-rose-400"
                  : "bg-muted/60 border-border text-foreground"
              }`}
            >
              <Timer className="h-4 w-4" />
              <span>{formatExamTimer(examSecondsLeft)}</span>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={handleExitExamWithoutSubmit}
              disabled={submittingExam}
            >
              {loc("Sohoka", "Quitter", "Exit")}
            </Button>

            <Button
              size="sm"
              onClick={() => void submitActiveExam(false)}
              disabled={submittingExam}
              className="bg-amber-600 hover:bg-amber-700 text-white gap-1.5"
            >
              {submittingExam ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              <span>{loc("Ohereza", "Soumettre", "Submit Exam")}</span>
            </Button>
          </div>
        </div>

        {/* Arena Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-4xl w-full mx-auto space-y-6">
            <div className="flex flex-wrap gap-1.5">
            {activeSession.questions.map((item, idx) => {
              const isCurrent = idx === currentIdx;
              const isAnswered = Boolean(answers[item.id]);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCurrentIdx(idx)}
                  className={`w-8 h-8 rounded-lg text-xs font-semibold tabular-nums transition-all cursor-pointer border ${
                    isCurrent
                      ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                      : isAnswered
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/40"
                      : "bg-card text-muted-foreground border-border hover:border-primary/40"
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          {/* Current Question */}
          {q && (
            <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 space-y-5 shadow-sm">
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 tabular-nums">
                  {loc("Ikibazo cya", "Question", "Question")} {currentIdx + 1} / {totalQ}
                </p>
                <h2 className="text-base sm:text-lg font-bold text-foreground leading-snug">
                  {q.question}
                </h2>
                {q.image_url && (
                  <div className="rounded-xl overflow-hidden border border-border bg-muted/30 max-w-md p-2">
                    <SmartImage
                      src={q.image_url}
                      alt={`Question ${currentIdx + 1}`}
                      priority
                      className="w-full max-h-60 mx-auto"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                {(
                  [
                    { key: "A", text: q.option_a },
                    { key: "B", text: q.option_b },
                    { key: "C", text: q.option_c },
                    { key: "D", text: q.option_d },
                  ] as const
                ).map((opt) => {
                  const selected = answers[q.id] === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: opt.key,
                        }))
                      }
                      className={`w-full text-left p-3.5 sm:p-4 rounded-xl border transition-all flex items-start gap-3 cursor-pointer ${
                        selected
                          ? "border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/40"
                          : "border-border bg-background hover:bg-muted/40"
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 ${
                          selected
                            ? "bg-amber-500 text-white"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {opt.key}
                      </span>
                      <span className="text-sm font-medium text-foreground pt-0.5 leading-relaxed">
                        {opt.text}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-border/60">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  disabled={currentIdx === 0}
                  className="gap-1.5"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>{loc("Ikibanjirije", "Précédent", "Previous")}</span>
                </Button>

                {currentIdx < totalQ - 1 ? (
                  <Button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(totalQ - 1, i + 1))}
                    className="gap-1.5"
                  >
                    <span>{loc("Ikibazo Gikurikira", "Suivant", "Next Question")}</span>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => void submitActiveExam(false)}
                    disabled={submittingExam}
                    className="bg-amber-600 hover:bg-amber-700 text-white gap-1.5"
                  >
                    {submittingExam ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    <span>{loc("Soza & Ohereza", "Terminer & Soumettre", "Finish & Submit")}</span>
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const config = overview?.config;
  const qual = overview?.qualification;
  const leaderboard = overview?.leaderboard || [];
  const attempts = overview?.attempts || [];

  const isPaused = config ? !config.enabled : false;
  const isPeriodEnded = Boolean(livePeriod?.isEnded);
  const hasJoined = Boolean(qual?.hasJoined);
  const canEnterExam = Boolean(
    config?.enabled &&
      !isPeriodEnded &&
      hasJoined &&
      qual?.isQualified &&
      (!liveSchedule.hasSchedule || liveSchedule.isOpen)
  );

  const myCoursePct = qual
    ? Math.min(100, Math.round((qual.coursesPassed / Math.max(1, qual.requiredCourses)) * 100))
    : 0;
  const myDaysPct = qual
    ? Math.min(100, Math.round((qual.studyDays / Math.max(1, qual.requiredDays)) * 100))
    : 0;

  const readinessPct = Math.max(0, Math.min(100, qual?.readinessPercent ?? 0));
  const radialSweepDeg = hasJoined ? Math.round((readinessPct / 100) * 360) : 0;

  if (overview?.disabled || config?.enabled === false) {
    return null;
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col divide-y divide-border/70 dark:divide-white/10">
      {/* 1. Championship Command Header Strip (No heavy bordered box) */}
      <div className="px-4 sm:px-6 py-4 sm:py-5 bg-gradient-to-r from-amber-500/[0.08] via-transparent to-transparent flex flex-col lg:flex-row lg:items-center justify-between gap-4 shrink-0">
        <div className="flex items-start gap-3.5 min-w-0">
          {/* iPhone-style radial download progress emblem */}
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shrink-0 relative overflow-hidden shadow-md">
            <Trophy className="h-6 w-6" />
            {(!hasJoined || (!qual?.isQualified && readinessPct < 100)) && (
              <div
                aria-hidden="true"
                className="absolute inset-0 flex items-center justify-center"
                style={{
                  background: `conic-gradient(from 0deg, transparent 0deg ${radialSweepDeg}deg, rgba(9, 9, 11, 0.72) ${radialSweepDeg}deg 360deg)`,
                }}
              />
            )}
          </div>

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h1 className="text-base sm:text-lg font-bold text-foreground tracking-tight">
                {config?.seasonName || "Navo League Championship"}
              </h1>
              <span className="text-muted-foreground/50 text-xs" aria-hidden="true">·</span>
              <span
                className={`text-xs font-semibold ${
                  isPaused || isPeriodEnded
                    ? "text-rose-600 dark:text-rose-400"
                    : !hasJoined
                    ? "text-muted-foreground"
                    : liveSchedule.hasSchedule && !liveSchedule.isOpen
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {isPaused
                  ? loc("Byahagaritswe", "En pause", "Paused")
                  : isPeriodEnded
                  ? loc("Kwitabira Byararangiye", "Participation Terminée", "Participation Ended")
                  : !hasJoined
                  ? loc("Ntabwo Urinjira", "Non inscrit", "Not Joined")
                  : liveSchedule.hasSchedule && !liveSchedule.isOpen
                  ? loc("Igihe kirimo kubarwa", "Compte à rebours", "Countdown Active")
                  : loc("Irushanwa Rirafunguye", "Compétition Ouverte", "Competition Open")}
              </span>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">
              {config?.customMessage?.trim()
                ? config.customMessage.trim()
                : loc(
                    `Irushanwa ry'abanyeshuri batsinze nibura amasomo ${qual?.requiredCourses ?? 6} kandi bize nibura iminsi ${qual?.requiredDays ?? 6}. Amasomo adafite ikizamini abarwa iyo urangije ibyigwa byayo.`,
                    `Compétition ouverte aux étudiants ayant réussi au moins ${qual?.requiredCourses ?? 6} cours et étudié au moins ${qual?.requiredDays ?? 6} jours. Les cours sans examen comptent une fois terminés.`,
                    `Qualify by passing at least ${qual?.requiredCourses ?? 6} courses and studying ${qual?.requiredDays ?? 6} days (courses without exams auto-pass once lessons finish).`
                  )}
            </p>

            {/* Qualification Period & Countdown / Exam Specification */}
            {livePeriod && (
              <div className="pt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                <Calendar className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                <span>
                  {livePeriod.qualificationMonths === 1
                    ? loc("Igihe cy'ukwezi 1", "Fenêtre de 1 mois", "1-month period")
                    : loc(
                        `Igihe cy'amezi ${livePeriod.qualificationMonths}`,
                        `Fenêtre de ${livePeriod.qualificationMonths} mois`,
                        `${livePeriod.qualificationMonths}-month period`
                      )}{" "}
                  ·{" "}
                  {isPeriodEnded
                    ? `${loc("Byarangiye ku wa", "Terminé le", "Ended on")} ${new Date(
                        livePeriod.periodEndAt
                      ).toLocaleDateString()}`
                    : `${loc("Birangira ku wa", "Se termine le", "Ends on")} ${new Date(
                        livePeriod.periodEndAt
                      ).toLocaleDateString()}`}
                </span>
              </div>
            )}

            {isPeriodEnded ? (
              <div className="pt-0.5 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 font-medium">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {loc(
                    "Igihe cy'amezi y'iki cyiciro cyarangiye; kwitabira byarahagaritswe.",
                    "La période de participation de ce cycle est terminée.",
                    "The participation period for this cycle has ended."
                  )}
                </span>
              </div>
            ) : !isPaused && liveSchedule.hasSchedule && !liveSchedule.isOpen ? (
              <div className="pt-1 flex flex-wrap items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-semibold">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>{loc("Itangira mu", "Début dans", "Starts in")}</span>
                </span>
                <div className="inline-flex items-center gap-1.5 font-mono font-bold text-foreground tabular-nums">
                  <span>{countdown.days}d</span>
                  <span className="text-muted-foreground">:</span>
                  <span>{countdown.hours}h</span>
                  <span className="text-muted-foreground">:</span>
                  <span>{countdown.mins}m</span>
                  <span className="text-muted-foreground">:</span>
                  <span>{countdown.secs}s</span>
                </div>
                {liveSchedule.scheduledAt && (
                  <span className="text-[11px] text-muted-foreground">
                    · {new Date(liveSchedule.scheduledAt).toLocaleString()}
                  </span>
                )}
              </div>
            ) : !isPaused ? (
              <div className="pt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                <Timer className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span>
                  {config?.questionCount ?? 20} {loc("ibibazo", "questions", "questions")} ·{" "}
                  {config?.durationMinutes ?? 20} {loc("iminota", "minutes", "minutes")} ·{" "}
                  {loc("Amanota asabwa", "Note de passage", "Pass mark")}:{" "}
                  {config?.passingPercentage ?? 70}%
                </span>
              </div>
            ) : (
              <div className="pt-0.5 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 font-medium">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {loc(
                    "Navo League yabaye ihagaritswe n'ubuyobozi.",
                    "La ligue est mise en pause par l'administrateur.",
                    "Navo League is currently paused by Admin."
                  )}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right Primary Action & Refresh */}
        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start lg:self-center">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadOverview()}
            disabled={refreshing}
            className="h-9 rounded-lg gap-1.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>{loc("Vugurura", "Actualiser", "Refresh")}</span>
          </Button>

          {isPeriodEnded ? (
            <Button type="button" variant="outline" disabled className="h-9 px-3.5 rounded-lg gap-1.5 text-xs">
              <Lock className="h-3.5 w-3.5" />
              <span>{loc("Byararangiye", "Terminé", "Period Ended")}</span>
            </Button>
          ) : !hasJoined ? (
            <Button
              type="button"
              onClick={handleJoinLeague}
              disabled={joiningLeague || isPaused}
              className="h-9 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white gap-1.5 text-xs font-semibold"
            >
              {joiningLeague ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <UserPlus className="h-3.5 w-3.5" />
              )}
              <span>{loc("Injira muri Navo League", "Rejoindre Navo League", "Join Navo League")}</span>
            </Button>
          ) : (
            <>
              {canEnterExam ? (
                <Button
                  type="button"
                  onClick={handleStartExam}
                  disabled={startingExam}
                  className="h-9 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white gap-1.5 text-xs font-semibold"
                >
                  {startingExam ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5 fill-current" />
                  )}
                  <span>
                    {qual && qual.attemptsCount > 0
                      ? loc("Subiramo Ikizamini", "Repasser", "Retake Exam")
                      : loc("Injira mu Kizamini", "Entrer", "Enter Exam")}
                  </span>
                </Button>
              ) : !qual?.isQualified ? (
                <Button
                  type="button"
                  onClick={() => navigate("course")}
                  className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 text-xs font-semibold"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>{loc("Komeza Amasomo", "Aller aux cours", "Go to Courses")}</span>
                </Button>
              ) : (
                <Button type="button" variant="outline" disabled className="h-9 px-3.5 rounded-lg gap-1.5 text-xs">
                  <Clock className="h-3.5 w-3.5" />
                  <span>
                    {isPaused
                      ? loc("Birahagaritswe", "En pause", "Paused")
                      : loc("Tegereza Igihe", "En attente", "Waiting Start")}
                  </span>
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setQuitConfirmOpen(true)}
                disabled={quittingLeague}
                className="h-9 px-3 rounded-lg gap-1.5 text-xs text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{loc("Sohoka", "Quitter", "Quit")}</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {/* 2. Latest Competition Attempt Banner (When submitted) */}
      {latestResult && (
        <div
          className={`px-4 sm:px-6 py-4 space-y-3 shrink-0 ${
            latestResult.passed
              ? "bg-emerald-500/[0.06]"
              : "bg-rose-500/[0.06]"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  latestResult.passed
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                }`}
              >
                {latestResult.passed ? (
                  <Award className="h-5 w-5" />
                ) : (
                  <XCircle className="h-5 w-5" />
                )}
              </div>
              <div>
                <h2 className="text-sm font-bold text-foreground">
                  {latestResult.passed
                    ? loc("Watsinze Navo League!", "Félicitations — Réussi !", "Competition Exam Passed!")
                    : loc("Ntugacike intege — Ongera ugerageze", "Non réussi — Réessayez", "Not Passed Yet — Try Again")}
                </h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {latestResult.correctAnswers} / {latestResult.totalQuestions}{" "}
                  {loc("ibisubizo byiza", "bonnes réponses", "correct")} ·{" "}
                  {latestResult.scorePercentage}% · {formatDuration(latestResult.durationSeconds)}
                </p>
              </div>
            </div>

            {latestResult.breakdown && latestResult.breakdown.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowBreakdown((v) => !v)}
                className="h-8 text-xs self-start sm:self-center"
              >
                {showBreakdown
                  ? loc("Hisha Ibisubizo", "Masquer la correction", "Hide Answer Review")
                  : loc("Reba Ibisubizo", "Voir la correction", "Review Answers")}
              </Button>
            )}
          </div>

          {showBreakdown && latestResult.breakdown && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-border/50">
              {latestResult.breakdown.map((item, idx) => (
                <div
                  key={`${item.questionId}-${idx}`}
                  className={`p-3 rounded-xl border text-xs space-y-1 bg-background/70 ${
                    item.isCorrect ? "border-emerald-500/30" : "border-rose-500/30"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      {idx + 1}. {item.question}
                    </span>
                    {item.isCorrect ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    ) : (
                      <XCircle className="h-4 w-4 text-rose-500 shrink-0" />
                    )}
                  </div>
                  <p className="text-muted-foreground">
                    {loc("Igisubizo cyawe", "Votre réponse", "Your answer")}:{" "}
                    <strong className="text-foreground">{item.selectedAnswer || "—"}</strong> ·{" "}
                    {loc("Igisubizo cy'ukuri", "Bonne réponse", "Correct")}:{" "}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {item.correctAnswer}
                    </strong>
                  </p>
                  {item.explanation && (
                    <p className="text-muted-foreground leading-relaxed">{item.explanation}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. Student Qualification Progress & Opt-In Membership Strip */}
      {qual && (
        <div className="px-4 sm:px-6 py-4 bg-muted/20 dark:bg-white/[0.015] space-y-3.5 shrink-0">
          {!hasJoined ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-border/60 dark:border-white/10">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <h2 className="text-sm font-bold text-foreground">
                    {loc(
                      "Injira mbere yo kwemererwa gukora ikizamini",
                      "Rejoignez d'abord pour vous qualifier",
                      "Join Navo League Before Qualifying"
                    )}
                  </h2>
                  <span className="text-muted-foreground/50 text-xs" aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                    <Lock className="h-3.5 w-3.5" />
                    {loc("Birasaba kwinjira", "Inscription requise", "Join Required")}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {qual.requirementsMet
                    ? loc(
                        `Ugeze ku bisabwa byose guhera ku itangira ry'ukwezi (${livePeriod ? new Date(livePeriod.periodStartAt).toLocaleDateString() : ""}). Injira muri Navo League kugira ngo wemererwe gukora ikizamini — kandi ushobora gusohoka igihe icyo ari cyo cyose.`,
                        `Vos progrès depuis le début du mois (${livePeriod ? new Date(livePeriod.periodStartAt).toLocaleDateString() : ""}) remplissent déjà les critères. Rejoignez Navo League pour être qualifié — vous pouvez quitter quand vous voulez.`,
                        `Your progress from the start of the month (${livePeriod ? new Date(livePeriod.periodStartAt).toLocaleDateString() : ""}) already meets the requirements. Join Navo League to qualify — and you can quit whenever you want.`
                      )
                    : loc(
                        `Uhitamo kwinjira cyangwa kutinjira. Mbere yo kwemererwa ugomba kubanza kwinjira, kandi ushobora gusohoka igihe icyo ari cyo cyose. Amasomo n'iminsi wize bibarwa guhera ku itangira ry'ukwezi (${livePeriod ? new Date(livePeriod.periodStartAt).toLocaleDateString() : ""}).`,
                        `Vous pouvez choisir de participer ou non. Avant d'être qualifié, vous devez rejoindre la ligue, et vous pouvez quitter à tout moment. Vos cours et jours d'étude comptent depuis le début du mois (${livePeriod ? new Date(livePeriod.periodStartAt).toLocaleDateString() : ""}).`,
                        `You can choose to join or not. Before getting qualified you must join Navo League, and you can quit whenever you want. Required courses and study days are counted from the start of the month (${livePeriod ? new Date(livePeriod.periodStartAt).toLocaleDateString() : ""}).`
                      )}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigate("home")}
                  className="h-8 text-xs"
                >
                  {loc("Oya Ubu", "Pas maintenant", "Not Now")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleJoinLeague}
                  disabled={joiningLeague || isPaused || isPeriodEnded}
                  className="h-8 bg-amber-600 hover:bg-amber-700 text-white gap-1.5 text-xs font-semibold"
                >
                  {joiningLeague ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <UserPlus className="h-3.5 w-3.5" />
                  )}
                  <span>{loc("Injira", "Rejoindre", "Join Now")}</span>
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="text-sm font-bold text-foreground">
                  {loc("Iterambere Ryawe ryo Kwinjira", "Votre Progression de Qualification", "Your Qualification Progress")}
                </h2>
                <span className="text-muted-foreground/50 text-xs" aria-hidden="true">·</span>
                {qual.adminUnlocked ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <Unlock className="h-3.5 w-3.5" />
                    {loc("Byafunguwe n'Ubuyobozi", "Débloqué par l'admin", "Unlocked by Admin")}
                  </span>
                ) : qual.autoQualified ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {loc("Wujuje Ibisabwa", "Qualifié", "Qualified")}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                    <Flame className="h-3.5 w-3.5" />
                    {loc("Uri mu rugendo", "En progression", "In Progress")}
                  </span>
                )}
              </div>

              <div className="flex items-baseline gap-2 shrink-0">
                <span className="text-lg font-bold font-mono text-foreground tabular-nums">
                  {qual.readinessPercent}%
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {qual.bestScore !== null
                    ? `${loc("Amanota meza", "Meilleur score", "Best score")}: ${qual.bestScore}%`
                    : livePeriod
                    ? `${loc("Kuva ku wa", "Depuis le", "Counted from")} ${new Date(
                        livePeriod.periodStartAt
                      ).toLocaleDateString()}`
                    : loc("Icyegeranyo rusange", "Préparation", "Overall readiness")}
                </span>
              </div>
            </div>
          )}

          {/* Primary Student Progress Bar */}
          <div className="h-2.5 w-full rounded-full bg-muted dark:bg-white/10 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                qual.isQualified
                  ? "bg-gradient-to-r from-emerald-500 to-teal-500"
                  : "bg-gradient-to-r from-amber-500 to-orange-500"
              }`}
              style={{ width: `${qual.readinessPercent}%` }}
            />
          </div>

          {/* Inline Courses & Learning Days Meters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 sm:divide-x divide-border/60 dark:divide-white/10">
            <div className="space-y-1.5 sm:pr-4">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                  <BookOpen className="h-3.5 w-3.5 text-emerald-500" />
                  <span>{loc("Amasomo Watsinze (uku kwezi)", "Cours Réussis (ce mois)", "Courses Passed (from month start)")}</span>
                </span>
                <span className="font-mono font-bold tabular-nums text-foreground">
                  {qual.coursesPassed} / {qual.requiredCourses}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-muted dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                  style={{ width: `${myCoursePct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5 sm:pl-4">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                  <Calendar className="h-3.5 w-3.5 text-amber-500" />
                  <span>{loc("Iminsi Wize (uku kwezi)", "Jours d'Étude (ce mois)", "Learning Days (from month start)")}</span>
                </span>
                <span className="font-mono font-bold tabular-nums text-foreground">
                  {qual.studyDays} / {qual.requiredDays}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-muted dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-amber-500 transition-all duration-500"
                  style={{ width: `${myDaysPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. Split Arena Workspace: Candidates Readiness (Left) + Standings & Runs (Right) */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border/70 dark:divide-white/10">
        {/* Left Pane: Candidates Progress & Ready for Exam */}
        <section className="lg:col-span-7 flex flex-col min-h-0">
          <div className="px-4 sm:px-5 py-3 border-b border-border/60 dark:border-white/10 space-y-2.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-bold text-foreground">
                  {loc(
                    "Abandi Bahatanira Irushanwa",
                    "Progression des Candidats",
                    "Candidates Progress & Readiness"
                  )}
                </h3>
              </div>

              <div className="inline-flex rounded-lg bg-muted/70 dark:bg-white/[0.06] p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setCandidateTab("ready")}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer tabular-nums ${
                    candidateTab === "ready"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {loc("Biteguye", "Prêts", "Ready for Exam")} ({overview?.readyCandidatesCount ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setCandidateTab("in_progress")}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer tabular-nums ${
                    candidateTab === "in_progress"
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {loc("Barimo Kwiga", "En cours", "In Progress")} (
                  {overview?.inProgressCandidatesCount ?? 0})
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={candidateSearch}
                onChange={(e) => setCandidateSearch(e.target.value)}
                placeholder={loc(
                  "Shakisha umunyeshuri...",
                  "Rechercher un candidat...",
                  "Search candidates..."
                )}
                className="pl-8 h-8 rounded-lg text-xs"
              />
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/50 dark:divide-white/8 max-h-[380px] lg:max-h-none">
            {filteredCandidates.length > 0 ? (
              filteredCandidates.map((cand) => {
                const isMe = cand.userId === user?.id;
                return (
                  <div
                    key={cand.userId}
                    className={`px-4 sm:px-5 py-3 flex items-center gap-3 ${
                      isMe ? "bg-emerald-500/[0.06]" : "hover:bg-muted/30"
                    }`}
                  >
                    <Avatar className="h-8 w-8 shrink-0">
                      {cand.avatarUrl && <AvatarImage src={cand.avatarUrl} alt={cand.displayName} />}
                      <AvatarFallback className="text-[11px] font-bold">
                        {cand.initials}
                      </AvatarFallback>
                    </Avatar>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs sm:text-sm font-semibold text-foreground truncate">
                            {cand.displayName}
                          </span>
                          {isMe && (
                            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                              ({loc("Wowe", "Vous", "You")})
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-mono font-bold tabular-nums text-foreground shrink-0">
                          {cand.readinessPercent}%
                        </span>
                      </div>

                      <div className="h-1.5 rounded-full bg-muted dark:bg-white/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            cand.isReady ? "bg-emerald-500" : "bg-amber-500"
                          }`}
                          style={{ width: `${cand.readinessPercent}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                        <span>
                          {cand.coursesPassed}/{cand.requiredCourses}{" "}
                          {loc("amasomo", "cours", "courses")} · {cand.studyDays}/{cand.requiredDays}{" "}
                          {loc("iminsi", "jours", "days")}
                        </span>
                        <span
                          className={
                            cand.isReady
                              ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                              : "text-amber-600 dark:text-amber-400 font-medium"
                          }
                        >
                          {cand.isReady
                            ? loc("Yiteguye", "Prêt", "Ready")
                            : loc("Arimo kwiga", "En progression", "Studying")}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-10 text-center text-xs text-muted-foreground">
                {candidateTab === "ready"
                  ? loc(
                      "Nta munyeshuri uragera ku rwego rwo gukora ikizamini muri iki gihe.",
                      "Aucun candidat n'est encore prêt pour l'examen.",
                      "No candidates have reached Ready status yet."
                    )
                  : loc(
                      "Nta banyeshuri bari mu myiteguro babonetse.",
                      "Aucun candidat en progression trouvé.",
                      "No in-progress candidates found."
                    )}
              </div>
            )}
          </div>
        </section>

        {/* Right Pane: Winners Standings & My Attempts */}
        <section className="lg:col-span-5 flex flex-col min-h-0">
          <div className="px-4 sm:px-5 py-3 border-b border-border/60 dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Crown className="h-4 w-4 text-amber-500 shrink-0" />
              <h3 className="text-sm font-bold text-foreground truncate">
                {rightTab === "winners"
                  ? loc("Abatsinze & Urutonde", "Gagnants & Classement", "Winners & Standings")
                  : loc("Ibyo Nakoze", "Mes Tentatives", "My Attempts")}
              </h3>
            </div>

            <div className="inline-flex rounded-lg bg-muted/70 dark:bg-white/[0.06] p-0.5 text-xs font-semibold shrink-0">
              <button
                type="button"
                onClick={() => setRightTab("winners")}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer tabular-nums ${
                  rightTab === "winners"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {loc("Urutonde", "Classement", "Standings")} ({leaderboard.length})
              </button>
              <button
                type="button"
                onClick={() => setRightTab("attempts")}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer tabular-nums ${
                  rightTab === "attempts"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {loc("Amateka", "Historique", "My Runs")} ({attempts.length})
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-border/50 dark:divide-white/8 max-h-[380px] lg:max-h-none">
            {rightTab === "winners" ? (
              leaderboard.length > 0 ? (
                leaderboard.map((entry, idx) => {
                  const rank = idx + 1;
                  const isMe = entry.userId === user?.id;
                  return (
                    <div
                      key={entry.id}
                      className={`px-4 sm:px-5 py-3 flex items-center justify-between gap-3 ${
                        isMe ? "bg-amber-500/[0.06]" : "hover:bg-muted/30"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                            rank === 1
                              ? "bg-amber-500 text-white"
                              : rank === 2
                              ? "bg-slate-400 text-white"
                              : rank === 3
                              ? "bg-orange-700 text-white"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {rank <= 3 ? <Medal className="h-3.5 w-3.5" /> : `#${rank}`}
                        </div>

                        <Avatar className="h-8 w-8 shrink-0">
                          {entry.avatarUrl && (
                            <AvatarImage src={entry.avatarUrl} alt={entry.displayName} />
                          )}
                          <AvatarFallback className="text-[11px] font-bold">
                            {entry.initials}
                          </AvatarFallback>
                        </Avatar>

                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-semibold text-foreground truncate">
                            {entry.displayName}
                            {isMe && (
                              <span className="ml-1.5 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                ({loc("Wowe", "Vous", "You")})
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            {formatDuration(entry.bestDurationSeconds)} · {entry.attemptsCount}{" "}
                            {loc("inshuro", "essai(s)", "attempt(s)")}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-sm font-bold font-mono tabular-nums text-foreground">
                          {entry.bestScore}%
                        </div>
                        <div
                          className={`text-[10px] font-semibold ${
                            entry.passed
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-muted-foreground"
                          }`}
                        >
                          {entry.passed
                            ? loc("Uwatsinze", "Gagnant", "Winner")
                            : loc("Yitabiriye", "Classé", "Ranked")}
                        </div>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="p-10 text-center space-y-2 text-xs text-muted-foreground">
                  <Trophy className="h-7 w-7 mx-auto text-amber-500/60" />
                  <p>
                    {loc(
                      "Nta watsinze uraboneka muri iki cyiciro. Ba uwa mbere!",
                      "Aucun classement encore enregistré pour cette saison.",
                      "No competition scores recorded yet this season."
                    )}
                  </p>
                </div>
              )
            ) : attempts.length > 0 ? (
              attempts.map((att) => (
                <div
                  key={att.id}
                  className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-muted/30"
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-foreground tabular-nums">
                      {att.correctAnswers} / {att.totalQuestions}{" "}
                      {loc("byiza", "justes", "correct")} · {formatDuration(att.durationSeconds)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(att.completedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold font-mono tabular-nums text-foreground">
                      {att.scorePercentage}%
                    </div>
                    <div
                      className={`text-[10px] font-semibold ${
                        att.passed
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {att.passed
                        ? loc("Yatsinze", "Réussi", "Passed")
                        : loc("Yatsinzwe", "Échoué", "Failed")}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="p-10 text-center text-xs text-muted-foreground">
                {loc(
                  "Nta kizamini cya Navo League urakora muri iki cyiciro.",
                  "Vous n'avez pas encore passé d'examen cette saison.",
                  "You haven't attempted the competition exam yet this season."
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Quit Navo League Confirmation Dialog */}
      <AlertDialog open={quitConfirmOpen} onOpenChange={setQuitConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {loc(
                "Gusohoka muri Navo League?",
                "Quitter Navo League ?",
                "Quit Navo League?"
              )}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {loc(
                "Nusohoka, ntuzaba ukibarwa mu bahatanira Navo League cyangwa ngo winjire mu kizamini. Ushobora kongera kwinjira igihe icyo ari cyo cyose — amasomo n'iminsi wize kuva ku itangira ry'ukwezi birakomeza kubarwa.",
                "Si vous quittez, vous ne serez plus qualifié pour l'examen Navo League. Vous pouvez rejoindre à tout moment — vos cours et jours d'étude depuis le début du mois restent comptés.",
                "If you quit, you will no longer be enrolled or qualified for the competition exam. You can rejoin whenever you want, and your progress from the start of the month remains counted."
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={quittingLeague}>
              {loc("Komeza Ugume", "Rester", "Stay Joined")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleQuitLeague();
              }}
              disabled={quittingLeague}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {quittingLeague ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
              ) : null}
              {loc("Sohoka", "Quitter", "Quit Navo League")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
