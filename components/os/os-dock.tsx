"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Compass,
  Settings,
  Sparkles,
} from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { useThemeConfig } from "@/lib/theme-config";
import {
  AgoraIcon,
  CoursesIcon,
  ResultsIcon,
  ExamCenterIcon,
} from "@/components/ui/agora-icon";
import { usePendingFriendRequests } from "@/hooks/usePendingFriendRequests";
import { useUnreadMessages } from "@/hooks/useUnreadMessages";
import { preloadOSViewChunk } from "./os-view-preload";

export interface OSDockProps {
  activeView: string;
  navigate: (view: string, params?: Record<string, string>) => void;
  onOpenSpotlight: () => void;
}

interface DockItem {
  id: string;
  view: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
  fullBleedIcon?: boolean;
  fullBleedBg?: string;
  badge?: string | number;
}

export function OSDock({ activeView, navigate, onOpenSpotlight }: OSDockProps) {
  const { t, language } = useLanguage();
  const { config: themeConfig } = useThemeConfig();
  const animationsEnabled = themeConfig.backgroundEnabled !== false;
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en);

  const pendingFriendRequests = usePendingFriendRequests();
  const unreadMessages = useUnreadMessages();

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [isExamActive, setIsExamActive] = useState<boolean>(false);
  const [isSmallScreen, setIsSmallScreen] = useState<boolean>(false);

  const checkExamState = () => {
    if (typeof window === "undefined") return;
    setIsExamActive(sessionStorage.getItem("exam-active") === "true");
  };

  useEffect(() => {
    checkExamState();
    window.addEventListener("exam-state-change", checkExamState);
    window.addEventListener("storage", checkExamState);
    return () => {
      window.removeEventListener("exam-state-change", checkExamState);
      window.removeEventListener("storage", checkExamState);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsSmallScreen(mq.matches);
    update();
    if (mq.addEventListener) {
      mq.addEventListener("change", update);
      return () => mq.removeEventListener("change", update);
    }
    mq.addListener?.(update);
    return () => mq.removeListener?.(update);
  }, []);

  if (isExamActive) {
    return null;
  }

  const getLabel = (key: string, fallback: string) => {
    const val = t(key);
    return val && val !== key ? val : fallback;
  };

  const totalAgoraAlerts = pendingFriendRequests + unreadMessages;

  // Curated Dock apps: Desktop, Courses, Exam, Agora, Results, and Settings
  const items: DockItem[] = [
    {
      id: "home",
      view: "home",
      title: isSmallScreen ? "nPhone" : getLabel("desktop", "Desktop"),
      icon: Compass,
      color: "from-sky-500 to-indigo-600",
    },
    {
      id: "course",
      view: "course",
      title: getLabel("courses", getLabel("courseStudioNav", "Courses")),
      icon: CoursesIcon,
      color: "from-white to-zinc-100",
      fullBleedIcon: true,
      fullBleedBg: "bg-white ring-1 ring-black/10 dark:ring-white/15",
    },
    {
      id: "exams",
      view: "exams",
      title: loc("Ibizamini", "Examen", "Exam"),
      icon: ExamCenterIcon,
      color: "from-sky-50 to-slate-200",
      fullBleedIcon: true,
      fullBleedBg: "bg-[#E6EEF5] ring-1 ring-black/10 dark:ring-white/15",
    },
    {
      id: "agora",
      view: "classmates",
      title: "Agora",
      icon: AgoraIcon,
      color: "from-[#1E3B56] to-[#12263A]",
      fullBleedIcon: true,
      fullBleedBg: "bg-[#1E3B56]",
      badge:
        totalAgoraAlerts > 0
          ? totalAgoraAlerts > 99
            ? "99+"
            : totalAgoraAlerts
          : undefined,
    },
    {
      id: "results",
      view: "results",
      title: getLabel("resultsAnalytics", "Results"),
      icon: ResultsIcon,
      color: "from-[#2D6846] to-[#1D472E]",
      fullBleedIcon: true,
      fullBleedBg: "bg-[#2D6846]",
    },
    {
      id: "settings",
      view: "settings",
      title: loc("Igenamiterere", "Paramètres", "Settings"),
      icon: Settings,
      color: "from-zinc-500 to-zinc-700",
    },
  ];

  const handleNavClick = (item: DockItem, e: React.MouseEvent) => {
    if (
      isExamActive ||
      (typeof window !== "undefined" && sessionStorage.getItem("exam-active") === "true")
    ) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const isActive =
      activeView === item.view ||
      (item.view === "exams" && activeView === "exam") ||
      (item.view === "course" &&
        (activeView === "traffic-rules" || activeView === "terminal")) ||
      (item.view === "classmates" &&
        (activeView === "chat" || activeView === "chat/conversation" || activeView === "classmates/group-results"));
    if (isActive && item.view !== "home") {
      navigate("home");
    } else {
      navigate(item.view);
    }
  };

  return (
    <div
      data-os-dock="true"
      className="fixed bottom-2.5 left-1/2 -translate-x-1/2 z-[75] max-w-[calc(100vw-1rem)] select-none"
    >
      <nav
        aria-label="Navo OS Dock"
        className="flex items-center gap-1.5 sm:gap-2 px-2.5 py-2 rounded-2xl border border-border/80 dark:border-white/15 bg-card/85 dark:bg-zinc-900/80 backdrop-blur-2xl shadow-2xl overflow-x-auto scrollbar-none"
      >
        {items.map((item) => {
          const Icon = item.icon;
          const isActive =
            activeView === item.view ||
            (item.view === "exams" && activeView === "exam") ||
            (item.view === "course" &&
              (activeView === "traffic-rules" || activeView === "terminal")) ||
            (item.view === "classmates" &&
              (activeView === "chat" || activeView === "chat/conversation" || activeView === "classmates/group-results"));

          const isCourseItem = item.id === "course";
          const shouldShakeAgora =
            item.id === "agora" &&
            unreadMessages > 0 &&
            hoveredId !== "agora" &&
            animationsEnabled;

          return (
            <div
              key={item.id}
              className="relative flex flex-col items-center shrink-0"
              onMouseEnter={() => setHoveredId(item.id)}
              onMouseLeave={() => setHoveredId(null)}
            >
              <AnimatePresence>
                {hoveredId === item.id && (
                  <motion.div
                    initial={animationsEnabled ? { opacity: 0, y: 6, scale: 0.94 } : { opacity: 1, y: -4, scale: 1 }}
                    animate={{ opacity: 1, y: -4, scale: 1 }}
                    exit={animationsEnabled ? { opacity: 0, y: 4, scale: 0.94 } : { opacity: 0 }}
                    transition={{ duration: animationsEnabled ? 0.12 : 0 }}
                    className="hidden sm:block absolute -top-9 px-2.5 py-1 rounded-lg bg-popover dark:bg-zinc-900 text-popover-foreground dark:text-white text-[11px] font-medium border border-border/70 dark:border-white/15 whitespace-nowrap pointer-events-none shadow-lg"
                  >
                    {item.title}
                  </motion.div>
                )}
              </AnimatePresence>

              <motion.button
                type="button"
                aria-label={
                  item.id === "agora" && unreadMessages > 0
                    ? `${item.title} — ${unreadMessages} ${loc("ubutumwa bushya", "nouveau(x) message(s)", "unread message(s)")}`
                    : item.title
                }
                onMouseEnter={() => preloadOSViewChunk(item.view)}
                onFocus={() => preloadOSViewChunk(item.view)}
                onTouchStart={() => preloadOSViewChunk(item.view)}
                onClick={(e) => handleNavClick(item, e)}
                animate={
                  shouldShakeAgora
                    ? {
                        rotate: [0, -8, 8, -7, 7, -4, 4, 0],
                        scale: [1, 1.05, 1.05, 1.03, 1.03, 1, 1, 1],
                      }
                    : { rotate: 0, scale: 1 }
                }
                transition={
                  shouldShakeAgora
                    ? {
                        duration: 0.72,
                        repeat: Infinity,
                        repeatDelay: 2.4,
                        ease: "easeInOut",
                      }
                    : { duration: animationsEnabled ? 0.15 : 0 }
                }
                className={`relative w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center ${
                  item.fullBleedIcon ? `${item.fullBleedBg || "bg-[#1E3B56]"}` : `bg-gradient-to-br ${item.color}`
                } text-white shadow-md ${
                  animationsEnabled
                    ? "transition-transform duration-150 hover:-translate-y-1 hover:scale-105 active:scale-95"
                    : ""
                } cursor-pointer`}
              >
                <div className="w-full h-full rounded-xl overflow-hidden flex items-center justify-center">
                  {item.fullBleedIcon ? (
                    <Icon className="w-full h-full" />
                  ) : (
                    <Icon className="w-5 h-5" />
                  )}
                </div>

                {/* Courses Active Green Dot Indicator (Top-Right Corner) */}
                {isCourseItem && (
                  <span
                    title={loc("Birakora", "Actif", "Active")}
                    aria-label={loc("Birakora", "Actif", "Active")}
                    className="absolute -top-1 -right-1 z-20 flex h-3 w-3 items-center justify-center pointer-events-none"
                  >
                    {animationsEnabled && (
                      <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
                    )}
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-background dark:ring-zinc-900 shadow-sm" />
                  </span>
                )}

                {item.badge !== undefined && (
                  <span className="absolute -top-1.5 -right-1.5 z-20 min-w-[18px] h-[18px] px-1 bg-rose-500 text-white rounded-full text-[9px] font-bold flex items-center justify-center border-2 border-background dark:border-zinc-900 tabular-nums">
                    {item.badge}
                  </span>
                )}
              </motion.button>

              <span
                className={`w-1.5 h-1.5 rounded-full mt-1 transition-all ${
                  isActive ? "bg-foreground dark:bg-white" : "bg-transparent"
                }`}
              />
            </div>
          );
        })}

        <div className="hidden sm:block w-px h-8 bg-border/70 dark:bg-white/15 mx-0.5 shrink-0" />

        <div
          className="hidden sm:flex relative flex-col items-center shrink-0"
          onMouseEnter={() => setHoveredId("spotlight")}
          onMouseLeave={() => setHoveredId(null)}
        >
          <AnimatePresence>
            {hoveredId === "spotlight" && (
              <motion.div
                initial={animationsEnabled ? { opacity: 0, y: 6, scale: 0.94 } : { opacity: 1, y: -4, scale: 1 }}
                animate={{ opacity: 1, y: -4, scale: 1 }}
                exit={animationsEnabled ? { opacity: 0, y: 4, scale: 0.94 } : { opacity: 0 }}
                transition={{ duration: animationsEnabled ? 0.12 : 0 }}
                className="hidden sm:block absolute -top-9 px-2.5 py-1 rounded-lg bg-popover dark:bg-zinc-900 text-popover-foreground dark:text-white text-[11px] font-medium border border-border/70 dark:border-white/15 whitespace-nowrap pointer-events-none shadow-lg"
              >
                {t("spotlightSearch") || "Spotlight Search"} (⌘K)
              </motion.div>
            )}
          </AnimatePresence>

          <button
            type="button"
            onClick={onOpenSpotlight}
            aria-label={t("spotlightSearch") || "Spotlight Search"}
            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-muted/80 hover:bg-muted dark:bg-white/10 dark:hover:bg-white/18 border border-border/60 dark:border-white/10 flex items-center justify-center text-amber-500 shadow-md ${
              animationsEnabled
                ? "transition-transform duration-150 hover:-translate-y-1 hover:scale-105 active:scale-95"
                : ""
            } cursor-pointer`}
          >
            <Sparkles className="w-5 h-5" />
          </button>
          <span className="w-1.5 h-1.5 mt-1" />
        </div>
      </nav>
    </div>
  );
}
