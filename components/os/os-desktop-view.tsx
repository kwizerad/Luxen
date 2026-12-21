"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Car,
  Settings,
  Phone,
  Trophy,
  X,
  Play,
  ArrowRight,
  Bell,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { useThemeConfig } from "@/lib/theme-config";
import { createClient } from "@/lib/supabase/client";
import { authFetch } from "@/lib/e2e-crypto";
import { getDashboardData, type ContinueLearningData } from "@/app/dashboard/actions/course";
import {
  getDefaultNavoLeagueInviteMessage,
  type NavoLeagueSummary,
} from "@/lib/navo-league";
import { isPromptInCooldown, setPromptCooldown } from "@/lib/skip-cooldown";
import type { DidYouKnowTip } from "@/lib/navo-features";
import {
  AgoraIcon,
  CoursesIcon,
  ResultsIcon,
  ExamCenterIcon,
  RoadSignsIcon,
} from "@/components/ui/agora-icon";
import { RotaAppIcon } from "@/components/rota/road-sign-svg";
import { OSContextMenu } from "./os-context-menu";
import {
  useDidYouKnowState,
  DidYouKnowCard,
  DidYouKnowPopoutModal,
} from "./did-you-know-widget";
import { StudentPhoneModal } from "@/components/student-phone-modal";
import { useServiceVisibilityManager } from "@/hooks/useServiceVisibilityManager";
import { usePendingFriendRequests } from "@/hooks/usePendingFriendRequests";
import { useUnreadMessages } from "@/hooks/useUnreadMessages";
import { useNavoLeagueStudentStatus } from "@/hooks/use-navo-league-enabled";
import { useDesktopIconAlignment } from "@/hooks/use-desktop-alignment";
import { formatLocalizedDate } from "@/lib/date-utils";

import { spaCache } from "@/lib/spa-cache";
import { preloadOSAppModules, preloadOSViewChunk } from "./os-view-preload";

interface OSDesktopViewProps {
  navigate: (view: string, params?: Record<string, string>) => void;
  onOpenSpotlight: () => void;
  isActive?: boolean;
  withContextMenu?: boolean;
}

const WELCOME_DELAY_MS = 180;
const WELCOME_MIN_VISIBLE_MS = 950;
const WELCOME_MAX_WAIT_MS = 9000;

// In-memory per-runtime boot tracking:
// Page reloads verify lightweight readiness without blocking on all app chunks; intra-session returns to #home are instant.
const bootedDesktopInMemory = new Set<string>();

export function OSDesktopView({
  navigate,
  onOpenSpotlight,
  isActive = true,
  withContextMenu = true,
}: OSDesktopViewProps) {
  const { user, loading: authLoading } = useAuth();
  const { t, language } = useLanguage();
  const { config: themeConfig } = useThemeConfig();
  const prefersReducedMotion = useReducedMotion();
  const disableAnimations = Boolean(prefersReducedMotion) || themeConfig.backgroundEnabled === false;
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = useCallback(
    (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en),
    [isRw, isFr]
  );

  const { isServicesPageEnabled, loading: servicesLoading } = useServiceVisibilityManager();
  const pendingFriendRequests = usePendingFriendRequests();
  const unreadMessages = useUnreadMessages();
  const { status: leagueStatus } = useNavoLeagueStudentStatus(user?.id);
  const { alignment } = useDesktopIconAlignment();
  const isCenteredLayout = alignment === "center";

  const continueCacheKey = `desktop_continue_${user?.id || "guest"}_${language}`;
  const phoneCacheKey = user?.id ? `desktop_phone_${user.id}` : null;

  const [continueData, setContinueData] = useState<ContinueLearningData | null>(() =>
    spaCache.get<ContinueLearningData>(continueCacheKey)
  );
  const [dashboardLoaded, setDashboardLoaded] = useState<boolean>(() =>
    spaCache.get<ContinueLearningData>(continueCacheKey) !== null
  );
  const [phoneNumber, setPhoneNumber] = useState<string | null>(() =>
    phoneCacheKey ? spaCache.get<string>(phoneCacheKey) : null
  );
  const [phoneChecked, setPhoneChecked] = useState<boolean>(() =>
    phoneCacheKey ? spaCache.get<string>(phoneCacheKey) !== null : false
  );
  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [phonePromptDismissed, setPhonePromptDismissed] = useState(false);
  const [leagueBannerDismissed, setLeagueBannerDismissed] = useState(false);
  const [dismissedNoticeIds, setDismissedNoticeIds] = useState<string[]>([]);
  const [joiningLeagueFromDesktop, setJoiningLeagueFromDesktop] = useState(false);
  const [queueIndex, setQueueIndex] = useState(0);
  const [noticesCollapsed, setNoticesCollapsed] = useState(false);
  const [isCourseHovered, setIsCourseHovered] = useState(false);
  const [isAgoraHovered, setIsAgoraHovered] = useState(false);
  const [desktopTime, setDesktopTime] = useState("12:00");
  const [desktopDate, setDesktopDate] = useState("");

  const didYouKnow = useDidYouKnowState();

  const bootKey = user?.id ? `user:${user.id}` : "guest";
  const [bootComplete, setBootComplete] = useState<boolean>(() =>
    bootedDesktopInMemory.has(user?.id ? `user:${user.id}` : "guest")
  );
  const [showWelcome, setShowWelcome] = useState(false);
  const welcomeShownAtRef = useRef<number | null>(null);
  const bootCompleteRef = useRef(bootComplete);
  bootCompleteRef.current = bootComplete;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const id = win.requestIdleCallback(() => {
        void preloadOSAppModules();
      }, { timeout: 1500 });
      return () => {
        if (typeof win.cancelIdleCallback === "function") {
          win.cancelIdleCallback(id);
        }
      };
    }
    const timer = setTimeout(() => {
      void preloadOSAppModules();
    }, 300);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (bootedDesktopInMemory.has(bootKey)) {
      setBootComplete(true);
      setShowWelcome(false);
    } else {
      setBootComplete(false);
    }
  }, [authLoading, bootKey]);

  const isDataReady =
    !authLoading &&
    !servicesLoading &&
    dashboardLoaded &&
    (user?.id ? leagueStatus.loaded && phoneChecked : true);

  const bootStepChecks = [
    !authLoading,
    !servicesLoading,
    dashboardLoaded,
    user?.id ? leagueStatus.loaded && phoneChecked : !authLoading,
  ];
  const completedStepsCount = bootStepChecks.filter(Boolean).length;
  const bootPercent = isDataReady
    ? 100
    : Math.max(10, Math.round((completedStepsCount / bootStepChecks.length) * 100));

  const bootStatusText = authLoading
    ? loc("Guhuza konti yawe...", "Connexion à votre compte...", "Connecting your account...")
    : !dashboardLoaded || servicesLoading
    ? loc(
        "Gutegura Amasomo, Contact na Agora...",
        "Chargement de Cours, Contact & Agora...",
        "Loading Courses, Contact & Agora..."
      )
    : user?.id && (!leagueStatus.loaded || !phoneChecked)
    ? loc(
        "Guhuza Navo League n'amajyambere...",
        "Synchronisation de Navo League...",
        "Syncing Navo League readiness..."
      )
    : loc("Byose biriteguye!", "Tout est prêt !", "Ready!");

  const markBooted = useCallback(() => {
    bootedDesktopInMemory.add(bootKey);
    setShowWelcome(false);
    setBootComplete(true);
  }, [bootKey]);

  // Smart OS Welcome Loader:
  // - If everything loads fast (< 180ms), never show the Welcome screen.
  // - If network/chunks take longer than 180ms while Desktop is active, show dramatic Welcome until ready.
  useEffect(() => {
    if (bootComplete || !isActive) return;

    const graceTimer = setTimeout(() => {
      if (!bootCompleteRef.current) {
        welcomeShownAtRef.current = Date.now();
        setShowWelcome(true);
      }
    }, WELCOME_DELAY_MS);

    const safetyTimer = setTimeout(() => {
      markBooted();
    }, WELCOME_MAX_WAIT_MS);

    return () => {
      clearTimeout(graceTimer);
      clearTimeout(safetyTimer);
    };
  }, [bootComplete, isActive, markBooted]);

  useEffect(() => {
    if (bootComplete || !isDataReady) return;

    if (!showWelcome || !welcomeShownAtRef.current) {
      // Loaded before the slow-network grace threshold -> skip Welcome animation completely
      markBooted();
      return;
    }

    const elapsed = Date.now() - welcomeShownAtRef.current;
    const remaining = Math.max(0, WELCOME_MIN_VISIBLE_MS - elapsed);
    const finishTimer = setTimeout(() => {
      markBooted();
    }, remaining);

    return () => clearTimeout(finishTimer);
  }, [bootComplete, isDataReady, showWelcome, markBooted]);

  useEffect(() => {
    const updateClock = () => {
      try {
        const now = new Date();
        setDesktopTime(
          now.toLocaleTimeString("en-GB", {
            timeZone: "Africa/Kigali",
            hour: "2-digit",
            minute: "2-digit",
          })
        );
        const kigaliNow = new Date(
          now.toLocaleString("en-US", { timeZone: "Africa/Kigali" })
        );
        setDesktopDate(
          formatLocalizedDate(kigaliNow, language, {
            weekday: "long",
            month: "long",
            day: "numeric",
          })
        );
      } catch {
        setDesktopTime("12:00");
      }
    };
    updateClock();
    const id = setInterval(updateClock, 15000);
    return () => clearInterval(id);
  }, [language]);

  useEffect(() => {
    if (authLoading && !user?.id) return;
    let isMounted = true;
    const cachedContinue = spaCache.get<ContinueLearningData>(continueCacheKey);
    if (cachedContinue) {
      setContinueData(cachedContinue);
      setDashboardLoaded(true);
    }

    async function loadData(force = false) {
      if (!force && cachedContinue && !spaCache.isStale(continueCacheKey, 60_000)) {
        return;
      }
      try {
        const data = await getDashboardData(language);
        if (isMounted) {
          setContinueData(data.continueLearning);
          if (data.continueLearning) {
            spaCache.set(continueCacheKey, data.continueLearning);
          }
        }
      } catch (err) {
        console.error("Failed to load OS dashboard data:", err);
      } finally {
        if (isMounted) {
          setDashboardLoaded(true);
        }
      }
    }
    void loadData(false);

    const handleStudyUpdated = () => {
      void loadData(true);
    };
    window.addEventListener("navo-study-updated", handleStudyUpdated);
    return () => {
      isMounted = false;
      window.removeEventListener("navo-study-updated", handleStudyUpdated);
    };
  }, [authLoading, user?.id, language, continueCacheKey]);

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setPhoneChecked(false);
      return;
    }

    if (typeof window !== "undefined") {
      const inCooldown = isPromptInCooldown(`navo_phone_prompt_cooldown_${user.id}`);
      const dismissedNever =
        localStorage.getItem(`navo_phone_prompt_never_${user.id}`) === "true";
      setPhonePromptDismissed(inCooldown || dismissedNever);
    }

    const metaPhone = user.user_metadata?.phone_number as string | undefined;
    const cachedPhone = phoneCacheKey ? spaCache.get<string>(phoneCacheKey) : null;
    if (metaPhone && metaPhone.trim()) {
      const clean = metaPhone.trim();
      setPhoneNumber(clean);
      if (phoneCacheKey) spaCache.set(phoneCacheKey, clean);
      setPhoneChecked(true);
    } else if (cachedPhone) {
      setPhoneNumber(cachedPhone);
      setPhoneChecked(true);
    } else {
      const supabase = createClient();
      supabase
        .from("user_profiles")
        .select("phone_number")
        .eq("id", user.id)
        .maybeSingle()
        .then(
          ({ data }) => {
            if (!active) return;
            const clean = data?.phone_number?.trim() || null;
            setPhoneNumber(clean);
            if (clean && phoneCacheKey) spaCache.set(phoneCacheKey, clean);
            setPhoneChecked(true);
          },
          () => {
            if (!active) return;
            setPhoneChecked(true);
          }
        );
    }

    const handleUpdated = (e: Event) => {
      const next = (e as CustomEvent<{ phoneNumber?: string }>)?.detail?.phoneNumber;
      if (next) {
        setPhoneNumber(next);
        if (phoneCacheKey) spaCache.set(phoneCacheKey, next);
      }
    };
    window.addEventListener("navo-phone-updated", handleUpdated);
    return () => {
      active = false;
      window.removeEventListener("navo-phone-updated", handleUpdated);
    };
  }, [user?.id, user?.user_metadata?.phone_number, phoneCacheKey]);

  const dismissPhonePrompt = useCallback(
    (permanent: boolean) => {
      setPhonePromptDismissed(true);
      if (user?.id && typeof window !== "undefined") {
        if (permanent) {
          localStorage.setItem(`navo_phone_prompt_never_${user.id}`, "true");
        } else {
          setPromptCooldown(`navo_phone_prompt_cooldown_${user.id}`);
        }
      }
    },
    [user?.id]
  );

  const leagueInviteMessage =
    leagueStatus.customMessage?.trim() ||
    getDefaultNavoLeagueInviteMessage(language, {
      seasonName: leagueStatus.seasonName,
      requiredCourses: leagueStatus.requiredCourses,
      requiredDays: leagueStatus.requiredDays,
      requiredExams: leagueStatus.requiredExams,
      qualificationMonths: leagueStatus.qualificationMonths,
      countingMode: leagueStatus.countingMode,
    });

  useEffect(() => {
    if (typeof window === "undefined" || !user?.id) return;
    const key = `navo_league_banner_cooldown_${user.id}_${leagueStatus.seasonId}`;
    setLeagueBannerDismissed(isPromptInCooldown(key));
  }, [user?.id, leagueStatus.seasonId]);

  const dismissLeagueBanner = useCallback(() => {
    setLeagueBannerDismissed(true);
    if (typeof window !== "undefined" && user?.id) {
      setPromptCooldown(`navo_league_banner_cooldown_${user.id}_${leagueStatus.seasonId}`);
    }
  }, [user?.id, leagueStatus.seasonId]);

  const dismissLeagueNotice = useCallback(
    (seasonId: string, noticeId: string) => {
      setDismissedNoticeIds((prev) => (prev.includes(noticeId) ? prev : [...prev, noticeId]));
      if (typeof window !== "undefined" && user?.id) {
        setPromptCooldown(`navo_league_notice_cooldown_${user.id}_${seasonId}_${noticeId}`);
      }
    },
    [user?.id]
  );

  const handleDesktopJoinLeague = useCallback(async () => {
    if (joiningLeagueFromDesktop) return;
    setJoiningLeagueFromDesktop(true);
    try {
      const res = await authFetch("/api/navo-league", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "join", seasonId: leagueStatus.seasonId }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to join Navo League");
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
      }
      toast.success(
        loc(
          `Winjiye muri ${leagueStatus.seasonName}!`,
          `Vous avez rejoint ${leagueStatus.seasonName} !`,
          `Joined ${leagueStatus.seasonName}!`
        )
      );
      navigate("navo-league");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to join Navo League");
    } finally {
      setJoiningLeagueFromDesktop(false);
    }
  }, [joiningLeagueFromDesktop, leagueStatus.seasonId, leagueStatus.seasonName, loc, navigate]);

  // Notify student with 3-day cooldown when Navo League is ON, active, and not yet joined
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !isActive ||
      !bootComplete ||
      !user?.id ||
      !leagueStatus.loaded ||
      !leagueStatus.enabled ||
      leagueStatus.periodEnded ||
      leagueStatus.joinExpired ||
      leagueStatus.pendingDeletion ||
      leagueStatus.hasJoined ||
      Boolean(leagueStatus.enrolledSeasonId)
    ) {
      return;
    }

    const notifyKey = `navo_league_toast_cooldown_${user.id}_${leagueStatus.seasonId}`;
    if (isPromptInCooldown(notifyKey)) return;
    setPromptCooldown(notifyKey);

    toast.info(
      loc(
        `Injira muri ${leagueStatus.seasonName}`,
        `Rejoignez ${leagueStatus.seasonName}`,
        `Join ${leagueStatus.seasonName}`
      ),
      {
        description: leagueInviteMessage,
        duration: 7500,
        action: {
          label: loc("Injira", "Rejoindre", "Join Now"),
          onClick: () => void handleDesktopJoinLeague(),
        },
      }
    );
  }, [
    isActive,
    bootComplete,
    user?.id,
    leagueStatus.loaded,
    leagueStatus.enabled,
    leagueStatus.periodEnded,
    leagueStatus.joinExpired,
    leagueStatus.pendingDeletion,
    leagueStatus.hasJoined,
    leagueStatus.enrolledSeasonId,
    leagueStatus.seasonId,
    leagueStatus.seasonName,
    leagueInviteMessage,
    loc,
    handleDesktopJoinLeague,
  ]);

  const getTitle = (key: string, fallback: string) => {
    const val = t(key);
    return val && val !== key ? val : fallback;
  };

  const allDesktopIcons = [
    {
      id: "course",
      title: getTitle("courses", getTitle("courseStudioNav", "Courses")),
      icon: CoursesIcon,
      fullBleedIcon: true,
      fullBleedBg: "bg-white ring-1 ring-black/10 dark:ring-white/15",
      action: () => navigate("course"),
      gradient: "from-white to-zinc-100",
    },
    {
      id: "exams",
      title: getTitle("examCenter", "Exams"),
      icon: ExamCenterIcon,
      fullBleedIcon: true,
      fullBleedBg: "bg-[#E6EEF5] ring-1 ring-black/10 dark:ring-white/15",
      action: () => navigate("exams"),
      gradient: "from-sky-50 to-slate-200",
    },
    {
      id: "navo-league",
      title: "Navo League",
      icon: Trophy,
      action: () => navigate("navo-league"),
      gradient: "from-amber-500 to-orange-600",
    },
    {
      id: "phone",
      title: loc("Contact", "Contact", "Contact"),
      icon: Phone,
      action: () => navigate("phone"),
      gradient: "from-[#00B86B] to-teal-700",
    },
    {
      id: "agora",
      title: "Agora",
      icon: AgoraIcon,
      fullBleedIcon: true,
      fullBleedBg: "bg-[#1E3B56]",
      action: () => navigate("classmates"),
      gradient: "from-[#1E3B56] to-[#12263A]",
      counterBadge:
        pendingFriendRequests + unreadMessages > 0
          ? pendingFriendRequests + unreadMessages > 99
            ? "99+"
            : String(pendingFriendRequests + unreadMessages)
          : undefined,
    },
    {
      id: "signs",
      title: getTitle("trafficSignsCatalog", "Road Signs"),
      icon: RoadSignsIcon,
      fullBleedIcon: true,
      fullBleedBg: "bg-[#12729D]",
      action: () => navigate("course", { module: "signs" }),
      gradient: "from-[#178AB3] to-[#0E6A94]",
    },
    {
      id: "services",
      title: getTitle("services", "Services"),
      icon: Car,
      action: () => navigate("services"),
      gradient: "from-purple-500 to-pink-700",
    },
    {
      id: "rota",
      title: "Rota",
      icon: RotaAppIcon,
      fullBleedIcon: true,
      fullBleedBg: "bg-[#18181B]",
      action: () => navigate("rota"),
      gradient: "from-zinc-900 to-zinc-800",
    },
    {
      id: "results",
      title: getTitle("resultsAnalytics", "Results"),
      icon: ResultsIcon,
      fullBleedIcon: true,
      fullBleedBg: "bg-[#2D6846]",
      action: () => navigate("results"),
      gradient: "from-[#2D6846] to-[#1D472E]",
    },
    {
      id: "settings",
      title: getTitle("systemPreferences", "Preferences"),
      icon: Settings,
      action: () => navigate("settings"),
      gradient: "from-zinc-500 to-zinc-800",
    },
  ];

  const desktopIcons = allDesktopIcons.filter((app) => {
    if (app.id === "services" && !isServicesPageEnabled) return false;
    if (app.id === "navo-league" && !leagueStatus.enabled) return false;
    return true;
  });

  const hasCourseSuggestion = Boolean(
    continueData && (continueData.moduleTitle || continueData.lessonTitle)
  );
  const showLeagueRadialOverlay =
    leagueStatus.enabled &&
    leagueStatus.hasJoined &&
    !leagueStatus.isReady &&
    leagueStatus.readinessPercent < 100;
  const leagueInstallPct = Math.max(0, Math.min(99, leagueStatus.readinessPercent));
  const leagueSweepDeg = Math.round((leagueInstallPct / 100) * 360);

  const welcomeUserName =
    user?.user_metadata?.full_name ||
    user?.email?.split("@")[0] ||
    loc("Umunyeshuri", "Étudiant", "Student");

  const hasAnyPendingDeletion = leagueStatus.leagues.some((l) => l.pendingDeletion);

  type DesktopQueuedMessage =
    | { kind: "league-warning"; id: string; league: NavoLeagueSummary }
    | { kind: "league"; id: "league" }
    | { kind: "phone"; id: "phone" }
    | { kind: "did-you-know"; id: string; tip: DidYouKnowTip };

  const queuedMessages: DesktopQueuedMessage[] = [];
  if (leagueStatus.loaded && user?.id) {
    for (const lg of leagueStatus.leagues) {
      const notice = lg.lastNotice;
      if (!lg.pendingDeletion && !notice) continue;
      const noticeId = notice?.id || `del-${lg.seasonId}-${lg.scheduledDeleteAt || ""}`;
      if (
        dismissedNoticeIds.includes(noticeId) ||
        isPromptInCooldown(`navo_league_notice_cooldown_${user.id}_${lg.seasonId}_${noticeId}`)
      ) {
        continue;
      }
      if (lg.pendingDeletion || notice?.type === "update") {
        queuedMessages.push({
          kind: "league-warning",
          id: `lw:${lg.seasonId}:${noticeId}`,
          league: lg,
        });
      }
    }
  }
  if (
    leagueStatus.loaded &&
    leagueStatus.enabled &&
    !leagueStatus.periodEnded &&
    !leagueStatus.joinExpired &&
    !leagueStatus.pendingDeletion &&
    !leagueBannerDismissed &&
    !leagueStatus.hasJoined &&
    !leagueStatus.enrolledSeasonId
  ) {
    queuedMessages.push({ kind: "league", id: "league" });
  }
  if (phoneChecked && !phoneNumber && !phonePromptDismissed) {
    queuedMessages.push({ kind: "phone", id: "phone" });
  }
  if (didYouKnow.loaded && !didYouKnow.widgetClosed) {
    for (const tip of didYouKnow.tips) {
      queuedMessages.push({ kind: "did-you-know", id: `dyk:${tip.id}`, tip });
    }
  }

  const safeQueueIdx = queuedMessages.length > 0 ? queueIndex % queuedMessages.length : 0;
  const orderedQueue =
    queuedMessages.length > 1
      ? [...queuedMessages.slice(safeQueueIdx), ...queuedMessages.slice(0, safeQueueIdx)]
      : queuedMessages;
  const visibleStack = orderedQueue.slice(0, 3);

  const cycleNextQueuedMessage = () => {
    if (queuedMessages.length <= 1) return;
    setQueueIndex((prev) => (prev + 1) % queuedMessages.length);
  };

  const promoteQueuedMessage = (targetId: string) => {
    const idx = queuedMessages.findIndex((m) => m.id === targetId);
    if (idx >= 0) {
      setQueueIndex(idx);
    }
  };

  const desktopBody = (
    <>
      <div className="relative w-full h-full min-h-0 flex-1 overflow-hidden select-none">
        {/* Slow-Connection OS Welcome Boot Overlay (skipped automatically when loading is fast) */}
        <AnimatePresence>
          {isActive && showWelcome && !bootComplete && (
            <motion.div
              key="navo-os-welcome-loader"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, scale: disableAnimations ? 1 : 1.03 }}
              transition={{ duration: disableAnimations ? 0.1 : 0.38, ease: "easeOut" }}
              role="status"
              aria-live="polite"
              aria-label={loc("Murakaza neza kuri Navo OS", "Bienvenue sur Navo OS", "Welcome to Navo OS")}
              className="fixed inset-0 z-[95] flex flex-col items-center justify-center bg-[#EEF3F6] dark:bg-[#050811] px-6 text-center overflow-hidden"
            >
              {/* Atmospheric Emerald & Cyan Aurora Backdrop */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_68%_50%_at_50%_40%,rgba(0,184,107,0.20),transparent_70%),radial-gradient(ellipse_50%_40%_at_50%_62%,rgba(45,212,191,0.12),transparent_72%)] ${
                  disableAnimations ? "" : "animate-pulse"
                }`}
                style={{ animationDuration: "3.2s" }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_35%,rgba(0,0,0,0.06)_100%)] dark:bg-[radial-gradient(circle_at_center,transparent_30%,rgba(0,0,0,0.65)_100%)]"
              />

              <motion.div
                initial={disableAnimations ? { opacity: 1 } : { opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: disableAnimations ? 0 : 0.42, ease: "easeOut" }}
                className="relative z-10 flex flex-col items-center w-full max-w-sm"
              >
                {/* Dramatic Orbital Crest */}
                <div className="relative mb-8 flex items-center justify-center">
                  {!disableAnimations && (
                    <>
                      <div
                        aria-hidden="true"
                        className="absolute -inset-4 rounded-[34px] border border-cyan-400/25 border-b-cyan-400 animate-spin"
                        style={{ animationDuration: "3.6s", animationDirection: "reverse" }}
                      />
                      <div
                        aria-hidden="true"
                        className="absolute -inset-2 rounded-[28px] border-2 border-emerald-500/25 border-t-[#00B86B] animate-spin"
                        style={{ animationDuration: "1.35s" }}
                      />
                    </>
                  )}
                  <div className="w-20 h-20 rounded-[22px] bg-gradient-to-br from-[#00B86B] via-emerald-500 to-teal-700 text-white font-black text-3xl flex items-center justify-center shadow-2xl shadow-emerald-500/30 ring-1 ring-white/25">
                    N
                  </div>
                </div>

                <span className="text-[10px] font-mono uppercase tracking-[0.28em] text-emerald-600 dark:text-emerald-400 font-semibold mb-2">
                  NAVO OS
                </span>

                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
                  {loc("Murakaza neza", "Bienvenue", "Welcome")}
                </h1>
                {user?.id && (
                  <p className="mt-1.5 text-sm sm:text-base font-medium text-emerald-600 dark:text-emerald-400">
                    {welcomeUserName}
                  </p>
                )}

                {/* Real Multi-Stage Progress Indicator */}
                <div className="mt-7 flex flex-col items-center gap-3 w-64 sm:w-72">
                  <div className="w-full h-1.5 rounded-full bg-zinc-300/80 dark:bg-white/10 overflow-hidden p-[1px]">
                    <motion.div
                      className="h-full rounded-full bg-gradient-to-r from-[#00B86B] via-emerald-400 to-teal-300 relative overflow-hidden"
                      initial={{ width: "8%" }}
                      animate={{ width: `${bootPercent}%` }}
                      transition={{ duration: disableAnimations ? 0 : 0.35, ease: "easeOut" }}
                    >
                      {!disableAnimations && (
                        <motion.span
                          aria-hidden="true"
                          className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent"
                          animate={{ x: ["-120%", "240%"] }}
                          transition={{ repeat: Infinity, duration: 1.15, ease: "easeInOut" }}
                        />
                      )}
                    </motion.div>
                  </div>

                  <div className="w-full flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-muted-foreground truncate">
                      {bootStatusText}
                    </span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                      {bootPercent}%
                    </span>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Desktop Canvas: Non-scrollable, Top-aligned on mobile, Supports Right-Click Align Left or Align Center on desktop */}
        <div
          className={`relative z-10 w-full h-full flex flex-col overflow-hidden ${
            isCenteredLayout
              ? "max-w-5xl mx-auto px-3 sm:px-6 pt-1 pb-2 sm:py-5 items-center justify-start gap-2 sm:gap-5"
              : "justify-start sm:justify-between gap-2 sm:gap-4 px-3 sm:px-5 pt-1 pb-2 sm:py-4"
          }`}
        >
          {/* Desktop Live Kigali Clock & Date (Big Devices Only, Top Center on lg+, Top Right on tablets to avoid icon overlap) */}
          <div
            className={
              isCenteredLayout
                ? "hidden sm:block text-center pt-1 space-y-1 pointer-events-none select-none shrink-0"
                : "hidden sm:block sm:absolute sm:top-5 sm:right-6 sm:text-right lg:top-7 lg:left-1/2 lg:right-auto lg:-translate-x-1/2 lg:text-center space-y-1 pointer-events-none select-none z-10 shrink-0"
            }
          >
            <div
              suppressHydrationWarning
              className="text-6xl md:text-7xl lg:text-8xl font-light leading-none tracking-tight text-foreground tabular-nums drop-shadow-[0_2px_10px_rgba(255,255,255,0.45)] dark:drop-shadow-[0_2px_16px_rgba(0,0,0,0.65)]"
            >
              {desktopTime}
            </div>
            {desktopDate && (
              <div
                suppressHydrationWarning
                className="text-sm sm:text-base md:text-lg lg:text-xl text-foreground/80 dark:text-zinc-200/90 font-medium drop-shadow-[0_1px_4px_rgba(255,255,255,0.5)] dark:drop-shadow-[0_1px_6px_rgba(0,0,0,0.8)]"
              >
                {desktopDate}
              </div>
            )}
          </div>

          {/* Desktop Icons Grid (Top 4-column row grid on small devices; Windows Left Columns or Centered Launchpad on sm+) */}
          <div
            className={
              isCenteredLayout
                ? "w-full grid grid-cols-4 gap-x-1.5 gap-y-2 min-[380px]:gap-x-3 min-[380px]:gap-y-2.5 justify-items-center items-start content-start pt-1 pb-0.5 sm:py-1 sm:flex sm:flex-wrap sm:justify-center sm:items-start sm:gap-x-3 sm:gap-y-3.5 shrink-0"
                : "w-full grid grid-cols-4 gap-x-1.5 gap-y-2 min-[380px]:gap-x-3 min-[380px]:gap-y-2.5 pt-1 pb-0.5 justify-items-center items-start content-start shrink-0 sm:w-auto sm:self-start sm:grid-flow-col sm:grid-rows-4 sm:auto-cols-[92px] sm:gap-x-3 sm:gap-y-3.5 sm:justify-start sm:justify-items-center sm:items-start"
            }
          >
            {desktopIcons.map((app) => {
              const Icon = app.icon;
              const isCourseApp = app.id === "course";
              const isAgoraApp = app.id === "agora";
              const shouldShakeCourse = isCourseApp && hasCourseSuggestion;
              const shouldShakeAgora = isAgoraApp && unreadMessages > 0;
              const isHovered = (isCourseApp && isCourseHovered) || (isAgoraApp && isAgoraHovered);
              const shouldShake = (shouldShakeCourse || shouldShakeAgora) && !isHovered && !disableAnimations;
              const showRadialInstall = app.id === "navo-league" && showLeagueRadialOverlay;

              return (
                <div
                  key={app.id}
                  className={`relative flex flex-col items-center ${
                    isCourseApp && isCourseHovered ? "z-30" : "z-10"
                  }`}
                  onMouseEnter={() => {
                    preloadOSViewChunk(app.id);
                    if (isCourseApp) setIsCourseHovered(true);
                    if (isAgoraApp) setIsAgoraHovered(true);
                  }}
                  onMouseLeave={
                    isCourseApp
                      ? () => setIsCourseHovered(false)
                      : isAgoraApp
                      ? () => setIsAgoraHovered(false)
                      : undefined
                  }
                  onFocus={() => {
                    preloadOSViewChunk(app.id);
                    if (isCourseApp) setIsCourseHovered(true);
                    if (isAgoraApp) setIsAgoraHovered(true);
                  }}
                  onBlur={
                    isCourseApp
                      ? () => setIsCourseHovered(false)
                      : isAgoraApp
                      ? () => setIsAgoraHovered(false)
                      : undefined
                  }
                  onTouchStart={() => {
                    preloadOSViewChunk(app.id);
                  }}
                >
                  <motion.button
                    type="button"
                    whileHover={disableAnimations ? undefined : { y: -2, scale: 1.04 }}
                    whileTap={disableAnimations ? undefined : { scale: 0.94 }}
                    onClick={app.action}
                    aria-label={
                      shouldShakeCourse && continueData
                        ? `${app.title} — ${
                            continueData.moduleTitle ||
                            loc("Komeza Isomo", "Reprendre", "Continue Learning")
                          }`
                        : isAgoraApp && unreadMessages > 0
                        ? `${app.title} — ${unreadMessages} ${loc("ubutumwa bushya", "nouveau(x) message(s)", "unread message(s)")}`
                        : app.title
                    }
                    className="group flex flex-col items-center text-center w-full max-w-[74px] min-[380px]:w-20 min-[380px]:max-w-none sm:w-[88px] cursor-pointer rounded-xl py-1 px-0.5 sm:px-1 hover:bg-black/5 dark:hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 transition-colors"
                  >
                    <motion.div
                      className="relative mb-1.5"
                      animate={
                        shouldShake
                          ? {
                              rotate: [0, -7, 7, -6, 6, -3, 3, 0],
                              scale: [1, 1.03, 1.03, 1.02, 1.02, 1, 1, 1],
                            }
                          : { rotate: 0, scale: 1 }
                      }
                      transition={
                        shouldShake
                          ? {
                              duration: 0.72,
                              repeat: Infinity,
                              repeatDelay: shouldShakeAgora ? 2.4 : 3.2,
                              ease: "easeInOut",
                            }
                          : { duration: disableAnimations ? 0 : 0.2 }
                      }
                    >
                    <div
                        className={`w-11 h-11 min-[380px]:w-12 min-[380px]:h-12 sm:w-14 sm:h-14 rounded-2xl ${
                          "fullBleedIcon" in app && app.fullBleedIcon
                            ? "fullBleedBg" in app && app.fullBleedBg
                              ? app.fullBleedBg
                              : "bg-[#1E3B56]"
                            : `bg-gradient-to-br ${app.gradient}`
                        } text-white flex items-center justify-center shadow-lg group-hover:shadow-xl transition-all relative overflow-hidden`}
                      >
                        {"fullBleedIcon" in app && app.fullBleedIcon ? (
                          <Icon className="w-full h-full relative z-0" />
                        ) : (
                          <Icon className="w-5 h-5 min-[380px]:w-6 min-[380px]:h-6 sm:w-7 sm:h-7 relative z-0" />
                        )}

                        {/* iPhone app-downloading radial clock-sweep progress overlay */}
                        {showRadialInstall && (
                          <div
                            aria-label={`Navo League ${leagueInstallPct}% ready`}
                            className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl transition-all duration-500"
                            style={{
                              background: `conic-gradient(from 0deg, transparent 0deg ${leagueSweepDeg}deg, rgba(9, 9, 11, 0.76) ${leagueSweepDeg}deg 360deg)`,
                            }}
                          >
                            <div className="w-9 h-9 rounded-full bg-zinc-950/75 border border-white/30 flex items-center justify-center">
                              <span className="text-[10px] font-bold text-white tabular-nums leading-none">
                                {leagueInstallPct}%
                              </span>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Courses Active Green Dot Indicator (Top-Right Corner) */}
                      {isCourseApp && (
                        <span
                          title={loc("Birakora", "Actif", "Active")}
                          aria-label={loc("Birakora", "Actif", "Active")}
                          className="absolute -top-1 -right-1 z-20 flex h-3.5 w-3.5 items-center justify-center pointer-events-none"
                        >
                          {!disableAnimations && (
                            <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
                          )}
                          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-background dark:ring-zinc-900 shadow-sm" />
                        </span>
                      )}

                      {/* Warning Dot on Navo League Icon when a league is pending removal */}
                      {app.id === "navo-league" && hasAnyPendingDeletion && (
                        <span
                          title={loc("Iburira rya Navo League", "Alerte Navo League", "League Warning")}
                          className="absolute -top-1 -right-1 z-20 flex h-3.5 w-3.5 items-center justify-center pointer-events-none"
                        >
                          {!disableAnimations && (
                            <span className="absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-80 animate-ping" />
                          )}
                          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-background dark:ring-zinc-900 shadow-sm" />
                        </span>
                      )}

                      {"counterBadge" in app && app.counterBadge && (
                        <span className="absolute -top-1.5 -right-1.5 z-20 min-w-[20px] h-5 px-1.5 text-[10px] font-bold font-mono rounded-full bg-rose-500 text-white shadow-sm ring-2 ring-background flex items-center justify-center tabular-nums">
                          {app.counterBadge}
                        </span>
                      )}
                    </motion.div>

                    <span className="font-medium text-[11px] min-[380px]:text-xs text-foreground tracking-tight leading-tight line-clamp-2 drop-shadow-[0_1px_1px_rgba(255,255,255,0.45)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                      {app.title}
                    </span>
                  </motion.button>

                  {/* Hover / Focus Course Suggestion Popover (never sits statically on the desktop) */}
                  <AnimatePresence>
                    {shouldShakeCourse && isCourseHovered && continueData && (
                      <motion.div
                        role="tooltip"
                        initial={disableAnimations ? { opacity: 1 } : { opacity: 0, x: -6, scale: 0.96 }}
                        animate={{ opacity: 1, x: 0, scale: 1 }}
                        exit={disableAnimations ? { opacity: 0 } : { opacity: 0, x: -4, scale: 0.97 }}
                        transition={{ duration: disableAnimations ? 0 : 0.16, ease: "easeOut" }}
                        className={`pointer-events-none absolute top-full mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-emerald-500/35 bg-card/95 dark:bg-zinc-900/95 backdrop-blur-xl shadow-2xl p-3 text-left z-40 ${
                          isCenteredLayout
                            ? "left-0"
                            : "left-0 sm:top-0 sm:left-full sm:mt-0 sm:ml-3"
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <span className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                              {loc("Komeza Isomo", "Reprendre le cours", "Continue Learning")}
                            </p>
                            <p className="text-xs font-bold text-foreground leading-snug line-clamp-2 mt-0.5">
                              {continueData.moduleTitle ||
                                loc("Komeza Isomo", "Reprendre", "Continue Learning")}
                            </p>
                            {continueData.lessonTitle && (
                              <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2 mt-0.5">
                                {continueData.lessonTitle}
                              </p>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          {/* Bottom Stacked Toast-Style Message Queue (No Desktop Scroll, Collapsible) */}
          {visibleStack.length > 0 && (
            <div
              className={
                isCenteredLayout
                  ? `mt-auto w-full shrink-0 flex flex-col ${
                      noticesCollapsed ? "items-center" : "max-w-xl"
                    }`
                  : `mt-auto sm:mt-0 shrink-0 sm:absolute sm:bottom-4 sm:right-6 z-20 flex flex-col items-end ${
                      noticesCollapsed ? "w-auto self-end" : "w-full sm:w-[340px] md:w-[400px] lg:w-[430px]"
                    }`
              }
            >
              {noticesCollapsed ? (
                <button
                  type="button"
                  onClick={() => setNoticesCollapsed(false)}
                  className={`inline-flex items-center gap-2 rounded-full border backdrop-blur-xl px-3.5 py-2 text-xs font-semibold shadow-lg transition-colors cursor-pointer ${
                    hasAnyPendingDeletion
                      ? "border-rose-500/60 bg-rose-500/15 text-rose-600 dark:text-rose-300 hover:bg-rose-500/25"
                      : "border-border/80 bg-card/90 dark:bg-zinc-900/90 text-foreground hover:bg-card"
                  }`}
                >
                  {hasAnyPendingDeletion ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Bell className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  )}
                  <span className="tabular-nums">
                    {queuedMessages.length}{" "}
                    {queuedMessages.length === 1
                      ? loc("ubutumwa", "avis", "notice")
                      : loc("ubutumwa", "avis", "notices")}
                  </span>
                  <ChevronUp className="h-3.5 w-3.5 opacity-70" />
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setNoticesCollapsed(true)}
                    className="mb-1.5 self-end inline-flex items-center gap-1 rounded-full border border-border/70 bg-card/85 dark:bg-zinc-900/85 backdrop-blur-md px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-card transition-colors cursor-pointer"
                  >
                    <span>{loc("Hisha", "Masquer", "Hide")}</span>
                    <ChevronDown className="h-3 w-3" />
                  </button>
                  <div
                    className={`relative w-full ${
                      visibleStack.length >= 3
                        ? "pt-5"
                        : visibleStack.length === 2
                        ? "pt-2.5"
                        : "pt-0"
                    }`}
                  >
                {[...visibleStack].reverse().map((item) => {
                  const stackPos = visibleStack.findIndex((x) => x.id === item.id);
                  const isFront = stackPos === 0;
                  const stackStyleClass = isFront
                    ? "relative z-30"
                    : stackPos === 1
                    ? "absolute inset-x-0 bottom-0 h-full z-20 origin-top -translate-y-2.5 scale-[0.96] opacity-90 overflow-hidden rounded-2xl cursor-pointer transition-transform duration-200 hover:-translate-y-3"
                    : "absolute inset-x-0 bottom-0 h-full z-10 origin-top -translate-y-5 scale-[0.92] opacity-75 overflow-hidden rounded-2xl cursor-pointer transition-transform duration-200 hover:-translate-y-6";

                  const queueControls =
                    isFront && queuedMessages.length > 1 ? (
                      <>
                        <span className="text-[10px] font-mono tabular-nums text-muted-foreground px-1 select-none">
                          {safeQueueIdx + 1}/{queuedMessages.length}
                        </span>
                        <button
                          type="button"
                          onClick={cycleNextQueuedMessage}
                          title={loc("Ubutumwa bukurikira", "Message suivant", "Next message")}
                          aria-label={loc("Ubutumwa bukurikira", "Message suivant", "Next message")}
                          className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : null;

                  const renderCard = () => {
                    if (item.kind === "league-warning") {
                      const lg = item.league;
                      const isDeletion = lg.pendingDeletion;
                      const notice = lg.lastNotice;
                      const noticeId =
                        notice?.id || `del-${lg.seasonId}-${lg.scheduledDeleteAt || ""}`;
                      const msLeft = lg.scheduledDeleteAt
                        ? Math.max(0, new Date(lg.scheduledDeleteAt).getTime() - Date.now())
                        : 0;
                      const hrsLeft = Math.floor(msLeft / 3_600_000);
                      const minsLeft = Math.floor((msLeft % 3_600_000) / 60_000);
                      const daysLeft = Math.floor(hrsLeft / 24);
                      const remText =
                        daysLeft > 0
                          ? `${daysLeft}d ${hrsLeft % 24}h`
                          : `${hrsLeft}h ${minsLeft}m`;

                      return (
                        <section
                          aria-label={lg.seasonName}
                          className={`w-full rounded-2xl border-2 backdrop-blur-xl p-3 sm:p-3.5 space-y-2 shadow-xl ${
                            isDeletion
                              ? "border-rose-500/70 bg-gradient-to-br from-rose-500/20 via-amber-500/15 to-card/95 dark:from-rose-950/90 dark:via-amber-950/75 dark:to-zinc-900/95"
                              : "border-amber-500/60 bg-gradient-to-br from-amber-500/20 via-orange-500/10 to-card/95 dark:from-amber-950/85 dark:to-zinc-900/95"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`h-6 w-6 rounded-lg flex items-center justify-center shrink-0 ${
                                  isDeletion
                                    ? "bg-rose-500 text-white"
                                    : "bg-amber-500 text-white"
                                }`}
                              >
                                <AlertTriangle className="h-3.5 w-3.5" />
                              </span>
                              <p
                                className={`text-xs sm:text-sm font-bold truncate ${
                                  isDeletion
                                    ? "text-rose-600 dark:text-rose-300"
                                    : "text-amber-700 dark:text-amber-300"
                                }`}
                              >
                                {isDeletion
                                  ? loc(
                                      `Iburira: ${lg.seasonName}`,
                                      `Alerte suppression: ${lg.seasonName}`,
                                      `Removal Warning: ${lg.seasonName}`
                                    )
                                  : loc(
                                      `Impinduka muri ${lg.seasonName}`,
                                      `Mise à jour: ${lg.seasonName}`,
                                      `Update: ${lg.seasonName}`
                                    )}
                              </p>
                            </div>

                            <div
                              className={`flex items-center gap-1 shrink-0 ${
                                !isFront ? "pointer-events-none" : ""
                              }`}
                            >
                              {queueControls}
                              <button
                                type="button"
                                onClick={() => dismissLeagueNotice(lg.seasonId, noticeId)}
                                tabIndex={!isFront ? -1 : undefined}
                                aria-label={loc("Funga", "Fermer", "Dismiss")}
                                className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <p className="text-[11px] sm:text-xs font-medium text-foreground leading-snug line-clamp-2">
                            {notice?.message ||
                              loc(
                                "Iri rushanwa rigiye gukurwaho n'ubuyobozi.",
                                "Cette ligue va être supprimée.",
                                "This league is scheduled for removal by Admin."
                              )}
                          </p>

                          <div
                            className={`flex items-center justify-between gap-2 pt-0.5 ${
                              !isFront ? "pointer-events-none" : ""
                            }`}
                          >
                            <p
                              className={`text-[10px] font-mono font-bold tabular-nums truncate ${
                                isDeletion
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-amber-700 dark:text-amber-400"
                              }`}
                            >
                              {isDeletion
                                ? `${loc("Kurwaho mu", "Suppression dans", "Removes in")} ${remText}`
                                : loc("Byahinduwe n'ubuyobozi", "Mis à jour par l'admin", "Updated by Admin")}
                            </p>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => dismissLeagueNotice(lg.seasonId, noticeId)}
                                tabIndex={!isFront ? -1 : undefined}
                                className="px-2 py-1 rounded-lg border border-border bg-background/70 hover:bg-muted text-foreground text-[11px] font-medium transition-colors cursor-pointer"
                              >
                                {loc("Simbuka", "Plus tard", "Skip")}
                              </button>
                              <button
                                type="button"
                                onClick={() => navigate("navo-league")}
                                tabIndex={!isFront ? -1 : undefined}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-white text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                                  isDeletion
                                    ? "bg-rose-600 hover:bg-rose-700"
                                    : "bg-amber-600 hover:bg-amber-700"
                                }`}
                              >
                                <span>{loc("Reba", "Voir", "Open")}</span>
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        </section>
                      );
                    }

                    if (item.kind === "league") {
                      return (
                        <section
                          aria-label={leagueStatus.seasonName}
                          className="w-full rounded-2xl border border-amber-500/35 bg-card/95 dark:bg-zinc-900/95 backdrop-blur-xl p-3 sm:p-3.5 space-y-2 shadow-lg"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="h-6 w-6 rounded-lg bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                                <Trophy className="h-3.5 w-3.5" />
                              </span>
                              <p className="text-xs sm:text-sm font-bold text-foreground truncate">
                                {loc(
                                  `Injira muri ${leagueStatus.seasonName}`,
                                  `Rejoignez ${leagueStatus.seasonName}`,
                                  `Join ${leagueStatus.seasonName}`
                                )}
                              </p>
                            </div>

                            <div
                              className={`flex items-center gap-1 shrink-0 ${
                                !isFront ? "pointer-events-none" : ""
                              }`}
                            >
                              {queueControls}
                              <button
                                type="button"
                                onClick={dismissLeagueBanner}
                                tabIndex={!isFront ? -1 : undefined}
                                aria-label={loc("Funga", "Fermer", "Dismiss")}
                                className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <p className="text-[11px] sm:text-xs text-muted-foreground leading-snug line-clamp-2">
                            {leagueInviteMessage}
                          </p>

                          <div
                            className={`flex items-center justify-between gap-2 pt-0.5 ${
                              !isFront ? "pointer-events-none" : ""
                            }`}
                          >
                            <p className="text-[10px] font-mono text-amber-600 dark:text-amber-400 tabular-nums truncate">
                              {leagueStatus.countingMode === "after_join"
                                ? loc("Bibarwa nyuma yo kwinjira", "Compté après inscription", "Counts after join")
                                : loc("Bibarwa mu gihe cy'irushanwa", "Dans la fenêtre active", "In season window")}
                            </p>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={dismissLeagueBanner}
                                tabIndex={!isFront ? -1 : undefined}
                                className="px-2 py-1 rounded-lg border border-border bg-background/70 hover:bg-muted text-foreground text-[11px] font-medium transition-colors cursor-pointer"
                              >
                                {loc("Simbuka", "Plus tard", "Not Now")}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDesktopJoinLeague()}
                                disabled={joiningLeagueFromDesktop}
                                tabIndex={!isFront ? -1 : undefined}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                              >
                                {joiningLeagueFromDesktop ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : null}
                                <span>
                                  {loc("Injira muri Navo League", "Rejoindre", "Join Navo League")}
                                </span>
                                {!joiningLeagueFromDesktop && <ArrowRight className="h-3 w-3" />}
                              </button>
                            </div>
                          </div>
                        </section>
                      );
                    }

                    if (item.kind === "phone") {
                      return (
                        <section
                          aria-label={loc(
                            "Shyiramo nimero yawe ya telefone",
                            "Ajoutez votre numéro de téléphone",
                            "Add your phone number"
                          )}
                          className="w-full rounded-2xl border border-emerald-500/35 bg-card/95 dark:bg-zinc-900/95 backdrop-blur-xl p-3 sm:p-3.5 space-y-2 shadow-lg"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="h-6 w-6 rounded-lg bg-[#00B86B]/15 text-[#00B86B] flex items-center justify-center shrink-0">
                                <Phone className="h-3.5 w-3.5" />
                              </span>
                              <p className="text-xs sm:text-sm font-bold text-foreground truncate">
                                {loc(
                                  "Shyiramo nimero yawe ya telefone",
                                  "Ajoutez votre numéro de téléphone",
                                  "Add your phone number"
                                )}
                              </p>
                            </div>

                            <div
                              className={`flex items-center gap-1 shrink-0 ${
                                !isFront ? "pointer-events-none" : ""
                              }`}
                            >
                              {queueControls}
                              <button
                                type="button"
                                onClick={() => dismissPhonePrompt(true)}
                                tabIndex={!isFront ? -1 : undefined}
                                aria-label="Don't ask again"
                                className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <p className="text-[11px] sm:text-xs text-muted-foreground leading-snug line-clamp-2">
                            {loc(
                              "Akira amakuru y'ingenzi kandi uvugane n'abarimu bawe bitagoranye.",
                              "Recevez les infos importantes et joignez vos instructeurs.",
                              "Receive updates and connect easily with instructors."
                            )}
                          </p>

                          <div
                            className={`flex items-center justify-end gap-1.5 pt-0.5 ${
                              !isFront ? "pointer-events-none" : ""
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => dismissPhonePrompt(false)}
                              tabIndex={!isFront ? -1 : undefined}
                              className="px-2.5 py-1 rounded-lg border border-border bg-background/70 hover:bg-muted text-foreground text-[11px] font-medium transition-colors cursor-pointer"
                            >
                              {loc("Simbuka", "Plus tard", "Skip")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPhoneModalOpen(true)}
                              tabIndex={!isFront ? -1 : undefined}
                              className="px-2.5 py-1 rounded-lg bg-[#00B86B] hover:bg-[#00A35E] text-white text-xs font-semibold transition-colors cursor-pointer"
                            >
                              {loc("Shyiramo", "Ajouter", "Add Number")}
                            </button>
                          </div>
                        </section>
                      );
                    }

                    return (
                      <DidYouKnowCard
                        tip={item.tip}
                        heading={didYouKnow.heading}
                        compact
                        isQueuedBehind={!isFront}
                        queueControls={queueControls}
                        onClose={() => didYouKnow.dismissTip(item.tip.id)}
                      />
                    );
                  };

                  return (
                    <div
                      key={item.id}
                      onClick={!isFront ? () => promoteQueuedMessage(item.id) : undefined}
                      aria-hidden={!isFront || undefined}
                      className={stackStyleClass}
                    >
                      {renderCard()}
                    </div>
                  );
                })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <DidYouKnowPopoutModal
        open={didYouKnow.popoutOpen}
        tip={didYouKnow.currentTip}
        heading={didYouKnow.heading}
        onClose={didYouKnow.closePopout}
      />

      <StudentPhoneModal
        open={phoneModalOpen}
        onOpenChange={setPhoneModalOpen}
        initialPhone={phoneNumber}
        onSaved={(savedPhone) => setPhoneNumber(savedPhone)}
        onSkip={(permanent) => dismissPhonePrompt(permanent)}
      />
    </>
  );

  if (withContextMenu) {
    return (
      <OSContextMenu navigate={navigate} onOpenSpotlight={onOpenSpotlight}>
        {desktopBody}
      </OSContextMenu>
    );
  }

  return desktopBody;
}
