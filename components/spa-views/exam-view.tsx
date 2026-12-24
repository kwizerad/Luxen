"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Lock, ArrowRight, Search, Clock, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { preloadImages } from "@/components/smart-image";
import { Watermark } from "@/components/watermark";
import { ExamReview } from "@/components/exam-review";
import { GroupExamCreation } from "@/components/group-exam-creation";
import { GroupExamLobby } from "@/components/group-exam-lobby";
import { GroupExamResults } from "@/components/group-exam-results";
import { ExamCategorySkeleton, ExamChoiceSkeleton } from "@/components/skeletons";
import { ExamStartVerificationCard } from "@/components/exam-start-verification-card";
import { OSExamLauncher } from "@/components/os-exam/os-exam-launcher";
import { ScenarioPracticeHub } from "@/components/scenario-practice/scenario-practice-hub";
import { SCENARIO_PUZZLES } from "@/lib/scenario-practice/catalog";
import {
  OSExamWorkspace,
  type TakeExamQuestion,
  type TakeExamResponse,
  type UserAnswer,
} from "@/components/os-exam/os-exam-workspace";
import {
  useExamAnticheat,
  type SubmissionReason,
} from "@/hooks/use-exam-anticheat";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import {
  getCachedGroupExamEnabled,
  getCachedScenarioPuzzlesConfig,
  getScenarioPuzzlesConfig,
  isGroupExamEnabled,
  isStandaloneExamEnabled,
  type ScenarioPuzzlesConfig,
} from "@/lib/feature-flags";
import { authFetch, secureApiPost } from "@/lib/e2e-crypto";
import {
  DEFAULT_SECURITY_SETTINGS,
  getSecuritySettings,
  type SecuritySettings,
} from "@/lib/security-config";
import { createClient } from "@/lib/supabase/client";
import { EXTERNAL_EXAM_CATEGORY_ID } from "@/lib/supabase/external";
import {
  createExamAttempt,
  getExamCategories,
  getExamForTaking,
  getExamSavingConfig,
} from "@/lib/supabase/queries";
import {
  pickDefaultExamCategory,
  prioritizeRwandaPvsCategories,
  normalizeCanonicalExamLanguage,
  normalizeExamLanguage,
  inferCanonicalLanguageFromQuestions,
  type CanonicalExamLanguage,
} from "@/lib/exam-settings";
import {
  getBrowserExamRecordsAsync,
  saveBrowserExamAttempt,
} from "@/lib/browser-exam-history";
import {
  collectMissedQuestionsForUser,
  recordMistakePracticeOutcome,
} from "@/lib/missed-questions-practice";
import {
  computeRnpReadiness,
  estimateCurriculumCoveragePct,
  type RnpReadinessReport,
} from "@/lib/rnp-readiness";
import { MistakeBankModal } from "@/components/exam/mistake-bank-panel";
import type {
  ExamAttempt,
  ExamCategory,
  ExamQuestion,
} from "@/lib/database.types";
import {
  invalidateStudentDashboardCache,
  invalidateStudentExamHistoryCache,
  studentCache,
} from "@/lib/student-cache";
import { getIsOfflineNow, useIsOffline } from "@/lib/offline-status";
import {
  OFFLINE_MIN_VIEWED_QUESTIONS,
  getOfflineRepeatQuestions,
  recordViewedQuestions,
  useOfflineVault,
} from "@/lib/offline-vault";
import { isUUID } from "@/lib/utils";
import { toast } from "sonner";

interface ExamMetaCache {
  hasExamHistory: boolean;
  standaloneEnabled: boolean;
  groupExamEnabled: boolean;
  securitySettings: SecuritySettings;
}

interface ActiveExamSessionCache {
  exam: TakeExamResponse;
  categoryId: string;
  selectedExamLanguage: string;
  currentIndex: number;
  examStartTime: number;
  expiresAt: number;
  userAnswers: Record<string, UserAnswer>;
}

export interface ExamViewProps {
  navigate: (
    view: string,
    params?: Record<string, string>,
    options?: { replace?: boolean; fallback?: string }
  ) => void;
  params?: URLSearchParams;
}

function buildFallbackCategory(language: string): ExamCategory {
  const now = new Date().toISOString();
  const isFr = language === "French" || language === "fr";
  const isEn = language === "English" || language === "en";
  return {
    id: EXTERNAL_EXAM_CATEGORY_ID,
    name: "Rwanda PVS Exam",
    description: isFr
      ? "Examen blanc officiel sur le code de la route et la signalisation au Rwanda"
      : isEn
      ? "Official Traffic Rules & Road Signs Mock Exam"
      : "Ikizamini cy'imyitozo cy'amategeko y'umuhanda n'ibyapa mu Rwanda",
    created_by: "system",
    is_published: true,
    duration_minutes: 20,
    question_count: 20,
    created_at: now,
    updated_at: now,
  };
}

export function ExamView({ navigate, params }: ExamViewProps) {
  const { t, language } = useLanguage();
  const { user, loading: authLoading } = useAuth();
  const isOffline = useIsOffline();
  const { vault: offlineVault, summary: offlineVaultSummary } = useOfflineVault(user?.id);

  const paramChallengeId = params?.get("challenge_id") || "";
  const paramCategoryId = params?.get("category_id") || "";
  const paramMode = params?.get("mode") || "";
  const paramFrom = params?.get("from") || "";
  const paramLanguage = params?.get("language") || "";

  const catCacheKey = `exam_categories_${language || "Kinyarwanda"}`;
  const hotCategories = studentCache.getHot<ExamCategory[]>(catCacheKey, { tier: "public" });
  const hotMeta = user?.id
    ? studentCache.getHot<ExamMetaCache>("exam_meta", { tier: "private", userId: user.id })
    : null;

  const [categories, setCategories] = useState<ExamCategory[]>(hotCategories || []);
  const [categoryId, setCategoryId] = useState<string>(paramCategoryId);
  const [challengeId, setChallengeId] = useState<string>(paramChallengeId);
  const [loadingCategories, setLoadingCategories] = useState(!hotCategories);

  const cachedGroup = getCachedGroupExamEnabled();
  const [accessChecked, setAccessChecked] = useState(Boolean(hotMeta));
  const [standaloneEnabled, setStandaloneEnabled] = useState(hotMeta?.standaloneEnabled ?? true);
  const [groupExamEnabled, setGroupExamEnabled] = useState(
    hotMeta?.groupExamEnabled ?? (cachedGroup !== null ? cachedGroup : true)
  );
  const [hasExamHistory, setHasExamHistory] = useState(hotMeta?.hasExamHistory ?? false);

  const cachedScenarioCfg = getCachedScenarioPuzzlesConfig();
  const [scenarioConfig, setScenarioConfig] = useState<ScenarioPuzzlesConfig>(
    cachedScenarioCfg || { enabled: false, disabledIds: [], verifiedIds: [] }
  );

  const [examMode, setExamMode] = useState<"launcher" | "group" | "lobby" | "scenario">(
    paramChallengeId ? "lobby" : paramMode === "group" ? "group" : "launcher"
  );
  const [selectedExamLanguage, setSelectedExamLanguage] =
    useState<string>(() =>
      paramLanguage ? normalizeExamLanguage(paramLanguage) : "Kinyarwanda"
    );
  const [pendingStartExam, setPendingStartExam] = useState<{
    categoryId: string;
    language: string;
  } | null>(null);

  const [pendingResumeSession, setPendingResumeSession] =
    useState<ActiveExamSessionCache | null>(null);
  const [pendingTranslationIds, setPendingTranslationIds] = useState<string[]>([]);
  const [missedQuestionsCount, setMissedQuestionsCount] = useState(0);
  const [showMistakeBank, setShowMistakeBank] = useState(false);

  useEffect(() => {
    try {
      if (typeof window !== "undefined" && sessionStorage.getItem("navo_open_mistake_bank") === "true") {
        sessionStorage.removeItem("navo_open_mistake_bank");
        setShowMistakeBank(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);
  const [readinessReport, setReadinessReport] = useState<RnpReadinessReport | null>(null);
  const [isMissedPractice, setIsMissedPractice] = useState(false);
  const [isOfflineRepeatPractice, setIsOfflineRepeatPractice] = useState(false);

  const [loadingExam, setLoadingExam] = useState(false);
  const [submittingExam, setSubmittingExam] = useState(false);
  const [exam, setExam] = useState<TakeExamResponse | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [examStartTime, setExamStartTime] = useState<number | null>(null);
  const [userAnswers, setUserAnswers] = useState<Record<string, UserAnswer>>(
    {}
  );
  const [showResults, setShowResults] = useState(false);
  const [examResult, setExamResult] = useState<ExamAttempt | null>(null);
  const [isSoloGroupAttempt, setIsSoloGroupAttempt] = useState(false);
  const [shareGroupResults, setShareGroupResults] = useState(true);
  const [securitySettings, setSecuritySettings] = useState<SecuritySettings>(
    hotMeta?.securitySettings || DEFAULT_SECURITY_SETTINGS
  );

  // Dialog states
  const [showPreSubmitModal, setShowPreSubmitModal] = useState(false);
  const [showAlert, setShowAlert] = useState(false);
  const [alertTitle, setAlertTitle] = useState("");
  const [alertMessage, setAlertMessage] = useState("");
  const [alertType, setAlertType] = useState<
    "info" | "warning" | "error" | "success"
  >("info");
  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmTitle, setConfirmTitle] = useState("");
  const [confirmMessage, setConfirmMessage] = useState("");
  const [confirmCallback, setConfirmCallback] = useState<(() => void) | null>(
    null
  );

  const startingExamRef = useRef(false);
  const submittingExamRef = useRef(false);
  const showResultsRef = useRef(false);
  const handleSubmitExamRef = useRef<
    ((isAutoSubmit?: boolean, reason?: SubmissionReason) => Promise<void>) | null
  >(null);
  const resetRef = useRef<(() => void) | null>(null);

  const anticheat = useExamAnticheat({
    isActive: Boolean(exam && !showResults),
    showResults,
    securitySettings,
    onAutoSubmit: (reason) => {
      void handleSubmitExamRef.current?.(true, reason);
    },
  });

  const activeExamRef = useRef(false);
  activeExamRef.current = Boolean(exam);
  const hasCancelledChallengeRef = useRef<string | null>(null);
  const examSessionTokenRef = useRef(0);
  const joinedChallengeRef = useRef<string>("");
  const missedAutoStartedRef = useRef(false);
  const recordedQuestionIdsRef = useRef<Set<string>>(new Set());

  // Hydrate encrypted exam metadata & flags immediately, then sync in background
  useEffect(() => {
    if (typeof window === "undefined" || authLoading) return;
    let active = true;

    const hydrateAndSyncAccess = async () => {
      if (user?.id) {
        const persistedMeta = await studentCache.read<ExamMetaCache>("exam_meta", {
          tier: "private",
          userId: user.id,
          maxAgeMs: 180 * 24 * 60 * 60 * 1000,
        });
        if (active && persistedMeta?.data) {
          setStandaloneEnabled(persistedMeta.data.standaloneEnabled);
          setGroupExamEnabled(persistedMeta.data.groupExamEnabled);
          setHasExamHistory(persistedMeta.data.hasExamHistory);
          if (persistedMeta.data.securitySettings) {
            setSecuritySettings(persistedMeta.data.securitySettings);
          }
          setAccessChecked(true);
        }
      }

      if (getIsOfflineNow()) {
        if (active) setAccessChecked(true);
        return;
      }

      Promise.all([
        isStandaloneExamEnabled(),
        isGroupExamEnabled(),
        getScenarioPuzzlesConfig(true),
      ])
        .then(([standalone, group, scenarioCfg]) => {
          if (!active) return;
          setStandaloneEnabled(standalone);
          setGroupExamEnabled(group);
          setScenarioConfig(scenarioCfg);
          setAccessChecked(true);
          const urlP = new URLSearchParams(window.location.search);
          const rMode = paramMode || urlP.get("mode") || "";
          const pubCount = SCENARIO_PUZZLES.filter(
            (p) => !scenarioCfg.disabledIds.includes(p.id)
          ).length;
          if (rMode === "scenario" && (!scenarioCfg.enabled || pubCount === 0)) {
            setExamMode("launcher");
          } else if (rMode === "scenario" && scenarioCfg.enabled && pubCount > 0 && !activeExamRef.current) {
            setExamMode("scenario");
          }
          if (user?.id) {
            const prev = studentCache.getHot<ExamMetaCache>("exam_meta", {
              tier: "private",
              userId: user.id,
            });
            void studentCache.write<ExamMetaCache>(
              "exam_meta",
              {
                hasExamHistory: prev?.hasExamHistory ?? hasExamHistory,
                standaloneEnabled: standalone,
                groupExamEnabled: group,
                securitySettings: prev?.securitySettings ?? securitySettings,
              },
              { tier: "private", userId: user.id, category: "exam_meta" }
            );
          }
        })
        .catch(() => {
          if (active) setAccessChecked(true);
        });
    };

    void hydrateAndSyncAccess();

    const handleConfigUpdate = () => {
      void getScenarioPuzzlesConfig(true).then((cfg) => {
        if (!active) return;
        setScenarioConfig(cfg);
        const pubCount = SCENARIO_PUZZLES.filter((p) => !cfg.disabledIds.includes(p.id)).length;
        if (!cfg.enabled || pubCount === 0) {
          setExamMode((prev) => (prev === "scenario" ? "launcher" : prev));
        }
      });
    };
    window.addEventListener("system-config-updated", handleConfigUpdate);

    // Never disrupt or reset an active exam when auth or URL ticks update
    if (activeExamRef.current) {
      return () => {
        active = false;
        window.removeEventListener("system-config-updated", handleConfigUpdate);
      };
    }

    const urlParams = new URLSearchParams(window.location.search);
    const resolvedChallengeId =
      paramChallengeId || urlParams.get("challenge_id") || "";
    const resolvedCategoryId =
      paramCategoryId || urlParams.get("category_id") || "";
    const resolvedMode = paramMode || urlParams.get("mode") || "";
    const resolvedLanguage = paramLanguage || urlParams.get("language") || "";

    const cachedCfg = getCachedScenarioPuzzlesConfig();
    const cachedPubCount = cachedCfg
      ? SCENARIO_PUZZLES.filter((p) => !cachedCfg.disabledIds.includes(p.id)).length
      : 0;

    if (
      resolvedChallengeId &&
      resolvedChallengeId !== hasCancelledChallengeRef.current
    ) {
      setChallengeId(resolvedChallengeId);
      setExamMode("lobby");
    } else if (resolvedMode === "group") {
      setExamMode("group");
    } else if (resolvedMode === "scenario" && cachedCfg?.enabled && cachedPubCount > 0) {
      setExamMode("scenario");
    } else if (!challengeId) {
      setExamMode("launcher");
    }

    if (resolvedCategoryId) {
      setCategoryId(resolvedCategoryId);
    }
    if (resolvedLanguage) {
      const normalized = normalizeExamLanguage(resolvedLanguage);
      setSelectedExamLanguage(normalized);
    }

    return () => {
      active = false;
      window.removeEventListener("system-config-updated", handleConfigUpdate);
    };
  }, [authLoading, user?.id, paramChallengeId, paramCategoryId, paramMode, paramLanguage]);

  // If arriving with challengeId via invite link, auto-join and resolve category & language
  useEffect(() => {
    if (!challengeId || getIsOfflineNow()) return;
    let active = true;
    const ensureJoinedAndFetchDetails = async () => {
      if (user?.id && joinedChallengeRef.current !== challengeId) {
        joinedChallengeRef.current = challengeId;
        await authFetch(`/api/exam-challenges/${challengeId}/join`, {
          method: "POST",
        }).catch(() => null);
      }

      const supabase = createClient();
      const { data } = await supabase
        .from("exam_challenges")
        .select("*")
        .eq("id", challengeId)
        .maybeSingle();
      if (!active) return;
      if (data?.category_id && !categoryId) {
        setCategoryId(data.category_id);
      }
      if ((data as any)?.language) {
        const normalized = normalizeExamLanguage((data as any).language);
        setSelectedExamLanguage(normalized);
      } else {
        try {
          const chRes = await authFetch(`/api/exam-challenges/${challengeId}`);
          if (chRes.ok) {
            const chData = await chRes.json();
            if (active && chData?.challenge?.language) {
              setSelectedExamLanguage(normalizeExamLanguage(chData.challenge.language));
            }
          }
        } catch {}
      }
    };
    void ensureJoinedAndFetchDetails();
    return () => {
      active = false;
    };
  }, [challengeId, user?.id]);

  // Check if student has past exam history, mistake bank count, and RNP Readiness metrics
  const refreshReadinessAndMistakes = useCallback(async () => {
    if (typeof window === "undefined" || !user?.id) return;
    const offlineNow = getIsOfflineNow();
    const supabase = createClient();
    const [res1, res2, browserRecordsRes, cachedHistoryRes, missedPool, curriculumPctRes] =
      await Promise.allSettled([
        offlineNow
          ? Promise.resolve({ count: 0 })
          : supabase
              .from("exam_attempts")
              .select("*", { count: "exact", head: true })
              .eq("user_id", user.id),
        offlineNow
          ? Promise.resolve({ count: 0 })
          : supabase
              .from("module_exam_attempts")
              .select("*", { count: "exact", head: true })
              .eq("user_id", user.id),
        getBrowserExamRecordsAsync(user.id),
        studentCache.read<{ attempts: ExamAttempt[] }>("exam_history_v3", {
          tier: "private",
          userId: user.id,
          maxAgeMs: 180 * 24 * 60 * 60 * 1000,
        }),
        collectMissedQuestionsForUser(user.id, 50, { hydrateRemote: false }),
        estimateCurriculumCoveragePct(user.id),
      ]);

    const count1 = res1.status === "fulfilled" ? (res1.value.count ?? 0) : 0;
    const count2 = res2.status === "fulfilled" ? (res2.value.count ?? 0) : 0;
    const browserRecords =
      browserRecordsRes.status === "fulfilled" ? browserRecordsRes.value || [] : [];
    const hasLocal = browserRecords.length > 0;
    const missedTotal =
      missedPool.status === "fulfilled" ? missedPool.value.totalMissedCount : 0;
    setMissedQuestionsCount(missedTotal);

    const hasHistory = hasLocal || count1 + count2 > 0;
    setHasExamHistory(hasHistory);

    const mergedById = new Map<string, ExamAttempt>();
    for (const rec of browserRecords) {
      if (rec?.attempt?.id) mergedById.set(String(rec.attempt.id), rec.attempt);
    }
    const cachedList =
      cachedHistoryRes.status === "fulfilled" ? cachedHistoryRes.value?.data?.attempts || [] : [];
    for (const att of cachedList) {
      if (att?.id && !mergedById.has(String(att.id))) {
        mergedById.set(String(att.id), att);
      }
    }

    const curriculumPct =
      curriculumPctRes.status === "fulfilled" ? curriculumPctRes.value : 0;

    setReadinessReport(
      computeRnpReadiness({
        attempts: Array.from(mergedById.values()),
        unresolvedMistakes: missedTotal,
        curriculumPct,
        language,
      })
    );

    const prev = studentCache.getHot<ExamMetaCache>("exam_meta", {
      tier: "private",
      userId: user.id,
    });
    void studentCache.write<ExamMetaCache>(
      "exam_meta",
      {
        hasExamHistory: hasHistory,
        standaloneEnabled: prev?.standaloneEnabled ?? standaloneEnabled,
        groupExamEnabled: prev?.groupExamEnabled ?? groupExamEnabled,
        securitySettings: prev?.securitySettings ?? securitySettings,
      },
      { tier: "private", userId: user.id, category: "exam_meta" }
    );
  }, [user?.id, language, standaloneEnabled, groupExamEnabled, securitySettings]);

  useEffect(() => {
    void refreshReadinessAndMistakes();
  }, [refreshReadinessAndMistakes]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onMistakesUpdated = () => {
      void refreshReadinessAndMistakes();
    };
    window.addEventListener("navo-mistake-bank-updated", onMistakesUpdated);
    return () => {
      window.removeEventListener("navo-mistake-bank-updated", onMistakesUpdated);
    };
  }, [refreshReadinessAndMistakes]);

  // Load published exam categories (public unencrypted catalog with SWR)
  useEffect(() => {
    if (typeof window === "undefined" || !accessChecked) return;
    let active = true;

    const loadInitialData = async () => {
      const cached = await studentCache.read<ExamCategory[]>(catCacheKey, {
        tier: "public",
        maxAgeMs: 180 * 24 * 60 * 60 * 1000,
      });

      if (active && cached?.data?.length) {
        setCategories(prioritizeRwandaPvsCategories(cached.data));
        setLoadingCategories(false);
      } else if (active && categories.length === 0) {
        setLoadingCategories(!getIsOfflineNow());
      }

      if (getIsOfflineNow()) {
        if (active && !cached?.data?.length && categories.length === 0) {
          setCategories([buildFallbackCategory(language)]);
        }
        if (active) setLoadingCategories(false);
        return;
      }

      try {
        const data = await getExamCategories();
        const cats = data.categories || [];
        const resolved = prioritizeRwandaPvsCategories(
          cats.length === 0 ? [buildFallbackCategory(language)] : cats
        );
        if (active) {
          setCategories(resolved);
          setLoadingCategories(false);
        }
        void studentCache.write(catCacheKey, resolved, {
          tier: "public",
          category: "exam_categories",
        });
      } catch (error) {
        console.error("[ExamView] Error loading exam categories:", error);
        if (active && categories.length === 0) {
          setCategories([buildFallbackCategory(language)]);
        }
      } finally {
        if (active) {
          setLoadingCategories(false);
        }
      }
    };

    void loadInitialData();
    return () => {
      active = false;
    };
  }, [accessChecked, language, catCacheKey]);

  // Load official exam security settings once when access is verified
  useEffect(() => {
    if (typeof window === "undefined" || !accessChecked || getIsOfflineNow()) return;
    getSecuritySettings("official")
      .then((settings) => {
        setSecuritySettings(settings);
        if (user?.id) {
          const prev = studentCache.getHot<ExamMetaCache>("exam_meta", {
            tier: "private",
            userId: user.id,
          });
          void studentCache.write<ExamMetaCache>(
            "exam_meta",
            {
              hasExamHistory: prev?.hasExamHistory ?? hasExamHistory,
              standaloneEnabled: prev?.standaloneEnabled ?? standaloneEnabled,
              groupExamEnabled: prev?.groupExamEnabled ?? groupExamEnabled,
              securitySettings: settings,
            },
            { tier: "private", userId: user.id, category: "exam_meta" }
          );
        }
      })
      .catch((error) => {
        console.error("[ExamView] Failed to load security settings:", error);
      });
  }, [accessChecked, user?.id]);

  // Check for resumable solo active exam session and prompt user cleanly instead of hijacking language switcher
  const restoredSessionRef = useRef(false);
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !accessChecked ||
      !user?.id ||
      restoredSessionRef.current ||
      exam ||
      showResults ||
      challengeId ||
      paramChallengeId ||
      paramMode === "group" ||
      paramMode === "missed"
    ) {
      return;
    }
    restoredSessionRef.current = true;
    let active = true;

    const restoreSession = async () => {
      const snapshot = await studentCache.read<ActiveExamSessionCache>("exam_active_session", {
        tier: "private",
        userId: user.id,
        maxAgeMs: 60 * 60 * 1000,
      });
      if (!active || !snapshot?.data) return;
      const saved = snapshot.data;
      const remainingSeconds = Math.floor((saved.expiresAt - Date.now()) / 1000);
      if (remainingSeconds <= 15 || !saved.exam?.questions?.length) {
        void studentCache.remove("exam_active_session", { tier: "private", userId: user.id });
        return;
      }

      setPendingResumeSession(saved);
    };

    void restoreSession();
    return () => {
      active = false;
    };
  }, [accessChecked, user?.id, exam, showResults, challengeId, paramChallengeId, paramMode]);

  // Persist encrypted snapshot of active solo mock exam answers/position
  useEffect(() => {
    if (!user?.id || !exam || showResults || challengeId || isMissedPractice || isOfflineRepeatPractice || !examStartTime) return;
    const durationSec = (exam.settings?.duration_minutes ?? 20) * 60;
    const expiresAt = examStartTime + durationSec * 1000;
    if (expiresAt <= Date.now()) return;

    void studentCache.write<ActiveExamSessionCache>(
      "exam_active_session",
      {
        exam,
        categoryId: exam.categoryId,
        selectedExamLanguage,
        currentIndex,
        examStartTime,
        expiresAt,
        userAnswers,
      },
      { tier: "private", userId: user.id, category: "exam_session" }
    );
  }, [user?.id, exam, showResults, challengeId, isMissedPractice, examStartTime, selectedExamLanguage, currentIndex, userAnswers]);

  // Auto-select Rwanda PVS Exam category by default when none selected yet
  useEffect(() => {
    if (!loadingCategories && categories.length > 0 && !categoryId && !exam) {
      const def = pickDefaultExamCategory(categories);
      if (def?.id) {
        setCategoryId(def.id);
      }
    }
  }, [loadingCategories, categories, categoryId, exam]);

  // Keep sessionStorage exam-active flag strictly in sync with active exam state
  useEffect(() => {
    if (typeof window === "undefined") return;
    const isInProgress = Boolean(exam && !showResults);
    if (isInProgress) {
      sessionStorage.setItem("exam-active", "true");
    } else {
      sessionStorage.removeItem("exam-active");
    }
    window.dispatchEvent(new CustomEvent("exam-state-change"));
  }, [exam, showResults]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("exam-active");
        window.dispatchEvent(new CustomEvent("exam-state-change"));
      }
    };
  }, []);

  // Prevent browser back/forward cache leaving stale results screen
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePageShow = (e: PageTransitionEvent) => {
      if (e.persisted && showResultsRef.current) {
        resetRef.current?.();
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  // Lock history back when viewing results so student returns cleanly to OS Exam Center
  useEffect(() => {
    if (typeof window === "undefined" || !accessChecked || !showResults) return;
    for (let i = 0; i < 3; i++) {
      window.history.pushState(
        { resultsBuffer: true, index: i },
        "",
        window.location.href
      );
    }
    const handlePopState = () => {
      resetRef.current?.();
      window.history.replaceState(
        { categoriesBuffer: true },
        "",
        window.location.href
      );
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [accessChecked, showResults]);

  // Handle SPA back requests cleanly inside OS window
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleRequestBack = (e: Event) => {
      if (exam && !showResults) {
        e.preventDefault();
        return;
      }
      if (showResults) {
        e.preventDefault();
        resetRef.current?.();
        return;
      }
      if (!exam && (examMode === "group" || examMode === "lobby" || examMode === "scenario")) {
        e.preventDefault();
        setChallengeId("");
        setExamMode("launcher");
      }
    };
    window.addEventListener("app:request-back", handleRequestBack);
    return () =>
      window.removeEventListener("app:request-back", handleRequestBack);
  }, [exam, showResults, examMode]);

  const activeQuestion = useMemo<TakeExamQuestion | null>(() => {
    if (!exam?.questions?.length) return null;
    const safeIdx = Math.min(Math.max(0, currentIndex), exam.questions.length - 1);
    return exam.questions[safeIdx] ?? null;
  }, [exam, currentIndex]);

  useEffect(() => {
    if (!user?.id || !activeQuestion || showResults || getIsOfflineNow()) return;
    const qId = String(activeQuestion.id || "");
    if (!qId || recordedQuestionIdsRef.current.has(qId)) return;
    recordedQuestionIdsRef.current.add(qId);
    const examLangName = normalizeCanonicalExamLanguage(selectedExamLanguage || language);
    void recordViewedQuestions(user.id, [{ ...activeQuestion, language: examLangName }]);
  }, [user?.id, activeQuestion, showResults, selectedExamLanguage, language]);

  const handleSelectAnswer = useCallback(
    (answer: "A" | "B" | "C" | "D") => {
      if (!activeQuestion) return;
      setUserAnswers((prev) => ({
        ...prev,
        [activeQuestion.id]: {
          questionId: activeQuestion.id,
          selectedAnswer: answer,
          timeStarted: prev[activeQuestion.id]?.timeStarted || Date.now(),
        },
      }));
    },
    [activeQuestion]
  );

  // Desktop keyboard navigation (Left/Right + A-D/1-4)
  useEffect(() => {
    if (typeof window === "undefined" || !exam || showResults) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setCurrentIndex((i) =>
          Math.min((exam?.questions.length || 1) - 1, i + 1)
        );
      } else if (activeQuestion) {
        if (["a", "A", "1"].includes(e.key)) handleSelectAnswer("A");
        else if (["b", "B", "2"].includes(e.key)) handleSelectAnswer("B");
        else if (["c", "C", "3"].includes(e.key)) handleSelectAnswer("C");
        else if (["d", "D", "4"].includes(e.key)) handleSelectAnswer("D");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [exam, showResults, activeQuestion, handleSelectAnswer]);

  // Horizontal touch / trackpad swipe navigation between questions
  useEffect(() => {
    if (typeof window === "undefined" || !exam || showResults) return;

    let startX: number | null = null;
    let startY: number | null = null;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (startX === null || startY === null || e.changedTouches.length !== 1)
        return;
      const deltaX = startX - e.changedTouches[0].clientX;
      const deltaY = startY - e.changedTouches[0].clientY;
      if (Math.abs(deltaX) > Math.abs(deltaY) * 1.3 && Math.abs(deltaX) > 40) {
        if (deltaX > 0) {
          setCurrentIndex((i) => Math.min(exam.questions.length - 1, i + 1));
        } else {
          setCurrentIndex((i) => Math.max(0, i - 1));
        }
      }
      startX = null;
      startY = null;
    };

    const onWheel = (e: WheelEvent) => {
      if (
        Math.abs(e.deltaX) > 40 &&
        Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5
      ) {
        if (e.deltaX > 0) {
          setCurrentIndex((i) => Math.min(exam.questions.length - 1, i + 1));
        } else {
          setCurrentIndex((i) => Math.max(0, i - 1));
        }
      }
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("wheel", onWheel, { passive: true });

    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("wheel", onWheel);
    };
  }, [exam, showResults]);

  // Countdown timer
  useEffect(() => {
    if (secondsLeft === null || showResults) return;
    if (secondsLeft <= 0) {
      anticheat.submissionReasonRef.current = "time_expired";
      void handleSubmitExamRef.current?.(true, "time_expired");
      return;
    }
    const id = setInterval(
      () => setSecondsLeft((s) => (s === null ? s : Math.max(0, s - 1))),
      1000
    );
    return () => clearInterval(id);
  }, [secondsLeft, showResults, anticheat]);

  const runProgressiveTranslationInBackground = useCallback(
    async (
      sessionToken: number,
      questions: TakeExamQuestion[],
      pendingIds: string[],
      targetLanguage: string
    ) => {
      if (!pendingIds.length) return;
      const pendingSet = new Set(pendingIds.map(String));
      const pendingQuestions = questions.filter((q) => pendingSet.has(String(q.id)));
      if (!pendingQuestions.length) {
        setPendingTranslationIds([]);
        return;
      }

      const CHUNK_SIZE = 6;
      for (let i = 0; i < pendingQuestions.length; i += CHUNK_SIZE) {
        if (examSessionTokenRef.current !== sessionToken) return;
        const chunk = pendingQuestions.slice(i, i + CHUNK_SIZE);
        const chunkIds = chunk.map((q) => String(q.id));
        try {
          const { ok, data } = await secureApiPost("/api/external-courses/exam", {
            action: "translate_questions",
            questions: chunk,
            language: targetLanguage,
            sourceLanguage: "auto",
          });
          if (examSessionTokenRef.current !== sessionToken) return;
          if (ok && Array.isArray(data?.questions)) {
            const byId = new Map<string, any>();
            for (const tq of data.questions) {
              if (tq?.id) byId.set(String(tq.id), tq);
            }
            setExam((prev) =>
              prev
                ? {
                    ...prev,
                    questions: prev.questions.map((q) => {
                      const matched = byId.get(String(q.id));
                      if (!matched) return q;
                      return {
                        ...q,
                        question: matched.question || q.question,
                        option_a: matched.option_a || q.option_a,
                        option_b: matched.option_b || q.option_b,
                        option_c: matched.option_c || q.option_c,
                        option_d: matched.option_d || q.option_d,
                        explanation: matched.explanation ?? q.explanation,
                      };
                    }),
                  }
                : prev
            );
          }
        } catch (bgErr) {
          console.warn("[ExamView] Background translation chunk error:", bgErr);
        } finally {
          if (examSessionTokenRef.current === sessionToken) {
            const doneSet = new Set(chunkIds);
            setPendingTranslationIds((prev) => prev.filter((id) => !doneSet.has(id)));
          }
        }
      }
    },
    []
  );

  const ensureAllQuestionsTranslated = useCallback(
    async (
      questions: TakeExamQuestion[],
      targetLanguage: string,
      pendingIds: string[]
    ): Promise<TakeExamQuestion[]> => {
      if (!questions.length) return questions;
      const pendingSet = new Set(pendingIds.map(String));
      const toTranslate = questions.filter((q) => {
        if (pendingSet.has(String(q.id))) return true;
        if (targetLanguage !== "Kinyarwanda") {
          const detected = inferCanonicalLanguageFromQuestions([q]);
          if (detected !== targetLanguage) return true;
        }
        return false;
      });

      if (toTranslate.length === 0) return questions;

      const translatedMap = new Map<string, any>();
      const CHUNK_SIZE = 10;
      for (let i = 0; i < toTranslate.length; i += CHUNK_SIZE) {
        const chunk = toTranslate.slice(i, i + CHUNK_SIZE);
        try {
          const { ok, data } = await secureApiPost("/api/external-courses/exam", {
            action: "translate_questions",
            questions: chunk,
            language: targetLanguage,
            sourceLanguage: "auto",
          });
          if (ok && Array.isArray(data?.questions)) {
            for (const tq of data.questions) {
              if (tq?.id) translatedMap.set(String(tq.id), tq);
            }
          }
        } catch (err) {
          console.warn("[ExamView] Pre-submit translation flush warning:", err);
        }
      }

      if (translatedMap.size === 0) return questions;
      setPendingTranslationIds([]);
      return questions.map((q) => {
        const matched = translatedMap.get(String(q.id));
        if (!matched) return q;
        return {
          ...q,
          question: matched.question || q.question,
          option_a: matched.option_a || q.option_a,
          option_b: matched.option_b || q.option_b,
          option_c: matched.option_c || q.option_c,
          option_d: matched.option_d || q.option_d,
          explanation: matched.explanation ?? q.explanation,
        };
      });
    },
    []
  );

  // Direct exam start — opens Question 1 immediately in chosen exam language
  const startExam = async (
    catId?: string,
    examLang?: string,
    skipChallengeStart = false
  ) => {
    if (getIsOfflineNow()) {
      toast.info(
        language === "Kinyarwanda" || language === "rw"
          ? "Nta interineti ihari. Ushobora gusubiramo ibibazo wari warabonye gusa."
          : language === "French" || language === "fr"
          ? "Vous êtes hors ligne. Vous pouvez uniquement répéter les questions déjà consultées."
          : "You are offline. New online exams require internet — repeat your viewed questions instead."
      );
      return;
    }
    if (startingExamRef.current) return;
    startingExamRef.current = true;
    const sessionToken = ++examSessionTokenRef.current;

    const activeLang = normalizeExamLanguage(
      examLang || selectedExamLanguage || language || "Kinyarwanda"
    );
    setSelectedExamLanguage(activeLang);
    setPendingResumeSession(null);
    setIsMissedPractice(false);
    setIsOfflineRepeatPractice(false);
    setPendingTranslationIds([]);
    setLoadingExam(true);

    try {
      if (
        securitySettings.violationMeasuresEnabled &&
        securitySettings.fullscreenEnabled
      ) {
        await anticheat.enterFullscreen();
      }

      let targetCategoryId = catId || categoryId;

      if (
        !targetCategoryId ||
        targetCategoryId === "fallback-id" ||
        !isUUID(targetCategoryId)
      ) {
        const matched = categories.find((c) => isUUID(c.id));
        targetCategoryId = matched ? matched.id : EXTERNAL_EXAM_CATEGORY_ID;
        setCategoryId(targetCategoryId);
      }

      const startChallengePromise =
        challengeId && !skipChallengeStart
          ? authFetch(`/api/exam-challenges/${challengeId}/start`, {
              method: "POST",
            }).catch((err) => {
              console.error("[ExamView] Failed to mark challenge active:", err);
              return null;
            })
          : Promise.resolve(null);

      const [, data] = await Promise.all([
        startChallengePromise,
        getExamForTaking(
          targetCategoryId,
          challengeId || undefined,
          activeLang
        ),
      ]);

      if (!data?.questions || data.questions.length === 0) {
        toast.error(
          t("noQuestionsInExam") || "No questions found for this exam category."
        );
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("exam-active");
          window.dispatchEvent(new CustomEvent("exam-state-change"));
        }
        return;
      }

      const imageUrls = data.questions
        .flatMap((q: Record<string, unknown>) => [
          q.question_image,
          q.option_a_image,
          q.option_b_image,
          q.option_c_image,
          q.option_d_image,
        ])
        .filter(Boolean) as string[];
      preloadImages(imageUrls);

      const pendingIds: string[] = Array.isArray((data as TakeExamResponse).pendingTranslationIds)
        ? ((data as TakeExamResponse).pendingTranslationIds || []).map(String)
        : [];

      anticheat.resetSecurity();
      setExam(data as TakeExamResponse);
      setPendingTranslationIds(pendingIds);
      setCurrentIndex(0);
      setSecondsLeft((data.settings?.duration_minutes ?? 20) * 60);
      setExamStartTime(Date.now());
      setUserAnswers({});
      setShowResults(false);
      showResultsRef.current = false;
      setExamResult(null);
      setIsSoloGroupAttempt(false);
      setShareGroupResults(true);
      submittingExamRef.current = false;
      setShowPreSubmitModal(false);

      if (pendingIds.length > 0) {
        void runProgressiveTranslationInBackground(
          sessionToken,
          data.questions as TakeExamQuestion[],
          pendingIds,
          activeLang
        );
      }

      if (typeof window !== "undefined") {
        sessionStorage.setItem("exam-active", "true");
        window.dispatchEvent(new CustomEvent("exam-state-change"));
        for (let i = 0; i < 3; i++) {
          window.history.pushState(
            { exam: true, index: i },
            "",
            window.location.href
          );
        }
      }
    } catch (error) {
      console.error("[ExamView] Error loading questions in startExam:", error);
      const message =
        error instanceof Error
          ? error.message
          : (error as { message?: string })?.message || String(error);
      toast.error(message || t("failedToStartExam"));
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("exam-active");
        window.dispatchEvent(new CustomEvent("exam-state-change"));
      }
    } finally {
      startingExamRef.current = false;
      setLoadingExam(false);
    }
  };

  // Practice Missed Questions Mode (local review practice, never touches official daily quota)
  const startMissedPracticeExam = useCallback(
    async (drillOptions?: {
      maxQuestions?: number;
      language?: CanonicalExamLanguage | "all";
      questionIds?: string[];
    }) => {
      if (!user?.id || startingExamRef.current) return;
      const offlineNow = getIsOfflineNow();
      if (offlineNow && !offlineVaultSummary.isQuestionsUnlocked) {
        toast.info(
          language === "Kinyarwanda" || language === "rw"
            ? `Banza urebe nibura ibibazo ${OFFLINE_MIN_VIEWED_QUESTIONS} kuri interineti mbere yo gusubiramo offline (${offlineVaultSummary.viewedQuestionsCount}/${OFFLINE_MIN_VIEWED_QUESTIONS}).`
            : language === "French" || language === "fr"
            ? `Consultez au moins ${OFFLINE_MIN_VIEWED_QUESTIONS} questions en ligne avant de réviser hors ligne (${offlineVaultSummary.viewedQuestionsCount}/${OFFLINE_MIN_VIEWED_QUESTIONS}).`
            : `View at least ${OFFLINE_MIN_VIEWED_QUESTIONS} questions online to unlock offline practice (${offlineVaultSummary.viewedQuestionsCount}/${OFFLINE_MIN_VIEWED_QUESTIONS}).`
        );
        return;
      }

      startingExamRef.current = true;
      examSessionTokenRef.current += 1;
      setLoadingExam(true);

      try {
        const pool = await collectMissedQuestionsForUser(
          user.id,
          drillOptions?.maxQuestions ?? 20,
          {
            language: drillOptions?.language ?? "all",
            questionIds: drillOptions?.questionIds,
            hydrateRemote: !offlineNow,
          }
        );

        let selectedQuestions = pool.questions;
        if (offlineNow) {
          const allowedIds = new Set(offlineVault?.questionIds || []);
          selectedQuestions = selectedQuestions.filter((q) => allowedIds.has(String(q.id)));
        }

        if (!selectedQuestions.length) {
          toast.info(
            language === "Kinyarwanda" || language === "rw"
              ? "Nta bibazo byakugoye biraboneka mu mateka yawe."
              : language === "French" || language === "fr"
              ? "Aucune question manquée trouvée dans votre historique pour le moment."
              : "No missed questions found in your saved history yet."
          );
          return;
        }

      const imageUrls = selectedQuestions
        .flatMap((q) => [
          q.question_image,
          q.option_a_image,
          q.option_b_image,
          q.option_c_image,
          q.option_d_image,
        ])
        .filter((u): u is string => Boolean(u));
      preloadImages(imageUrls);

      const durationMin = Math.max(10, selectedQuestions.length);
      const localExam: TakeExamResponse = {
        categoryId: "missed-practice",
        settings: {
          question_count: selectedQuestions.length,
          duration_minutes: durationMin,
          sorting_mode: "sequential",
          passing_percentage: 50,
          available_from: null,
          available_to: null,
        },
        questions: selectedQuestions,
        serverTime: new Date().toISOString(),
      };

      const activeLang = normalizeExamLanguage(selectedExamLanguage || language || "Kinyarwanda");
      anticheat.resetSecurity();
      setIsOfflineRepeatPractice(false);
      setIsMissedPractice(true);
      setPendingResumeSession(null);
      setPendingStartExam(null);
      setPendingTranslationIds([]);
      setChallengeId("");
      setExamMode("launcher");
      setSelectedExamLanguage(activeLang);
      setExam(localExam);
      setCurrentIndex(0);
      setSecondsLeft(durationMin * 60);
      setExamStartTime(Date.now());
      setUserAnswers({});
      setShowResults(false);
      showResultsRef.current = false;
      setExamResult(null);
      setIsSoloGroupAttempt(false);
      submittingExamRef.current = false;
      setShowPreSubmitModal(false);

      if (typeof window !== "undefined") {
        sessionStorage.setItem("exam-active", "true");
        window.dispatchEvent(new CustomEvent("exam-state-change"));
      }
    } catch (err) {
      console.error("[ExamView] Failed starting missed questions practice:", err);
      toast.error(t("failedToStartExam") || "Failed to start practice session");
    } finally {
      startingExamRef.current = false;
      setLoadingExam(false);
    }
  }, [user?.id, language, selectedExamLanguage, anticheat, t, offlineVaultSummary, offlineVault]);

  const startOfflineRepeatExam = useCallback(
    async (maxQuestions?: number) => {
      if (!user?.id || startingExamRef.current) return;
      if (!offlineVaultSummary.isQuestionsUnlocked) {
        toast.info(
          language === "Kinyarwanda" || language === "rw"
            ? `Banza urebe nibura ibibazo ${OFFLINE_MIN_VIEWED_QUESTIONS} kuri interineti mbere yo kubisubiramo offline (${offlineVaultSummary.viewedQuestionsCount}/${OFFLINE_MIN_VIEWED_QUESTIONS}).`
            : language === "French" || language === "fr"
            ? `Consultez au moins ${OFFLINE_MIN_VIEWED_QUESTIONS} questions en ligne avant de les répéter hors ligne (${offlineVaultSummary.viewedQuestionsCount}/${OFFLINE_MIN_VIEWED_QUESTIONS}).`
            : `View at least ${OFFLINE_MIN_VIEWED_QUESTIONS} questions while online to unlock offline repeat exams (${offlineVaultSummary.viewedQuestionsCount}/${OFFLINE_MIN_VIEWED_QUESTIONS}).`
        );
        return;
      }

      startingExamRef.current = true;
      examSessionTokenRef.current += 1;
      setLoadingExam(true);

      try {
        const activeLang = normalizeExamLanguage(selectedExamLanguage || language || "Kinyarwanda");
        let repeatQuestions = await getOfflineRepeatQuestions(user.id, {
          language: activeLang,
          limit: maxQuestions,
          onlyGradable: true,
        });
        if (repeatQuestions.length === 0) {
          repeatQuestions = await getOfflineRepeatQuestions(user.id, {
            language: activeLang,
            limit: maxQuestions,
            onlyGradable: false,
          });
        }

        if (!repeatQuestions.length) {
          toast.info(
            language === "Kinyarwanda" || language === "rw"
              ? "Nta bibazo wabonye biraboneka byo gusubiramo."
              : language === "French" || language === "fr"
              ? "Aucune question consultée disponible pour réviser hors ligne."
              : "No previously viewed questions available to repeat offline."
          );
          return;
        }

        const urls = repeatQuestions
          .flatMap((q) => [
            q.question_image,
            q.option_a_image,
            q.option_b_image,
            q.option_c_image,
            q.option_d_image,
          ])
          .filter((u): u is string => Boolean(u));
        preloadImages(urls);

        const durationMin = Math.max(10, repeatQuestions.length);
        const localExam: TakeExamResponse = {
          categoryId: "offline-repeat",
          settings: {
            question_count: repeatQuestions.length,
            duration_minutes: durationMin,
            sorting_mode: "sequential",
            passing_percentage: 50,
            available_from: null,
            available_to: null,
          },
          questions: repeatQuestions as unknown as TakeExamQuestion[],
          serverTime: new Date().toISOString(),
        };

        anticheat.resetSecurity();
        setIsMissedPractice(false);
        setIsOfflineRepeatPractice(true);
        setPendingResumeSession(null);
        setPendingStartExam(null);
        setPendingTranslationIds([]);
        setChallengeId("");
        setExamMode("launcher");
        setSelectedExamLanguage(activeLang);
        setExam(localExam);
        setCurrentIndex(0);
        setSecondsLeft(durationMin * 60);
        setExamStartTime(Date.now());
        setUserAnswers({});
        setShowResults(false);
        showResultsRef.current = false;
        setExamResult(null);
        setIsSoloGroupAttempt(false);
        submittingExamRef.current = false;
        setShowPreSubmitModal(false);

        if (typeof window !== "undefined") {
          sessionStorage.setItem("exam-active", "true");
          window.dispatchEvent(new CustomEvent("exam-state-change"));
        }
      } catch (err) {
        console.error("[ExamView] Failed starting offline repeat exam:", err);
        toast.error(t("failedToStartExam") || "Failed to start offline practice session");
      } finally {
        startingExamRef.current = false;
        setLoadingExam(false);
      }
    },
    [user?.id, offlineVaultSummary, selectedExamLanguage, language, anticheat, t]
  );

  useEffect(() => {
    if (
      paramMode === "missed" &&
      accessChecked &&
      user?.id &&
      !exam &&
      !showResults &&
      !missedAutoStartedRef.current
    ) {
      missedAutoStartedRef.current = true;
      const countParam = Number(params?.get("count") || 20);
      const langParam = params?.get("lang") || "all";
      const qidsRaw = params?.get("qids") || "";
      const questionIds = qidsRaw
        ? qidsRaw.split(",").map((s) => s.trim()).filter(Boolean)
        : undefined;
      void startMissedPracticeExam({
        maxQuestions: Number.isFinite(countParam) && countParam > 0 ? countParam : 20,
        language:
          langParam === "English" || langParam === "French" || langParam === "Kinyarwanda"
            ? langParam
            : "all",
        questionIds,
      });
    }
  }, [paramMode, params, accessChecked, user?.id, exam, showResults, startMissedPracticeExam]);

  const handleSubmitExam = async (
    isAutoSubmit = false,
    reasonOverride?: SubmissionReason
  ) => {
    if (!exam || !examStartTime) return;
    if (submittingExamRef.current || showResultsRef.current) return;

    const answeredCount = Object.keys(userAnswers).length;
    if (answeredCount === 0 && !isAutoSubmit) {
      setAlertTitle(t("noAnswersSelected"));
      setAlertMessage(t("noAnswersSelectedMessage"));
      setAlertType("warning");
      setShowAlert(true);
      return;
    }

    if (reasonOverride) {
      anticheat.submissionReasonRef.current = reasonOverride;
    }

    setSubmittingExam(true);
    submittingExamRef.current = true;
    anticheat.isSubmittingOnExitRef.current = true;
    anticheat.setIsSubmittingOnExit(true);
    setShowPreSubmitModal(false);

    let submitSuccess = false;
    try {
      const durationSeconds = Math.floor((Date.now() - examStartTime) / 1000);
      const status: "completed" | "abandoned" =
        answeredCount > 0 ? "completed" : "abandoned";

      if (isMissedPractice || isOfflineRepeatPractice) {
        let correctCount = 0;
        const gradedAnswers = exam.questions.map((q) => {
          const ua = userAnswers[q.id];
          const selected = ua?.selectedAnswer || null;
          const isCorrect = Boolean(selected && q.correct_answer && selected === q.correct_answer);
          if (isCorrect) correctCount++;
          return {
            question_id: q.id,
            selected_answer: selected,
            is_correct: isCorrect,
            time_spent_seconds: ua ? Math.floor((Date.now() - ua.timeStarted) / 1000) : 0,
          };
        });
        const totalQ = exam.questions.length || 1;
        const scorePct = Math.round((correctCount / totalQ) * 100);
        const practiceName = isOfflineRepeatPractice
          ? language === "Kinyarwanda" || language === "rw"
            ? "Gusubiramo Ibibazo (Offline)"
            : language === "French" || language === "fr"
            ? "Révision Hors Ligne"
            : "Offline Repeat Quiz"
          : language === "Kinyarwanda" || language === "rw"
          ? "Imyitozo y'Ibyakugoye"
          : language === "French" || language === "fr"
          ? "Révision des Erreurs"
          : "Missed Questions Practice";
        const nowIso = new Date().toISOString();
        const localAttempt: ExamAttempt = {
          id: `${isOfflineRepeatPractice ? "offline-repeat" : "missed-practice"}-${Date.now()}`,
          user_id: user?.id || "local",
          category_id: isOfflineRepeatPractice ? "offline-repeat" : "missed-practice",
          category_name: practiceName,
          exam_language: normalizeCanonicalExamLanguage(selectedExamLanguage || language),
          score_percentage: scorePct,
          total_questions: exam.questions.length,
          correct_answers: correctCount,
          answers: gradedAnswers,
          duration_seconds: durationSeconds,
          started_at: new Date(examStartTime).toISOString(),
          completed_at: nowIso,
          status,
          submission_reason: anticheat.submissionReasonRef.current,
          created_at: nowIso,
        };
        if (isMissedPractice) {
          await recordMistakePracticeOutcome(user?.id, gradedAnswers);
          void refreshReadinessAndMistakes();
        }
        setExamResult(localAttempt);
        setShowResults(true);
        showResultsRef.current = true;
        submitSuccess = true;
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("exam-active");
          window.dispatchEvent(new CustomEvent("exam-state-change"));
        }
        await anticheat.exitFullscreenSafe();
        toast.success(t("examSubmittedSuccess"));
        return;
      }

      const answers = exam.questions.map((q) => {
        const userAnswer = userAnswers[q.id];
        return {
          question_id: q.id,
          selected_answer: userAnswer?.selectedAnswer || null,
          is_correct: false,
          time_spent_seconds: userAnswer
            ? Math.floor((Date.now() - userAnswer.timeStarted) / 1000)
            : 0,
        };
      });

      const categoryName =
        categories.find((c) => c.id === exam.categoryId)?.name || t("unknown");
      const violationSummary =
        anticheat.violationMessagesRef.current.length > 0
          ? anticheat.violationMessagesRef.current.join("; ")
          : undefined;

      const examLangName = normalizeCanonicalExamLanguage(selectedExamLanguage || language);
      const [finalizedQuestions, data] = await Promise.all([
        ensureAllQuestionsTranslated(
          exam.questions,
          examLangName,
          pendingTranslationIds
        ),
        createExamAttempt({
          category_id: exam.categoryId,
          category_name: categoryName,
          total_questions: exam.questions.length,
          answers,
          duration_seconds: durationSeconds,
          status,
          submission_reason: anticheat.submissionReasonRef.current,
          violation_summary: violationSummary,
          is_group_challenge: !!challengeId,
          challenge_id: challengeId || undefined,
          exam_language: examLangName,
        }),
      ]);

      const rawAttempt = data.attempt as ExamAttempt;
      const attempt: ExamAttempt = {
        ...rawAttempt,
        category_name: examLangName,
        exam_language: examLangName,
      };
      const questionDetails: Record<
        string,
        { correct_answer: string; explanation?: string }
      > = data.questionDetails || {};

      const hydratedQuestions = finalizedQuestions.map((q) => ({
        ...q,
        correct_answer: (questionDetails[q.id]?.correct_answer ??
          q.correct_answer) as ExamQuestion["correct_answer"],
        explanation: questionDetails[q.id]?.explanation ?? q.explanation,
      }));

      setExam((prev) =>
        prev
          ? {
              ...prev,
              questions: hydratedQuestions,
            }
          : prev
      );

      // Always save to user's device browser storage (when admin DB saving is OFF, this is the sole device-only store;
      // when ON, it mirrors the DB record with full translated review questions for offline/fast review)
      try {
        if (user?.id) {
          if (!getIsOfflineNow()) {
            void recordViewedQuestions(
              user.id,
              hydratedQuestions.map((q) => ({ ...q, language: examLangName }))
            );
          }
          await saveBrowserExamAttempt(
            user.id,
            {
              ...attempt,
              category_name: examLangName,
              challenge_id: challengeId || null,
              exam_language: examLangName,
            },
            hydratedQuestions as unknown as ExamQuestion[],
            questionDetails
          );
          setHasExamHistory(true);
        }
      } catch (saveErr) {
        console.warn("[ExamView] Browser exam history save warning:", saveErr);
      }

      setExamResult(attempt);
      setShowResults(true);
      showResultsRef.current = true;
      submitSuccess = true;

      if (challengeId) {
        try {
          if (status === "abandoned") {
            await authFetch(`/api/exam-challenges/${challengeId}/abandon`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ share_results: shareGroupResults }),
            });
          } else {
            const completeRes = await authFetch(
              `/api/exam-challenges/${challengeId}/complete`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  exam_attempt_id: attempt.id,
                  share_results: shareGroupResults,
                  score_summary: {
                    correct_answers: attempt.correct_answers,
                    total_questions: attempt.total_questions,
                    score_percentage: attempt.score_percentage,
                    duration_seconds: attempt.duration_seconds,
                    status,
                  },
                }),
              }
            );
            if (completeRes.ok) {
              const completeData = await completeRes.json();
              if (completeData?.is_solo_attempt) {
                setIsSoloGroupAttempt(true);
              }
            }
          }
        } catch (challengeError) {
          console.error(
            "[ExamView] Failed to update challenge status:",
            challengeError
          );
        }
      }

      try {
        await authFetch("/api/notifications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "exam_submitted",
            title: t("examSubmittedNotificationTitle"),
            message: t("examSubmittedNotificationMessage") + " " + categoryName,
            target_role: "admin",
            data: {
              attempt_id: attempt.id,
              category_id: exam.categoryId,
              category_name: categoryName,
            },
          }),
        });
      } catch (notifErr) {
        console.error("[ExamView] Failed to notify admins:", notifErr);
      }

      if (user?.id) {
        void studentCache.remove("exam_active_session", { tier: "private", userId: user.id });
        void invalidateStudentExamHistoryCache(user.id);
        void invalidateStudentDashboardCache(user.id);
      }
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("exam-active");
        window.dispatchEvent(new CustomEvent("exam-state-change"));
      }
      await anticheat.exitFullscreenSafe();
      toast.success(t("examSubmittedSuccess"));
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : (error as { message?: string })?.message || String(error);
      if (isAutoSubmit && reasonOverride === "manual") {
        // Never trap the user inside an exam when they explicitly confirmed Quit
        if (challengeId) {
          await authFetch(`/api/exam-challenges/${challengeId}/abandon`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
          }).catch(() => {});
        }
        if (typeof window !== "undefined") {
          sessionStorage.removeItem("exam-active");
          window.dispatchEvent(new CustomEvent("exam-state-change"));
        }
        await anticheat.exitFullscreenSafe().catch(() => {});
        submitSuccess = true;
        reset();
      } else {
        toast.error(`${t("failedToSubmitExam")}: ${message}`);
      }
    } finally {
      setSubmittingExam(false);
      submittingExamRef.current = false;
      if (!submitSuccess) {
        anticheat.isSubmittingOnExitRef.current = false;
        anticheat.setIsSubmittingOnExit(false);
      }
    }
  };
  handleSubmitExamRef.current = handleSubmitExam;

  const reset = () => {
    examSessionTokenRef.current += 1;
    setExam(null);
    setPendingTranslationIds([]);
    setIsMissedPractice(false);
    setIsOfflineRepeatPractice(false);
    setPendingResumeSession(null);
    setCurrentIndex(0);
    setSecondsLeft(null);
    setExamStartTime(null);
    setUserAnswers({});
    setShowResults(false);
    showResultsRef.current = false;
    setExamResult(null);
    setIsSoloGroupAttempt(false);
    setShareGroupResults(true);
    startingExamRef.current = false;
    submittingExamRef.current = false;
    setChallengeId("");
    setExamMode("launcher");
    setPendingStartExam(null);
    setShowPreSubmitModal(false);
    setShowAlert(false);
    setShowConfirm(false);
    setConfirmCallback(null);
    anticheat.resetSecurity();
    if (user?.id) {
      void studentCache.remove("exam_active_session", { tier: "private", userId: user.id });
    }

    if (
      typeof window !== "undefined" &&
      window.location.hash.includes("challenge_id=")
    ) {
      try {
        window.history.replaceState(null, "", "/dashboard#exam");
        window.dispatchEvent(new CustomEvent("navo-hash-route-change"));
      } catch {
        window.location.hash = "#exam";
      }
    }

    if (typeof window !== "undefined") {
      sessionStorage.removeItem("exam-active");
      window.dispatchEvent(new CustomEvent("exam-state-change"));
    }
  };
  resetRef.current = reset;

  const handleRetake = () => {
    const wasMissedPractice = isMissedPractice;
    const wasOfflineRepeat = isOfflineRepeatPractice;
    const prevCatId = categoryId || exam?.categoryId;
    reset();
    if (wasOfflineRepeat) {
      void startOfflineRepeatExam();
    } else if (wasMissedPractice) {
      void startMissedPracticeExam();
    } else if (prevCatId) {
      void startExam(prevCatId, selectedExamLanguage);
    }
  };

  const handleInitiateManualSubmit = () => {
    if (!exam) return;
    const count = Object.keys(userAnswers).length;
    if (count === 0) {
      setAlertTitle(t("noAnswersSelected") || "No answers selected");
      setAlertMessage(
        t("noAnswersSelectedMessage") ||
          "Please select at least one answer before submitting the exam."
      );
      setAlertType("warning");
      setShowAlert(true);
      return;
    }
    setShowPreSubmitModal(true);
  };

  const startExamRef = useRef(startExam);
  startExamRef.current = startExam;

  const lobbySecuritySettings = useMemo(
    () => ({
      fullscreenEnabled: securitySettings.fullscreenEnabled,
      tabSwitchEnabled: securitySettings.tabSwitchEnabled,
      rightClickEnabled: securitySettings.rightClickEnabled,
      aiDetectionEnabled: securitySettings.aiDetectionEnabled,
    }),
    [
      securitySettings.fullscreenEnabled,
      securitySettings.tabSwitchEnabled,
      securitySettings.rightClickEnabled,
      securitySettings.aiDetectionEnabled,
    ]
  );

  const selectedLobbyCategory = useMemo(
    () => categories.find((c) => c.id === categoryId),
    [categories, categoryId]
  );

  const scenarioPublishedCount = useMemo(
    () =>
      SCENARIO_PUZZLES.filter((p) => !scenarioConfig.disabledIds.includes(p.id)).length,
    [scenarioConfig.disabledIds]
  );

  const handleGroupBack = useCallback(() => {
    setExamMode("launcher");
  }, []);

  const handleGroupCreateStart = useCallback(
    async (selectedCatId: string, inviteeIds: string[], examLang: string) => {
      const normalizedLang = normalizeExamLanguage(examLang);
      setCategoryId(selectedCatId);
      setSelectedExamLanguage(normalizedLang);
      const catName =
        categories.find((c) => c.id === selectedCatId)?.name || "Exam";
      try {
        const res = await authFetch("/api/exam-challenges", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category_id: selectedCatId,
            category_name: catName,
            invite_user_ids: inviteeIds,
            language: examLang,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          toast.error(
            data?.error ||
              t("failedToStartExam") ||
              "Failed to create group exam"
          );
          return;
        }
        if (data?.challenge?.id) {
          setChallengeId(data.challenge.id);
          setExamMode("lobby");
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error);
        toast.error(
          `${t("failedToStartExam") || "Failed to create group exam"}: ${message}`
        );
      }
    },
    [categories, t]
  );

  const handleLobbyStart = useCallback(
    (resolvedLang?: string, alreadyStartedOnServer?: boolean) => {
      void startExamRef.current(
        categoryId || EXTERNAL_EXAM_CATEGORY_ID,
        resolvedLang || selectedExamLanguage,
        Boolean(alreadyStartedOnServer)
      );
    },
    [categoryId, selectedExamLanguage]
  );

  const handleLobbyCancel = useCallback(() => {
    if (challengeId) {
      hasCancelledChallengeRef.current = challengeId;
    }
    setChallengeId("");
    setExamMode("launcher");
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("group-creation-active");
      sessionStorage.removeItem("waiting-chamber-active");
      window.dispatchEvent(new CustomEvent("group-creation-state-change"));
      window.dispatchEvent(new CustomEvent("waiting-chamber-state-change"));
    }
    const from =
      paramFrom ||
      (typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("from") || ""
        : "");
    if (from === "classmates") {
      navigate("classmates", {}, { replace: true });
      return;
    }
    if (from === "services") {
      navigate("services/group-exam", {}, { replace: true });
      return;
    }
    if (from === "dashboard") {
      navigate("home", {}, { replace: true });
      return;
    }
    navigate("exam", {}, { replace: true });
  }, [challengeId, paramFrom, navigate]);

  // Loading gate while verifying flags/auth
  if (!accessChecked || authLoading) {
    return (
      <div className="w-full max-w-5xl mx-auto">
        {challengeId ? <ExamCategorySkeleton count={3} /> : <ExamChoiceSkeleton />}
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-[calc(100vh-140px)] flex items-center justify-center px-4 py-10">
        <div className="max-w-md w-full rounded-2xl border border-border bg-card p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">
              {t("signInRequired") !== "signInRequired" ? t("signInRequired") : "Bisaba Kwinjira muri Konti"}
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              {t("signInToAccessCourseAndExam") !== "signInToAccessCourseAndExam"
                ? t("signInToAccessCourseAndExam")
                : "Amasomo yose n'ibibazo by'ibizamini bibikiwe abanyeshuri binjiye muri konti zabo. Injira kugira ngo ukore ibizamini."}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <a
              href="/?auth=login"
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-primary text-primary-foreground px-4 py-2.5 text-xs sm:text-sm font-semibold hover:bg-primary/90 transition-colors"
            >
              <span>{t("signInNow") !== "signInNow" ? t("signInNow") : "Injira Muri Konti"}</span>
              <ArrowRight className="w-4 h-4" />
            </a>
            <a
              href="/traffic-assistant"
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-foreground px-4 py-2.5 text-xs sm:text-sm font-medium transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{t("searchPublicRules") !== "searchPublicRules" ? t("searchPublicRules") : "Shakisha ku Rwego Rusange"}</span>
            </a>
          </div>
        </div>
      </div>
    );
  }

  // Scenario Practice Flow (strictly gated behind Admin scenario_puzzles_enabled toggle)
  if (examMode === "scenario" && !exam && scenarioConfig.enabled && scenarioPublishedCount > 0) {
    return (
      <ScenarioPracticeHub
        userId={user.id}
        examLanguage={selectedExamLanguage}
        disabledPuzzleIds={scenarioConfig.disabledIds}
        onBack={() => {
          setExamMode("launcher");
        }}
      />
    );
  }

  // Group Exam Creation Flow (preserved, respects Admin group_exam_enabled toggle)
  if (examMode === "group" && !exam && groupExamEnabled) {
    return (
      <GroupExamCreation
        initialLanguage={selectedExamLanguage}
        initialCategoryId={categoryId}
        onBack={handleGroupBack}
        onStartExam={handleGroupCreateStart}
        onFindFriends={() => navigate("classmates", { tab: "classmates" })}
        onJoinByCode={(joinedId, joinedCatId, joinedLang) => {
          if (joinedCatId) setCategoryId(joinedCatId);
          if (joinedLang) setSelectedExamLanguage(normalizeExamLanguage(joinedLang));
          setChallengeId(joinedId);
          setExamMode("lobby");
        }}
      />
    );
  }

  // Fetching questions overlay inside Navo OS window (rendered BEFORE lobby so lobby unmounts cleanly on start)
  if (loadingExam) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center min-h-[380px] gap-4 p-6 text-center">
        <div
          role="status"
          aria-label="Loading exam"
          className="h-11 w-11 animate-spin rounded-full border-4 border-zinc-200 dark:border-zinc-700/80 border-t-emerald-600 dark:border-t-emerald-300 dark:border-r-emerald-300/70 dark:shadow-[0_0_16px_rgba(110,231,183,0.45)]"
        />
        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {language === "Kinyarwanda" || language === "rw"
            ? `Turimo gutegura no gusemura ibibazo mu ${selectedExamLanguage}...`
            : language === "French" || language === "fr"
            ? `Préparation et traduction de l'examen en ${selectedExamLanguage}...`
            : `Preparing & translating your exam into ${selectedExamLanguage}...`}
        </p>
      </div>
    );
  }

  // Group Exam Lobby (preserved — clicking start enters Question 1 directly)
  if (examMode === "lobby" && !exam) {
    const categoryName = selectedLobbyCategory?.name || "Exam";
    return (
      <GroupExamLobby
        challengeId={challengeId}
        categoryName={categoryName}
        durationMinutes={selectedLobbyCategory?.duration_minutes}
        questionCount={selectedLobbyCategory?.question_count}
        examLanguage={selectedExamLanguage}
        securitySettings={lobbySecuritySettings}
        onStart={handleLobbyStart}
        onCancel={handleLobbyCancel}
      />
    );
  }

  // Post-Submission Results & Group Challenge Leaderboard
  if (showResults && examResult) {
    const effectiveChallengeId =
      challengeId ||
      examResult.challenge_id ||
      paramChallengeId ||
      (typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("challenge_id") || ""
        : "");

    if (effectiveChallengeId && !isSoloGroupAttempt) {
      return (
        <GroupExamResults
          challengeId={effectiveChallengeId}
          examResult={{ ...examResult, challenge_id: effectiveChallengeId }}
          questions={(exam?.questions || []) as ExamQuestion[]}
          onReset={reset}
          onRetake={handleRetake}
        />
      );
    }

    return (
      <ExamReview
        examResult={examResult}
        questions={(exam?.questions || []) as ExamQuestion[]}
        onReset={reset}
        onRetake={handleRetake}
        passingPercentage={exam?.settings?.passing_percentage}
      />
    );
  }

  // Active Exam Workspace inside Navo OS window (no pre-exam instructions)
  if (exam) {
    const categoryTitle = isOfflineRepeatPractice
      ? language === "Kinyarwanda" || language === "rw"
        ? "Gusubiramo Ibibazo (Offline)"
        : language === "French" || language === "fr"
        ? "Révision Hors Ligne"
        : "Offline Repeat Quiz"
      : isMissedPractice
      ? language === "Kinyarwanda" || language === "rw"
        ? "Imyitozo y'Ibyakugoye"
        : language === "French" || language === "fr"
        ? "Révision des Erreurs"
        : "Missed Questions Practice"
      : categories.find((c) => c.id === exam.categoryId)?.name ||
        categories[0]?.name ||
        t("exams") ||
        "Exam";

    return (
      <>
        <Watermark />
        <OSExamWorkspace
          exam={exam}
          categoryTitle={categoryTitle}
          examLanguage={selectedExamLanguage}
          currentIndex={currentIndex}
          onChangeIndex={setCurrentIndex}
          secondsLeft={secondsLeft}
          userAnswers={userAnswers}
          onSelectAnswer={handleSelectAnswer}
          submittingExam={submittingExam}
          onRequestQuit={() => {
            setConfirmTitle(t("quitExamTitle") || "Quit Exam?");
            setConfirmMessage(
              t("quitExamMessage") ||
                "Are you sure you want to finish and submit your current answers now?"
            );
            setConfirmCallback(
              () => () => void handleSubmitExamRef.current?.(true, "manual")
            );
            setShowConfirm(true);
          }}
          onInitiateSubmit={handleInitiateManualSubmit}
          onConfirmSubmit={() => {
            anticheat.submissionReasonRef.current = "manual";
            void handleSubmitExam(false, "manual");
          }}
          showPreSubmitModal={showPreSubmitModal}
          setShowPreSubmitModal={setShowPreSubmitModal}
          challengeId={challengeId || undefined}
          currentUserId={user?.id}
          shareGroupResults={shareGroupResults}
          onChangeShareGroupResults={setShareGroupResults}
          translatingRemainingCount={pendingTranslationIds.length}
          isActiveQuestionPending={Boolean(
            activeQuestion && pendingTranslationIds.includes(String(activeQuestion.id))
          )}
          securitySettings={securitySettings}
          totalViolations={anticheat.totalViolations}
          cheatingAttempts={anticheat.cheatingAttempts}
          fullscreenRetryCount={anticheat.fullscreenRetryCount}
          violationType={anticheat.violationType}
          showFullscreenWarning={anticheat.showFullscreenWarning}
          setShowFullscreenWarning={anticheat.setShowFullscreenWarning}
          showCheatingWarning={anticheat.showCheatingWarning}
          setShowCheatingWarning={anticheat.setShowCheatingWarning}
          cheatingWarningMessage={anticheat.cheatingWarningMessage}
          countdownSeconds={anticheat.countdownSeconds}
          onEnterFullscreen={anticheat.enterFullscreen}
          showAlert={showAlert}
          setShowAlert={setShowAlert}
          alertTitle={alertTitle}
          alertMessage={alertMessage}
          alertType={alertType}
          showConfirm={showConfirm}
          setShowConfirm={setShowConfirm}
          confirmTitle={confirmTitle}
          confirmMessage={confirmMessage}
          onConfirmAction={() => {
            const cb = confirmCallback;
            setShowConfirm(false);
            setConfirmCallback(null);
            cb?.();
          }}
          onCancelConfirm={() => {
            setShowConfirm(false);
            setConfirmCallback(null);
          }}
        />
      </>
    );
  }

  if (pendingStartExam) {
    const targetCategory =
      categories.find((c) => c.id === pendingStartExam.categoryId) ||
      categories[0];
    return (
      <div className="flex-1 flex flex-col justify-center min-h-[65vh] py-4">
        <ExamStartVerificationCard
          examTitle={
            targetCategory?.name ||
            (t("exams") || "Official Practice Exam")
          }
          durationMinutes={targetCategory?.duration_minutes ?? 20}
          totalQuestions={targetCategory?.question_count ?? 20}
          examLanguage={pendingStartExam.language}
          loading={loadingExam}
          onConfirmStart={() => {
            const next = pendingStartExam;
            setPendingStartExam(null);
            void startExam(next.categoryId, next.language);
          }}
          onCancel={() => setPendingStartExam(null)}
        />
      </div>
    );
  }

  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const resumeAnsweredCount = pendingResumeSession
    ? Object.values(pendingResumeSession.userAnswers || {}).filter((a) => Boolean(a?.selectedAnswer)).length
    : 0;
  const resumeRemainingMin = pendingResumeSession
    ? Math.max(1, Math.ceil((pendingResumeSession.expiresAt - Date.now()) / 60000))
    : 0;

  // Default: Native Navo OS Exam Center Launcher
  return (
    <>
      <OSExamLauncher
        standaloneEnabled={standaloneEnabled}
        groupExamEnabled={groupExamEnabled}
        hasExamHistory={hasExamHistory}
        categories={categories}
        selectedCategoryId={categoryId}
        onSelectCategory={setCategoryId}
        loadingCategories={loadingCategories}
        loadingExam={loadingExam}
        selectedExamLanguage={selectedExamLanguage}
        missedQuestionsCount={missedQuestionsCount}
        onStartMissedPractice={() => void startMissedPracticeExam()}
        onOpenMistakeBank={() => {
          if (getIsOfflineNow() && !offlineVaultSummary.isQuestionsUnlocked) {
            toast.info(
              isRw
                ? `Banza urebe nibura ibibazo ${OFFLINE_MIN_VIEWED_QUESTIONS} kuri interineti mbere yo kubisubiramo offline (${offlineVaultSummary.viewedQuestionsCount}/${OFFLINE_MIN_VIEWED_QUESTIONS}).`
                : isFr
                ? `Consultez au moins ${OFFLINE_MIN_VIEWED_QUESTIONS} questions en ligne avant d'ouvrir hors ligne (${offlineVaultSummary.viewedQuestionsCount}/${OFFLINE_MIN_VIEWED_QUESTIONS}).`
                : `View at least ${OFFLINE_MIN_VIEWED_QUESTIONS} questions online to unlock Mistake Bank offline (${offlineVaultSummary.viewedQuestionsCount}/${OFFLINE_MIN_VIEWED_QUESTIONS}).`
            );
            return;
          }
          setShowMistakeBank(true);
        }}
        readinessReport={readinessReport}
        isOffline={isOffline}
        viewedQuestionsCount={offlineVaultSummary.viewedQuestionsCount}
        offlineMinQuestions={OFFLINE_MIN_VIEWED_QUESTIONS}
        gradableOfflineCount={offlineVaultSummary.gradableQuestionsCount}
        onStartOfflineRepeatExam={(maxQ) => void startOfflineRepeatExam(maxQ)}
        onStartExam={(catId, lang) => {
          if (getIsOfflineNow()) {
            toast.info(
              isRw
                ? "Ikizamini gishya gisaba interineti. Koresha gusubiramo ibibazo wabonye offline."
                : isFr
                ? "Un nouvel examen nécessite Internet. Utilisez la révision hors ligne."
                : "New exams require an internet connection. Use Offline Repeat Quiz below."
            );
            return;
          }
          const normalizedLang = normalizeExamLanguage(lang);
          setCategoryId(catId);
          setSelectedExamLanguage(normalizedLang);
          setPendingStartExam({ categoryId: catId, language: normalizedLang });
        }}
        onOpenGroupChallenge={(catId, lang) => {
          if (getIsOfflineNow()) {
            toast.info(
              isRw
                ? "Ikizamini cy'itsinda gisaba interineti."
                : isFr
                ? "L'examen en groupe nécessite Internet."
                : "Group exams require an internet connection."
            );
            return;
          }
          if (catId) setCategoryId(catId);
          if (lang) {
            const norm = normalizeExamLanguage(lang);
            setSelectedExamLanguage(norm);
          }
          setPendingResumeSession(null);
          setExamMode("group");
        }}
        scenarioPuzzlesEnabled={scenarioConfig.enabled && scenarioPublishedCount > 0}
        scenarioPublishedCount={scenarioPublishedCount}
        onOpenScenarioPractice={(lang) => {
          if (!scenarioConfig.enabled || scenarioPublishedCount === 0) return;
          const norm = normalizeExamLanguage(lang);
          setSelectedExamLanguage(norm);
          setPendingResumeSession(null);
          setExamMode("scenario");
        }}
        navigate={navigate}
      />

      <MistakeBankModal
        open={showMistakeBank}
        onOpenChange={setShowMistakeBank}
        userId={user?.id}
        onCountChanged={(count) => setMissedQuestionsCount(count)}
        onStartDrill={(opts) => {
          void startMissedPracticeExam(opts);
        }}
      />

      <Dialog
        open={Boolean(pendingResumeSession)}
        onOpenChange={(open) => {
          if (!open) setPendingResumeSession(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
              <Clock className="w-5 h-5 text-primary shrink-0" />
              <span>
                {isRw
                  ? "Usubukure ikizamini utarangije?"
                  : isFr
                  ? "Reprendre votre examen en cours ?"
                  : "Resume Unfinished Exam?"}
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs sm:text-sm pt-2 leading-relaxed text-muted-foreground">
              {pendingResumeSession &&
                (isRw
                  ? `Ufite ikizamini utarangije mu ${pendingResumeSession.selectedExamLanguage} (${resumeAnsweredCount}/${pendingResumeSession.exam.questions.length} byasubijwe, hasigaye iminota ~${resumeRemainingMin}). Urashaka kugikomeza cyangwa gutangira gishya?`
                  : isFr
                  ? `Vous avez un examen en cours en ${pendingResumeSession.selectedExamLanguage} (${resumeAnsweredCount}/${pendingResumeSession.exam.questions.length} répondues, ~${resumeRemainingMin} min restantes). Voulez-vous le reprendre ou recommencer ?`
                  : `You have an unfinished exam in ${pendingResumeSession.selectedExamLanguage} (${resumeAnsweredCount}/${pendingResumeSession.exam.questions.length} answered, ~${resumeRemainingMin} min left). Resume it or start fresh?`)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col sm:flex-row gap-2 pt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                if (user?.id) {
                  void studentCache.remove("exam_active_session", {
                    tier: "private",
                    userId: user.id,
                  });
                }
                setPendingResumeSession(null);
              }}
              className="w-full sm:w-auto text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              <span>
                {isRw ? "Tangira Gishya" : isFr ? "Nouvel examen" : "Start Fresh"}
              </span>
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                const saved = pendingResumeSession;
                if (!saved) return;
                const remainingSeconds = Math.floor((saved.expiresAt - Date.now()) / 1000);
                if (remainingSeconds <= 15) {
                  if (user?.id) {
                    void studentCache.remove("exam_active_session", {
                      tier: "private",
                      userId: user.id,
                    });
                  }
                  setPendingResumeSession(null);
                  return;
                }
                const resumeLang = normalizeCanonicalExamLanguage(saved.selectedExamLanguage);
                const needResumeTranslationIds =
                  resumeLang !== "Kinyarwanda"
                    ? saved.exam.questions
                        .filter((q) => inferCanonicalLanguageFromQuestions([q]) !== resumeLang)
                        .map((q) => String(q.id))
                    : [];
                const sessionToken = ++examSessionTokenRef.current;
                setPendingResumeSession(null);
                setIsMissedPractice(false);
                setPendingTranslationIds(needResumeTranslationIds);
                setCategoryId(saved.categoryId);
                setSelectedExamLanguage(resumeLang);
                setExam(saved.exam);
                setCurrentIndex(saved.currentIndex || 0);
                setExamStartTime(saved.examStartTime);
                setSecondsLeft(remainingSeconds);
                setUserAnswers(saved.userAnswers || {});
                setShowResults(false);
                showResultsRef.current = false;
                setExamResult(null);
                if (needResumeTranslationIds.length > 0) {
                  void runProgressiveTranslationInBackground(
                    sessionToken,
                    saved.exam.questions,
                    needResumeTranslationIds,
                    resumeLang
                  );
                }
                const urls = saved.exam.questions
                  .flatMap((q) => [
                    q.question_image,
                    q.option_a_image,
                    q.option_b_image,
                    q.option_c_image,
                    q.option_d_image,
                  ])
                  .filter((u): u is string => Boolean(u));
                preloadImages(urls);
                if (typeof window !== "undefined") {
                  sessionStorage.setItem("exam-active", "true");
                  window.dispatchEvent(new CustomEvent("exam-state-change"));
                }
              }}
              className="w-full sm:w-auto text-xs font-semibold"
            >
              <span>
                {isRw ? "Komeza Ikizamini" : isFr ? "Reprendre l'examen" : "Resume Exam"}
              </span>
              <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
