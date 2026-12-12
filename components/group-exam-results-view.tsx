"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Trophy, Medal, Clock, CheckCircle, XCircle, Loader2, ArrowLeft, Crown, Users, Award, Flame, TrendingUp, TrendingDown, Eye, EyeOff, Lock } from "lucide-react";
import confetti from "canvas-confetti";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useLanguage } from "@/lib/language-context";
import { useAuth } from "@/lib/auth-context";
import { canViewUserAvatar } from "@/lib/avatar-helper";
import { createClient } from "@/lib/supabase/client";
import { GroupExamResultsSkeleton } from "@/components/skeletons";
import { ExamCelebration } from "@/components/exam-celebration";
import { ExamPodium } from "@/components/exam-podium";
import { ExamReview } from "@/components/exam-review";
import { SmartImage } from "@/components/smart-image";
import { cn, isUUID } from "@/lib/utils";
import { secureApiPost } from "@/lib/e2e-crypto";
import { getBrowserExamAttemptsAsync, getBrowserExamQuestions } from "@/lib/browser-exam-history";
import { getExamLanguageBadgeMeta, getExamResultLanguageName } from "@/lib/exam-settings";
import type { ExamChallenge, ExamChallengeParticipant, ExamQuestion, ExamAttempt } from "@/lib/database.types";

interface GroupExamResultsViewProps {
  navigate: (view: string, params?: Record<string, string>) => void;
  params: URLSearchParams;
}

interface ParticipantWithProfile extends ExamChallengeParticipant {
  profile?: {
    id: string;
    full_name?: string;
    first_name?: string;
    username?: string;
    avatar_url?: string;
  };
  exam_attempt?: ExamAttempt | null;
  trend?: "up" | "down" | "neutral" | null;
  trend_diff?: number;
  average_score?: number | null;
  total_attempts?: number;
}

interface RankedParticipant {
  participant: ParticipantWithProfile;
  rank: number;
  scorePercentage: number;
  correctAnswers: number;
  totalQuestions: number;
  durationSeconds: number;
  completedAt: string;
  isTiedScore: boolean;
  isTiedLeader: boolean;
  intervalSeconds: number;
  intervalFormatted: string;
  trend?: "up" | "down" | "neutral" | null;
  trendDiff?: number;
  averageScore?: number | null;
  totalAttempts?: number;
}

export function GroupExamResultsView({ navigate, params }: GroupExamResultsViewProps) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const challengeId = params.get("id") || "";

  const [loading, setLoading] = useState(true);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [challenge, setChallenge] = useState<ExamChallenge | null>(null);
  const [isSoloAttempt, setIsSoloAttempt] = useState(false);
  const [participants, setParticipants] = useState<ParticipantWithProfile[]>([]);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [viewMode, setViewMode] = useState<"all" | "group" | "individual">("all");
  const [selectedParticipantId, setSelectedParticipantId] = useState<string | null>(null);
  const [questionFilter, setQuestionFilter] = useState<"all" | "correct" | "incorrect" | "unanswered">("all");
  const [togglingShare, setTogglingShare] = useState(false);
  const confettiFiredRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);

  const fetchData = useCallback(async () => {
    if (!challengeId) return;
    if (!hasLoadedOnceRef.current) {
      setLoading(true);
    }
    try {
      const [res, localBrowserAttempts] = await Promise.all([
        fetch(`/api/exam-challenges/${challengeId}`),
        user?.id ? getBrowserExamAttemptsAsync(user.id).catch(() => []) : Promise.resolve([]),
      ]);
      const data = await res.json();
      if (data.challenge) {
        setChallenge(data.challenge);
        setIsSoloAttempt(Boolean(data.is_solo_attempt || data.challenge.is_solo_attempt));

        const localChallengeAttempt = (localBrowserAttempts || []).find(
          (att) => att.challenge_id === challengeId
        );

        const enrichedParticipants: ParticipantWithProfile[] = (data.participants || []).map(
          (p: ParticipantWithProfile) => {
            if (
              user?.id &&
              p.user_id === user.id &&
              localChallengeAttempt &&
              (!p.exam_attempt ||
                !Array.isArray(p.exam_attempt.answers) ||
                p.exam_attempt.answers.length === 0)
            ) {
              return {
                ...p,
                status: p.status === "completed" ? "completed" : localChallengeAttempt.status || "completed",
                exam_attempt: localChallengeAttempt,
              };
            }
            return p;
          }
        );

        setParticipants(enrichedParticipants);

        const completedWithAttempts = enrichedParticipants.filter(
          (p: ParticipantWithProfile) => p.status === "completed" && p.exam_attempt
        );

        const answerQuestionIds = completedWithAttempts.flatMap((p: ParticipantWithProfile) =>
          (p.exam_attempt?.answers || []).map((a: any) => String(a?.question_id || "")).filter(Boolean)
        );
        const challengeQuestionIds: string[] = Array.isArray(data.challenge.question_ids)
          ? data.challenge.question_ids.map(String).filter(Boolean)
          : [];
        const attemptedQuestionIds = Array.from(
          new Set([...answerQuestionIds, ...challengeQuestionIds])
        );

        if (attemptedQuestionIds.length > 0) {
          setLoadingQuestions(true);
          try {
            const questionMap = new Map<string, ExamQuestion>();

            // 1. Check current user's browser-saved questions first (instant & already translated)
            if (user?.id && localChallengeAttempt?.id) {
              const browserQs = await getBrowserExamQuestions(user.id, localChallengeAttempt.id).catch(() => null);
              for (const bq of browserQs || []) {
                if (bq?.id) questionMap.set(String(bq.id), bq);
              }
            }

            const resolvedChallengeLang = getExamResultLanguageName(
              {
                exam_language: (localChallengeAttempt as any)?.exam_language,
                language: data.challenge.language,
                category_name: data.challenge.category_name,
              }
            );
            const effectiveChallengeFetchLang =
              resolvedChallengeLang === "English" || resolvedChallengeLang === "French"
                ? resolvedChallengeLang
                : "Kinyarwanda";

            // 2. If challenge was taken in English or French, resolve & translate all missing IDs (including UUIDs) via server endpoint first
            const missingAfterBrowser = attemptedQuestionIds.filter(
              (id) => !questionMap.has(id)
            );
            if (
              missingAfterBrowser.length > 0 &&
              (resolvedChallengeLang === "English" || resolvedChallengeLang === "French")
            ) {
              const { ok: extOk, data: extData } = await secureApiPost(
                "/api/external-courses/exam",
                {
                  action: "get_questions_by_ids",
                  questionIds: missingAfterBrowser,
                  language: resolvedChallengeLang,
                }
              );
              if (extOk && Array.isArray(extData?.questions)) {
                for (const eq of extData.questions) {
                  if (eq?.id) questionMap.set(String(eq.id), eq as ExamQuestion);
                }
              }
            }

            // 3. Query Supabase exam_questions strictly for valid UUIDs still missing
            const missingUuidIds = attemptedQuestionIds.filter(
              (id) => !questionMap.has(id) && isUUID(id)
            );
            if (missingUuidIds.length > 0) {
              const { data: questionsData } = await supabase
                .from("exam_questions")
                .select("*")
                .in("id", missingUuidIds);
              for (const sq of questionsData || []) {
                if (sq?.id) questionMap.set(String(sq.id), sq as ExamQuestion);
              }
            }

            // 4. Query server external/fallback question resolver for any remaining IDs (e.g. Rwanda PVS integer IDs)
            const stillMissingIds = attemptedQuestionIds.filter((id) => !questionMap.has(id));
            if (stillMissingIds.length > 0) {
              const { ok: extOk, data: extData } = await secureApiPost("/api/external-courses/exam", {
                action: "get_questions_by_ids",
                questionIds: stillMissingIds,
                language: effectiveChallengeFetchLang,
              });
              if (extOk && Array.isArray(extData?.questions)) {
                for (const eq of extData.questions) {
                  if (eq?.id) questionMap.set(String(eq.id), eq as ExamQuestion);
                }
              }
            }

            // Keep questions in the exact order of the first attempt's answers (or challenge question_ids)
            const orderRef =
              completedWithAttempts.find((p) => (p.exam_attempt?.answers?.length || 0) > 0)?.exam_attempt?.answers?.map((a: any) => String(a.question_id)) ||
              attemptedQuestionIds;
            const orderIndex = new Map<string, number>();
            orderRef.forEach((id, idx) => {
              if (!orderIndex.has(id)) orderIndex.set(id, idx);
            });

            const orderedQuestions = Array.from(questionMap.values()).sort(
              (a, b) =>
                (orderIndex.get(String(a.id)) ?? 9999) -
                (orderIndex.get(String(b.id)) ?? 9999)
            );
            setQuestions(orderedQuestions);
          } finally {
            setLoadingQuestions(false);
          }
        } else {
          setQuestions([]);
        }

        const firstVisibleCompleted = enrichedParticipants.find(
          (p: ParticipantWithProfile) => p.status === "completed" && !p.results_hidden
        );
        if (firstVisibleCompleted) {
          setSelectedParticipantId((prev) => prev || firstVisibleCompleted.user_id);
        }
      }
    } catch (error) {
      console.error("Failed to fetch challenge results:", error);
    } finally {
      hasLoadedOnceRef.current = true;
      setLoading(false);
    }
  }, [challengeId, supabase, user?.id]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!challengeId) return;
    const channelName = `challenge-results-${challengeId}-${Math.random().toString(36).slice(2, 9)}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "exam_challenge_participants", filter: `challenge_id=eq.${challengeId}` },
        () => fetchData()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "exam_challenges", filter: `id=eq.${challengeId}` },
        () => fetchData()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [challengeId, supabase, fetchData]);

  const completedParticipants = useMemo(
    () => participants.filter((p) => p.status === "completed" && p.exam_attempt),
    [participants]
  );
  const visibleCompletedParticipants = useMemo(
    () => completedParticipants.filter((p) => !p.results_hidden),
    [completedParticipants]
  );
  const hiddenCompletedParticipants = useMemo(
    () => completedParticipants.filter((p) => Boolean(p.results_hidden)),
    [completedParticipants]
  );
  const incompleteParticipants = useMemo(
    () => participants.filter((p) => p.status !== "completed" && p.status !== "rejected"),
    [participants]
  );
  const joinedParticipants = useMemo(
    () => participants.filter((p) => ["joined", "ready", "completed"].includes(p.status)),
    [participants]
  );
  const myParticipant = useMemo(
    () => participants.find((p) => p.user_id === user?.id),
    [participants, user?.id]
  );
  const myShareResults = myParticipant ? myParticipant.share_results !== false : true;
  const allCompleted =
    joinedParticipants.length > 0 && joinedParticipants.every((p) => p.status === "completed");

  const handleToggleShare = async () => {
    if (!challengeId || togglingShare) return;
    const nextShare = !myShareResults;
    setTogglingShare(true);
    setParticipants((prev) =>
      prev.map((p) =>
        p.user_id === user?.id ? { ...p, share_results: nextShare } : p
      )
    );
    try {
      const res = await fetch(`/api/exam-challenges/${challengeId}/visibility`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ share_results: nextShare }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || "Failed to update visibility");
      }
      toast.success(
        nextShare
          ? t("resultsNowShared") || "Your results are now shared with group members"
          : t("resultsNowPrivate") || "Your results are now hidden from other members"
      );
      await fetchData();
    } catch (error) {
      setParticipants((prev) =>
        prev.map((p) =>
          p.user_id === user?.id ? { ...p, share_results: !nextShare } : p
        )
      );
      toast.error(error instanceof Error ? error.message : "Failed to update visibility");
    } finally {
      setTogglingShare(false);
    }
  };

  // Format interval helper
  const formatInterval = useCallback((seconds: number) => {
    if (seconds <= 0) return "0s";
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    if (m > 0 && s > 0) return `${m}m ${s}s`;
    if (m > 0) return `${m}m`;
    return `${s}s`;
  }, []);

  const ranked = useMemo<RankedParticipant[]>(() => {
    // Sort strictly by:
    // 1. Score percentage descending
    // 2. Correct answers descending
    // 3. Duration seconds ascending (fastest wins tie)
    // 4. Completed at timestamp ascending
    const rawSorted = [...visibleCompletedParticipants]
      .map((p) => ({
        participant: p,
        scorePercentage: p.exam_attempt?.score_percentage || 0,
        correctAnswers: p.exam_attempt?.correct_answers || 0,
        totalQuestions: p.exam_attempt?.total_questions || 0,
        durationSeconds: p.exam_attempt?.duration_seconds || 0,
        completedAt: p.completed_at || p.exam_attempt?.completed_at || "",
        trend: p.trend,
        trendDiff: p.trend_diff,
        averageScore: p.average_score,
        totalAttempts: p.total_attempts,
      }))
      .sort((a, b) => {
        if (b.scorePercentage !== a.scorePercentage) return b.scorePercentage - a.scorePercentage;
        if (b.correctAnswers !== a.correctAnswers) return b.correctAnswers - a.correctAnswers;
        if (a.durationSeconds !== b.durationSeconds) return a.durationSeconds - b.durationSeconds;
        return new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime();
      });

    const scoreGroups: Record<number, typeof rawSorted> = {};
    rawSorted.forEach((item) => {
      scoreGroups[item.correctAnswers] = scoreGroups[item.correctAnswers] || [];
      scoreGroups[item.correctAnswers].push(item);
    });

    return rawSorted.map((item, idx) => {
      const group = scoreGroups[item.correctAnswers] || [];
      const isTiedScore = group.length > 1;
      const fastestInTie = group[0];
      const isTiedLeader = item.participant.user_id === fastestInTie.participant.user_id;
      const intervalSeconds = Math.max(0, item.durationSeconds - fastestInTie.durationSeconds);
      const intervalFormatted = isTiedLeader
        ? t("fastestInTie") || "Fastest"
        : `+${formatInterval(intervalSeconds)}`;

      return {
        ...item,
        rank: idx + 1,
        isTiedScore,
        isTiedLeader,
        intervalSeconds,
        intervalFormatted,
      };
    });
  }, [visibleCompletedParticipants, formatInterval, t]);

  const winner = ranked.length > 0 ? ranked[0] : null;
  const isWinner = Boolean(winner && user && winner.participant.user_id === user.id);
  const isWinnerPassed = winner ? winner.scorePercentage >= 50 : false;

  // Trigger celebration confetti for winner ONLY if the winner passed the exam and it's not a solo attempt
  useEffect(() => {
    if (!isSoloAttempt && winner && isWinnerPassed && !confettiFiredRef.current) {
      confettiFiredRef.current = true;
      const duration = 2.5 * 1000;
      const end = Date.now() + duration;

      const frame = () => {
        confetti({
          particleCount: 3,
          angle: 60,
          spread: 55,
          origin: { x: 0, y: 0.7 },
          colors: ["#fbbf24", "#f59e0b", "#10b981", "#3b82f6"],
        });
        confetti({
          particleCount: 3,
          angle: 120,
          spread: 55,
          origin: { x: 1, y: 0.7 },
          colors: ["#fbbf24", "#f59e0b", "#10b981", "#3b82f6"],
        });

        if (Date.now() < end) {
          requestAnimationFrame(frame);
        }
      };
      frame();
    }
  }, [isSoloAttempt, winner, isWinnerPassed]);

  const formatDuration = (seconds: number) => {
    if (!seconds && seconds !== 0) return "00:00";
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const getOptionText = (q: ExamQuestion, option: string) => {
    const key = `option_${option.toLowerCase()}` as keyof ExamQuestion;
    return q[key] as string;
  };

  const getOptionImage = (q: ExamQuestion, option: string) => {
    const key = `option_${option.toLowerCase()}_image` as keyof ExamQuestion;
    return q[key] as string | undefined;
  };

  const getParticipantsForOption = (questionId: string, option: string) => {
    return participants.filter((p) => {
      if (p.results_hidden) return false;
      if (!p.exam_attempt?.answers) return false;
      const answer = (p.exam_attempt.answers as any[]).find((a: any) => a.question_id === questionId);
      return answer?.selected_answer === option;
    });
  };

  const selectedParticipant = participants.find((p) => p.user_id === selectedParticipantId);
  const selectedParticipantAttempt = selectedParticipant?.exam_attempt;

  const filteredQuestions = questions.filter((q) => {
    if (questionFilter === "all") return true;
    if (!selectedParticipantAttempt?.answers) return false;
    const answer = selectedParticipantAttempt.answers.find((a) => a.question_id === q.id);
    if (questionFilter === "correct") return answer?.is_correct === true;
    if (questionFilter === "incorrect") return answer && !answer.is_correct;
    if (questionFilter === "unanswered") return !answer || answer.selected_answer === null;
    return true;
  });

  if (loading) return <GroupExamResultsSkeleton />;

  if (!challenge) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-80px)]">
        <p className="text-muted-foreground">{t("challengeCompleted") || "Challenge not found"}</p>
      </div>
    );
  }

  if (isSoloAttempt && completedParticipants.length === 1 && completedParticipants[0].exam_attempt) {
    const soloAttempt = completedParticipants[0].exam_attempt;
    const resolvedSoloLang = getExamResultLanguageName({
      exam_language: (soloAttempt as any).exam_language,
      language: (challenge as any).language,
      category_name: soloAttempt.category_name || challenge.category_name,
    });
    return (
      <div className="student-page pb-24">
        <div className="mb-4">
          <button
            onClick={() => navigate("results")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-foreground hover:text-foreground/80 bg-card hover:bg-muted/80 dark:bg-[rgb(15,15,16)] dark:hover:bg-zinc-900 border border-border dark:border-zinc-800 transition-colors shadow-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t("back") || "Back"}</span>
          </button>
        </div>
        <ExamReview
          examResult={{
            ...soloAttempt,
            category_name: resolvedSoloLang,
            exam_language: resolvedSoloLang,
          }}
          questions={questions}
          loadingQuestions={loadingQuestions}
          onReset={() => navigate("results")}
          onRetake={() => navigate("exam", { category_id: challenge.category_id, mode: "individual" })}
        />
      </div>
    );
  }

  const ProfileAvatar = ({ profile, size = "h-8 w-8" }: { profile?: any; size?: string }) => {
    if (!profile) return <div className={`${size} rounded-full bg-muted animate-pulse`} />;
    const targetId = profile.id || profile.user_id;
    const canShow = canViewUserAvatar(profile.avatar_url, targetId, user?.id, user?.user_metadata?.role);

    return (
      <Avatar className={size}>
        {canShow && profile.avatar_url && <AvatarImage src={profile.avatar_url} alt="" />}
        <AvatarFallback className={`bg-primary/10 text-primary font-bold text-xs ${size}`}>
          {(profile.full_name || profile.username || "?")[0]?.toUpperCase()}
        </AvatarFallback>
      </Avatar>
    );
  };

  return (
    <div className="min-h-[calc(100vh-80px)] pb-20 sm:pb-24">
      <div className="container mx-auto max-w-4xl px-4 py-5 sm:py-8">
        {/* Header */}
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <button
            onClick={() => navigate("back", { fallback: "classmates" })}
            className="rounded-lg p-2 hover:bg-muted"
            title={t("back") || "Back"}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg sm:text-2xl font-bold flex items-center flex-wrap gap-2 truncate">
              <Trophy className="h-5 w-5 sm:h-6 sm:w-6 text-amber-500 shrink-0" />
              <span className="truncate">
                {getExamResultLanguageName({
                  language: (challenge as any).language,
                  category_name: challenge.category_name,
                })}
              </span>
              {(() => {
                const chLangMeta = getExamLanguageBadgeMeta({
                  language: (challenge as any).language,
                  category_name: challenge.category_name,
                });
                return chLangMeta.isExplicit && chLangMeta.label ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-primary/30 bg-primary/10 text-primary text-[11px] font-mono font-semibold shrink-0">
                    <span>{chLangMeta.code}</span>
                    <span aria-hidden="true">·</span>
                    <span>{chLangMeta.label}</span>
                  </span>
                ) : null;
              })()}
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              {completedParticipants.length} {t("xOfYCompleted") || "completed out of"} {joinedParticipants.length} {t("participants") || "participants"}
            </p>
          </div>
          {!isSoloAttempt && myParticipant && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleToggleShare}
              disabled={togglingShare}
              className="rounded-xl text-xs font-semibold shrink-0"
              title={
                t("shareGroupResultsCanChangeLater") ||
                "You can change whether others see your results anytime"
              }
            >
              {myShareResults ? (
                <>
                  <Eye className="h-3.5 w-3.5 mr-1.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{t("sharingResultsShort") || "Results Shared"}</span>
                </>
              ) : (
                <>
                  <EyeOff className="h-3.5 w-3.5 mr-1.5 text-amber-600 dark:text-amber-400" />
                  <span>{t("privateResultsShort") || "Results Private"}</span>
                </>
              )}
            </Button>
          )}
        </div>

        {/* Winner Completion Animation Banner (Only shown if winner passed the exam) */}
        {winner && isWinnerPassed && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.5, type: "spring" }}
            className="mb-6 relative overflow-hidden rounded-2xl border-2 border-amber-400/60 bg-gradient-to-r from-amber-500/15 via-yellow-500/10 to-orange-500/15 p-4 sm:p-6 shadow-none"
          >
            {/* Ambient shimmer */}
            <div className="absolute -top-12 -right-12 h-36 w-36 rounded-full bg-amber-400/20 blur-2xl pointer-events-none" />
            <div className="absolute -bottom-12 -left-12 h-36 w-36 rounded-full bg-yellow-400/20 blur-2xl pointer-events-none" />

            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 relative z-10">
              <div className="flex items-center gap-3.5 sm:gap-4 text-center sm:text-left flex-col sm:flex-row">
                <div className="relative">
                  <motion.div
                    animate={{ rotate: [0, -10, 10, -5, 5, 0], y: [0, -3, 0] }}
                    transition={{ duration: 3, repeat: Infinity, repeatDelay: 1 }}
                    className="absolute -top-3 left-1/2 -translate-x-1/2 z-20"
                  >
                    <Crown className="h-6 w-6 text-yellow-500 fill-yellow-400 drop-shadow-md" />
                  </motion.div>
                  <Avatar className="h-16 w-16 sm:h-20 sm:w-20 ring-4 ring-amber-400/80 shadow-lg">
                    {canViewUserAvatar(winner.participant.profile?.avatar_url, winner.participant.user_id || winner.participant.profile?.id, user?.id, user?.user_metadata?.role) && winner.participant.profile?.avatar_url && (
                      <AvatarImage src={winner.participant.profile.avatar_url} />
                    )}
                    <AvatarFallback className="bg-amber-500 text-white font-bold text-xl">
                      {(winner.participant.profile?.full_name || winner.participant.profile?.username || "?")[0]?.toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                </div>

                <div>
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-800 dark:text-amber-300 font-bold text-xs mb-1">
                    <Trophy className="h-3.5 w-3.5 text-amber-500" />
                    <span>{isWinner ? (t("youWon") || "🏆 You Won 1st Place!") : (t("champion") || "🏆 Group Exam Winner")}</span>
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-foreground">
                    {winner.participant.profile?.full_name || winner.participant.profile?.username}
                    {isWinner && <span className="text-primary ml-1.5 text-sm">({t("you") || "You"})</span>}
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground flex items-center justify-center sm:justify-start gap-2 mt-0.5">
                    <span>
                      {winner.correctAnswers}/{winner.totalQuestions} ({winner.scorePercentage}%)
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                      {formatDuration(winner.durationSeconds)}
                    </span>
                  </p>
                </div>
              </div>

              {/* Action / Badges */}
              <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
                <div className="px-3 py-1.5 rounded-xl bg-background/80 backdrop-blur-xs border border-amber-400/40 text-center shadow-xs">
                  <span className="text-[10px] text-muted-foreground uppercase tracking-wider block font-semibold">
                    {t("winningTime") || "Winning Time"}
                  </span>
                  <span className="text-base sm:text-lg font-bold text-amber-600 dark:text-amber-400">
                    {formatDuration(winner.durationSeconds)}
                  </span>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* Podium for top 3 if all completed or multiple finishers */}
        {ranked.length >= 2 && (
          <div className="mb-6">
            <ExamPodium
              participants={ranked.map((rp) => ({
                profile: rp.participant.profile,
                scorePercentage: rp.scorePercentage,
                correctAnswers: rp.correctAnswers,
                totalQuestions: rp.totalQuestions,
                rank: rp.rank,
              }))}
            />
          </div>
        )}

        {/* Waiting for others state */}
        {completedParticipants.length > 0 && incompleteParticipants.length > 0 && (
          <motion.div
            className="mb-4 rounded-xl border border-primary/20 bg-primary/5 p-4 flex items-center gap-3"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
          >
            <motion.div
              animate={{ rotate: 360 }}
              transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
            >
              <Loader2 className="h-6 w-6 text-emerald-600 dark:text-emerald-300" />
            </motion.div>
            <div>
              <p className="font-medium text-sm">
                {t("waitingForOthersToFinish") || "Waiting for others to finish..."}
              </p>
              <p className="text-xs text-muted-foreground">
                {incompleteParticipants.length} {t("participantsStillTaking") || "participant(s) still taking exam"}
              </p>
            </div>
          </motion.div>
        )}

        {/* View Mode Toggle */}
        <div className="flex gap-1 bg-muted rounded-lg p-1 mb-4 w-fit">
          {(["all", "group", "individual"] as const).map((mode) => (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors ${
                viewMode === mode ? "bg-background shadow-xs font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {mode === "all" ? (t("allResults") || "All Results") : mode === "group" ? (t("groupResults") || "Group Answers") : (t("individualResults") || "Individual Review")}
            </button>
          ))}
        </div>

        {/* Leaderboard with Strict Tie-Breaking & Interval Display */}
        <div className="mb-6 rounded-xl border bg-card overflow-hidden shadow-xs">
          <div className="px-4 py-3 border-b bg-muted/40 flex items-center justify-between">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <Medal className="h-4 w-4 text-amber-500" />
              <span>{t("leaderboard") || "Full Leaderboard & Rankings"}</span>
            </h2>
            <span className="text-xs text-muted-foreground">
              {t("tieBreakerRule") || "Ties broken by fastest time"}
            </span>
          </div>

          <motion.div layout className="divide-y divide-border">
            <AnimatePresence initial={false}>
              {ranked.map((rp) => {
                const isCurrentUser = rp.participant.user_id === user?.id;
                const isWinnerEntry = rp.rank === 1;

                return (
                  <motion.div
                    layout
                    key={rp.participant.user_id || rp.participant.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{
                      layout: {
                        type: "spring",
                        stiffness: 350,
                        damping: 26,
                      },
                      opacity: { duration: 0.25 },
                    }}
                    className={cn(
                      "flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 transition-colors",
                      isCurrentUser && "bg-primary/5 ring-1 ring-inset ring-primary/20",
                      isWinnerEntry && "bg-amber-500/5"
                    )}
                  >
                    {/* Left: Rank + Avatar + Name */}
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {/* Rank Badge */}
                      <motion.div layout className="flex h-8 w-8 items-center justify-center rounded-full font-bold text-sm shrink-0">
                        <AnimatePresence mode="wait">
                          {rp.rank === 1 ? (
                            <motion.div
                              key="rank-1"
                              initial={{ scale: 0.6, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              exit={{ scale: 0.6, opacity: 0 }}
                              transition={{ type: "spring", stiffness: 450, damping: 20 }}
                              className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-500 text-white shadow-xs"
                            >
                              <Crown className="h-4 w-4" />
                            </motion.div>
                          ) : rp.rank === 2 ? (
                            <motion.div
                              key="rank-2"
                              initial={{ scale: 0.6, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              exit={{ scale: 0.6, opacity: 0 }}
                              transition={{ type: "spring", stiffness: 450, damping: 20 }}
                              className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-400 text-white shadow-xs"
                            >
                              <Medal className="h-4 w-4" />
                            </motion.div>
                          ) : rp.rank === 3 ? (
                            <motion.div
                              key="rank-3"
                              initial={{ scale: 0.6, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              exit={{ scale: 0.6, opacity: 0 }}
                              transition={{ type: "spring", stiffness: 450, damping: 20 }}
                              className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-700 text-white shadow-xs"
                            >
                              <Award className="h-4 w-4" />
                            </motion.div>
                          ) : (
                            <motion.span
                              key={`rank-${rp.rank}`}
                              initial={{ scale: 0.7, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              exit={{ scale: 0.7, opacity: 0 }}
                              className="text-muted-foreground font-semibold text-sm"
                            >
                              #{rp.rank}
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </motion.div>

                      <ProfileAvatar profile={rp.participant.profile} size="h-9 w-9" />

                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate flex items-center gap-1.5">
                          <span>{rp.participant.profile?.full_name || rp.participant.profile?.username}</span>
                          {isCurrentUser && (
                            <span className="text-xs text-primary font-bold">({t("you") || "You"})</span>
                          )}
                          {isWinnerEntry && (
                            <span className="text-xs text-amber-600 dark:text-amber-400 font-bold flex items-center gap-0.5">
                              <Crown className="h-3 w-3" /> Winner
                            </span>
                          )}
                        </p>

                        {/* Marks & Time */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground mt-0.5">
                          <span className="font-semibold text-foreground">
                            {rp.correctAnswers}/{rp.totalQuestions} {t("marks") || "marks"}
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3 text-muted-foreground" />
                            {formatDuration(rp.durationSeconds)}
                          </span>
                          {rp.totalAttempts !== undefined && rp.totalAttempts > 1 && rp.trend && (
                            <>
                              <span>•</span>
                              <span
                                className={cn(
                                  "inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full border shadow-2xs",
                                  rp.trend === "up"
                                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                    : rp.trend === "down"
                                    ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30"
                                    : "bg-muted text-muted-foreground border-border"
                                )}
                                title={
                                  rp.trend === "up"
                                    ? `+${rp.trendDiff}% ${t("aboveAverage") || "above average"} (${rp.averageScore}%) ${t("across") || "across"} ${rp.totalAttempts} ${t("attempts") || "attempts"}`
                                    : rp.trend === "down"
                                    ? `${rp.trendDiff}% ${t("belowAverage") || "below average"} (${rp.averageScore}%) ${t("across") || "across"} ${rp.totalAttempts} ${t("attempts") || "attempts"}`
                                    : `${t("matchesAverage") || "Matches average"} (${rp.averageScore}%)`
                                }
                              >
                                {rp.trend === "up" ? (
                                  <TrendingUp className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                                ) : rp.trend === "down" ? (
                                  <TrendingDown className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                                ) : null}
                                <span>
                                  {rp.trend === "up" ? `+${rp.trendDiff}%` : rp.trend === "down" ? `${rp.trendDiff}%` : "="}
                                </span>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Interval & Score Badge */}
                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pl-11 sm:pl-0">
                      {/* Tied Marks Interval Badge */}
                      {rp.isTiedScore && (
                        <div className="text-left sm:text-right">
                          {rp.isTiedLeader ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                              <Flame className="h-3 w-3 text-emerald-500" />
                              {t("fastestInTie") || "Fastest Time"}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30" title="Time difference from fastest participant with same score">
                              <Clock className="h-3 w-3 text-amber-500" />
                              {rp.intervalFormatted} {t("interval") || "interval"}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Percentage */}
                      <motion.span
                        layout
                        className={cn(
                          "px-2.5 py-1 rounded-md font-bold text-xs sm:text-sm text-center min-w-[52px] shadow-2xs",
                          rp.scorePercentage >= 80
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20"
                            : rp.scorePercentage >= 50
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/20"
                            : "bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/20"
                        )}
                      >
                        {rp.scorePercentage}%
                      </motion.span>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>

            {/* Completed Participants Whose Results Are Private */}
            {hiddenCompletedParticipants.map((p) => {
              const name = p.profile?.full_name || p.profile?.username || "Student";
              return (
                <motion.div
                  layout
                  key={p.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 border-b last:border-b-0 bg-muted/15"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground shrink-0">
                      <Lock className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <ProfileAvatar profile={p.profile} size="h-9 w-9" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold truncate">{name}</p>
                      <p className="text-xs text-muted-foreground flex items-center gap-1">
                        <EyeOff className="h-3 w-3 shrink-0" />
                        <span>{t("resultsHiddenByParticipant") || "Completed · Results private"}</span>
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className="text-xs font-semibold px-2 py-0.5 text-muted-foreground bg-muted/40 border-border/60 shrink-0"
                  >
                    <Lock className="h-3 w-3 mr-1" />
                    <span>{t("resultsPrivateLabel") || "Private"}</span>
                  </Badge>
                </motion.div>
              );
            })}

            {/* Incomplete Participants */}
            {incompleteParticipants.map((p) => {
              const statusStr = (p.status as string) || "";
              const isPending = statusStr === "pending" || statusStr === "invited";
              const isJoined = statusStr === "joined";
              const isReady = statusStr === "ready";
              const isInProgress = statusStr === "in_progress" || statusStr === "active";
              const isDeclined = statusStr === "declined" || statusStr === "rejected";
              const isLeft = statusStr === "left" || statusStr === "abandoned";
              const name = p.profile?.full_name || p.profile?.username || "Student";

              return (
                <motion.div
                  layout
                  key={p.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 opacity-80 border-b last:border-b-0"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground shrink-0">
                      {isPending ? (
                        <Clock className="h-4 w-4 text-muted-foreground" />
                      ) : isJoined ? (
                        <Users className="h-4 w-4 text-sky-500" />
                      ) : isReady ? (
                        <CheckCircle className="h-4 w-4 text-emerald-500" />
                      ) : isInProgress ? (
                        <Loader2 className="h-4 w-4 animate-spin text-amber-600 dark:text-amber-300" />
                      ) : isDeclined || isLeft ? (
                        <XCircle className="h-4 w-4 text-rose-500" />
                      ) : (
                        <Clock className="h-4 w-4 text-muted-foreground" />
                      )}
                    </div>
                    <ProfileAvatar profile={p.profile} size="h-8 w-8" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">
                        {name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {isPending
                          ? (t("notJoinedYet") || "Has not joined yet")
                          : isJoined
                          ? (t("inLobbyWaiting") || "In lobby")
                          : isReady
                          ? (t("readyToStart") || "Ready to start")
                          : isInProgress
                          ? (t("takingExamNow") || "Taking exam now...")
                          : isDeclined
                          ? (t("declinedInvite") || "Declined invitation")
                          : isLeft
                          ? (t("leftExam") || "Left exam")
                          : (t("pending") || "Pending")}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0">
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-xs font-semibold px-2 py-0.5",
                        isPending && "text-muted-foreground bg-muted/40 border-border/60",
                        isJoined && "text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/30",
                        isReady && "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
                        isInProgress && "text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/30",
                        isDeclined && "text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/30",
                        isLeft && "text-zinc-600 dark:text-zinc-400 bg-zinc-500/10 border-zinc-500/30"
                      )}
                    >
                      {isPending
                        ? (t("pending") || "Pending")
                        : isJoined
                        ? (t("joined") || "In Lobby")
                        : isReady
                        ? (t("ready") || "Ready")
                        : isInProgress
                        ? (t("inProgress") || "In Progress")
                        : isDeclined
                        ? (t("declined") || "Declined")
                        : isLeft
                        ? (t("left") || "Left")
                        : (t("pending") || "Pending")}
                    </Badge>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        </div>

        {/* Group Results — Questions with Floating User Avatars & Names */}
        {(viewMode === "all" || viewMode === "group") && questions.length > 0 && (
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <Users className="h-4 w-4 text-primary" />
                <span>{t("groupResults") || "Group Answers Breakdown"}</span>
              </h2>
              <span className="text-xs text-muted-foreground">
                {t("seeOthersChoices") || "See what each participant chose"}
              </span>
            </div>

            <div className="space-y-4">
              {questions.map((q, qIdx) => {
                const correctOption = q.correct_answer;
                const options = ["A", "B", "C", "D"];

                return (
                  <div key={q.id} className="rounded-xl border bg-card p-3.5 sm:p-4 shadow-xs">
                    {/* Question Header */}
                    <div className="flex items-start gap-2 mb-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary text-xs font-bold mt-0.5">
                        {qIdx + 1}
                      </span>
                      <p className="text-sm sm:text-base font-semibold leading-snug">
                        {q.question}
                      </p>
                    </div>

                    {q.question_image && (
                      <div className="mb-3 rounded-lg overflow-hidden border">
                        <SmartImage
                          src={q.question_image}
                          alt=""
                          className="w-full h-48 object-contain bg-muted/20"
                        />
                      </div>
                    )}

                    {/* Options list */}
                    <div className="space-y-2 mt-3">
                      {options.map((opt) => {
                        const optText = getOptionText(q, opt);
                        const optImg = getOptionImage(q, opt);
                        const isCorrect = opt === correctOption;
                        const choosers = getParticipantsForOption(q.id, opt);

                        if (!optText && !optImg) return null;

                        return (
                          <div
                            key={opt}
                            className={cn(
                              "rounded-lg border p-2.5 sm:p-3 transition-colors",
                              isCorrect
                                ? "border-emerald-500/50 bg-emerald-500/5 shadow-2xs"
                                : choosers.length > 0
                                ? "border-border bg-card"
                                : "border-border/60 bg-muted/10 opacity-80"
                            )}
                          >
                            <div className="flex items-start gap-2.5">
                              {/* Option Badge */}
                              <span
                                className={cn(
                                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold mt-0.5",
                                  isCorrect
                                    ? "bg-emerald-500 text-white"
                                    : "bg-muted text-muted-foreground"
                                )}
                              >
                                {opt}
                              </span>

                              {/* Option Content */}
                              <div className="flex-1 min-w-0">
                                {optImg && (
                                  <div className="mb-2 rounded-md overflow-hidden border">
                                    <SmartImage
                                      src={optImg}
                                      alt=""
                                      width={640}
                                      className="w-full h-32 object-contain bg-muted/20"
                                    />
                                  </div>
                                )}
                                {optText && (
                                  <p className="text-xs sm:text-sm font-medium text-foreground break-words leading-relaxed text-left">
                                    {optText}
                                  </p>
                                )}
                              </div>

                              {/* Correct Pill */}
                              {isCorrect && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] sm:text-xs font-semibold text-emerald-700 dark:text-emerald-400 border-emerald-500/40 bg-emerald-500/15 shrink-0"
                                >
                                  <CheckCircle className="h-3 w-3 mr-1" />
                                  <span>{t("correct") || "Correct"}</span>
                                </Badge>
                              )}
                            </div>

                            {/* Floating Usernames & Profile Pictures */}
                            {choosers.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 mt-2.5 pt-2 border-t border-border/50">
                                <span className="text-[11px] text-muted-foreground font-medium flex items-center gap-1 mr-1">
                                  <Users className="h-3 w-3" />
                                  <span>{choosers.length} {choosers.length === 1 ? (t("chosenBy") || "chose this") : (t("chosenByPlural") || "chose this")}:</span>
                                </span>

                                {choosers.map((c) => {
                                  const isCurrentUser = c.user_id === user?.id;
                                  const firstName =
                                    c.profile?.first_name ||
                                    (c.profile?.full_name ? c.profile.full_name.trim().split(/\s+/)[0] : c.profile?.username || "User");
                                  return (
                                    <div
                                      key={c.user_id}
                                      className={cn(
                                        "inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full text-xs font-medium border shadow-2xs transition-all hover:scale-105",
                                        isCorrect
                                          ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border-emerald-500/40"
                                          : "bg-rose-500/15 text-rose-800 dark:text-rose-200 border-rose-500/40",
                                        isCurrentUser && "ring-2 ring-primary ring-offset-1 font-bold"
                                      )}
                                    >
                                      <Avatar className="h-4 w-4 shrink-0">
                                        {canViewUserAvatar(c.profile?.avatar_url, c.user_id || c.profile?.id, user?.id, user?.user_metadata?.role) && c.profile?.avatar_url && (
                                          <AvatarImage src={c.profile.avatar_url} />
                                        )}
                                        <AvatarFallback className="text-[9px] bg-primary/20 text-primary font-bold">
                                          {(firstName || "?")[0]?.toUpperCase()}
                                        </AvatarFallback>
                                      </Avatar>
                                      <span className="truncate max-w-[120px]">
                                        {firstName}
                                      </span>
                                      {isCurrentUser && (
                                        <span className="text-[10px] opacity-85 font-bold">({t("you") || "You"})</span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {q.explanation && (
                      <div className="mt-2.5 p-2 sm:p-2.5 bg-muted/40 rounded-md text-xs text-muted-foreground">
                        <span className="font-semibold text-foreground">{t("explanationColon") || "Explanation:"} </span>
                        {q.explanation}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Individual Results Review */}
        {(viewMode === "all" || viewMode === "individual") && visibleCompletedParticipants.length > 0 && (
          <div>
            <h2 className="font-semibold text-sm mb-3 flex items-center gap-2">
              <Trophy className="h-4 w-4 text-primary" />
              <span>{t("individualResults") || "Individual Participant Answers"}</span>
            </h2>

            {/* Participant tabs */}
            <div className="flex gap-1.5 overflow-x-auto mb-3 pb-1">
              {visibleCompletedParticipants.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedParticipantId(p.user_id)}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border",
                    selectedParticipantId === p.user_id
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-muted text-muted-foreground border-transparent hover:bg-muted/80"
                  )}
                >
                  <ProfileAvatar profile={p.profile} size="h-4 w-4" />
                  <span>{p.profile?.full_name || p.profile?.username}</span>
                </button>
              ))}
            </div>

            {/* Selected participant's review */}
            {selectedParticipant && !selectedParticipant.results_hidden && selectedParticipantAttempt && (() => {
              const partAnsweredCount = (selectedParticipantAttempt.answers || []).filter(
                (a) => Boolean(a?.selected_answer)
              ).length;
              const partIsCheating = selectedParticipantAttempt.submission_reason === "cheating_violation";

              return (
                <div className="rounded-xl border bg-card p-3.5 sm:p-4 shadow-xs">
                  <div className="flex items-center gap-3 mb-4 pb-3 border-b">
                    <ProfileAvatar profile={selectedParticipant?.profile} size="h-10 w-10" />
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm truncate">
                        {selectedParticipant?.profile?.full_name || selectedParticipant?.profile?.username}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {selectedParticipantAttempt.correct_answers}/{selectedParticipantAttempt.total_questions} {t("correct") || "correct"} ·{" "}
                        {selectedParticipantAttempt.score_percentage}% ·{" "}
                        {formatDuration(selectedParticipantAttempt.duration_seconds)}
                      </p>
                    </div>
                    <Badge
                      variant={selectedParticipantAttempt.score_percentage >= 50 ? "default" : "destructive"}
                      className="text-xs font-semibold"
                    >
                      {selectedParticipantAttempt.score_percentage >= 50 ? (t("passed") || "Passed") : (t("failed") || "Failed")}
                    </Badge>
                  </div>

                  {partAnsweredCount === 0 ? (
                    <div
                      className={cn(
                        "rounded-xl border-2 p-4 space-y-2",
                        partIsCheating
                          ? "border-orange-500/40 bg-orange-500/5"
                          : "border-amber-500/35 bg-amber-500/5"
                      )}
                    >
                      <h4
                        className={cn(
                          "text-sm font-bold",
                          partIsCheating
                            ? "text-orange-600 dark:text-orange-400"
                            : "text-amber-600 dark:text-amber-400"
                        )}
                      >
                        {partIsCheating
                          ? (t("examSubmittedDueToCheating") || "Exam Submitted Due to Exam Violations")
                          : (t("noQuestionsAnsweredTitle") || "Incomplete Exam — 0 Questions Answered")}
                      </h4>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {partIsCheating
                          ? `This exam was automatically submitted with 0 answered questions due to exam security violations${selectedParticipantAttempt.violation_summary ? ` (${selectedParticipantAttempt.violation_summary})` : ""}.`
                          : selectedParticipantAttempt.submission_reason === "page_closed"
                          ? "This exam ended with 0 answered questions because the exam window or tab was closed before any answer was selected."
                          : selectedParticipantAttempt.submission_reason === "time_expired"
                          ? "This exam ended with 0 answered questions because the exam timer expired before any answer was selected."
                          : (t("noQuestionsAnsweredExplanation") || "No questions were answered in this exam session, so question history details are not stored.")}
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Question filter */}
                      <div className="flex gap-1 mb-3">
                        {(["all", "correct", "incorrect", "unanswered"] as const).map((f) => (
                          <button
                            key={f}
                            onClick={() => setQuestionFilter(f)}
                            className={cn(
                              "px-2.5 py-1 rounded-md text-xs font-medium transition-colors",
                              questionFilter === f ? "bg-muted text-foreground font-semibold" : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {f === "all" ? (t("all") || "All") : f === "correct" ? (t("correct") || "Correct") : f === "incorrect" ? (t("incorrect") || "Incorrect") : (t("unanswered") || "Unanswered")}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-2">
                        {loadingQuestions && questions.length === 0 ? (
                          <div className="p-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin text-primary" />
                            <span>{t("loading") || "Loading exam questions..."}</span>
                          </div>
                        ) : filteredQuestions.length > 0 ? (
                          filteredQuestions.map((q, qIdx) => {
                            const answer = selectedParticipantAttempt.answers?.find(
                              (a) => String(a.question_id) === String(q.id)
                            );
                            const isCorrect = answer?.is_correct;
                            const selectedOption = answer?.selected_answer;

                            return (
                              <div
                                key={q.id}
                                className={cn(
                                  "rounded-lg border p-2.5 sm:p-3 transition-colors",
                                  isCorrect === true
                                    ? "border-emerald-500/40 bg-emerald-500/5"
                                    : isCorrect === false
                                    ? "border-rose-500/40 bg-rose-500/5"
                                    : "border-border bg-card"
                                )}
                              >
                                <div className="flex items-start gap-2">
                                  <span className="text-xs font-bold text-muted-foreground mt-0.5">{qIdx + 1}.</span>
                                  <div className="flex-1 min-w-0">
                                    <p className="text-xs sm:text-sm font-medium leading-snug">{q.question}</p>
                                    {q.question_image && (
                                      <div className="my-2 rounded-md overflow-hidden border max-w-md">
                                        <SmartImage
                                          src={q.question_image}
                                          alt=""
                                          className="w-full h-36 object-contain bg-muted/20"
                                        />
                                      </div>
                                    )}
                                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                                      {isCorrect === true && (
                                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                                          <CheckCircle className="h-3.5 w-3.5" />
                                          <span>{selectedOption ? `${t("answer") || "Answer"}: ${selectedOption}` : t("correct") || "Correct"}</span>
                                        </span>
                                      )}
                                      {isCorrect === false && (
                                        <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
                                          <XCircle className="h-3.5 w-3.5" />
                                          <span>{selectedOption ? `${t("yourAnswer") || "Selected"}: ${selectedOption}` : t("unanswered") || "Unanswered"}</span>
                                        </span>
                                      )}
                                      <span className="text-muted-foreground">•</span>
                                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                        {t("correctAnswer") || "Correct Answer"}: {q.correct_answer}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          (selectedParticipantAttempt.answers || [])
                            .filter((a) => {
                              if (questionFilter === "all") return true;
                              if (questionFilter === "correct") return a.is_correct === true;
                              if (questionFilter === "incorrect") return !a.is_correct && a.selected_answer !== null;
                              if (questionFilter === "unanswered") return !a.selected_answer;
                              return true;
                            })
                            .map((ans, qIdx) => (
                              <div
                                key={ans.question_id || qIdx}
                                className={cn(
                                  "rounded-lg border p-2.5 sm:p-3 transition-colors",
                                  ans.is_correct
                                    ? "border-emerald-500/40 bg-emerald-500/5"
                                    : ans.selected_answer
                                    ? "border-rose-500/40 bg-rose-500/5"
                                    : "border-border bg-card"
                                )}
                              >
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="font-semibold text-foreground">Question {qIdx + 1}</span>
                                  <span className="text-muted-foreground">
                                    {ans.selected_answer
                                      ? `${t("yourAnswer") || "Selected"}: ${ans.selected_answer}`
                                      : t("unanswered") || "Unanswered"}
                                  </span>
                                </div>
                              </div>
                            ))
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
}
