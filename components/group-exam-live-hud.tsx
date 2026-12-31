"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  Users,
  CheckCircle2,
  XCircle,
  Flame,
  X,
  Clock,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import { canViewUserAvatar } from "@/lib/avatar-helper";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

export interface ParticipantProgress {
  userId: string;
  currentIndex: number;
  answeredCount: number;
  totalQuestions: number;
  timestamp: number;
}

interface ParticipantData {
  user_id: string;
  status: "pending" | "joined" | "ready" | "in_progress" | "completed" | "abandoned" | string;
  exam_attempt_id?: string | null;
  profile?: {
    id?: string;
    full_name?: string;
    username?: string;
    avatar_url?: string;
  };
  exam_attempt?: {
    score?: number;
    score_percentage?: number;
    duration_seconds?: number;
    total_questions?: number;
    completed_at?: string;
  } | null;
  liveProgress?: ParticipantProgress;
}

interface GroupExamLiveHUDProps {
  challengeId: string;
  currentUserId: string;
  currentIndex: number;
  answeredCount: number;
  totalQuestions: number;
  isExamActive: boolean;
}

export function GroupExamLiveHUD({
  challengeId,
  currentUserId,
  currentIndex,
  answeredCount,
  totalQuestions,
  isExamActive,
}: GroupExamLiveHUDProps) {
  const { t, language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = useCallback(
    (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en),
    [isRw, isFr]
  );

  const supabaseRef = useRef(createClient());
  const supabase = supabaseRef.current;

  const storageKey = `navo_group_hud_hidden_${challengeId}`;

  const [participants, setParticipants] = useState<ParticipantData[]>([]);
  const [liveProgressMap, setLiveProgressMap] = useState<Record<string, ParticipantProgress>>({});
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isHidden, setIsHidden] = useState<boolean>(() => {
    if (typeof window === "undefined" || !challengeId) return false;
    try {
      return sessionStorage.getItem(storageKey) === "1";
    } catch {
      return false;
    }
  });
  const [recentlyCompleted, setRecentlyCompleted] = useState<Record<string, boolean>>({});

  const containerRef = useRef<HTMLDivElement>(null);
  const previousStatusRef = useRef<Record<string, string>>({});
  const channelRef = useRef<any>(null);
  const lastBroadcastRef = useRef<number>(0);

  const setHiddenPersisted = useCallback(
    (next: boolean) => {
      setIsHidden(next);
      if (next) setIsOpen(false);
      try {
        if (typeof window !== "undefined") {
          if (next) {
            sessionStorage.setItem(storageKey, "1");
          } else {
            sessionStorage.removeItem(storageKey);
          }
        }
      } catch {
        // ignore storage errors
      }
    },
    [storageKey]
  );

  const fetchParticipants = useCallback(async () => {
    if (!challengeId) return;
    try {
      const res = await fetch(`/api/exam-challenges/${challengeId}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.participants) {
        const unique = Array.from(
          new Map(
            (data.participants as ParticipantData[]).map((p) => [p.user_id, p])
          ).values()
        );
        setParticipants(unique);
      }
    } catch (error) {
      console.warn("Failed to fetch live participants in HUD:", error);
    }
  }, [challengeId]);

  useEffect(() => {
    void fetchParticipants();
  }, [fetchParticipants]);

  useEffect(() => {
    const newRecentlyCompleted: Record<string, boolean> = {};
    let hasNew = false;

    participants.forEach((p) => {
      const isCompleted = p.status === "completed" || !!p.exam_attempt;
      const prevStatus = previousStatusRef.current[p.user_id];

      if (prevStatus && prevStatus !== "completed" && isCompleted) {
        newRecentlyCompleted[p.user_id] = true;
        hasNew = true;
      }
      previousStatusRef.current[p.user_id] = isCompleted ? "completed" : p.status || "in_progress";
    });

    if (hasNew) {
      setRecentlyCompleted((prev) => ({ ...prev, ...newRecentlyCompleted }));
      const timer = setTimeout(() => {
        setRecentlyCompleted((prev) => {
          const next = { ...prev };
          Object.keys(newRecentlyCompleted).forEach((k) => delete next[k]);
          return next;
        });
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [participants]);

  useEffect(() => {
    if (!challengeId) return;

    const channelName = `exam_challenge_${challengeId}`;
    const channel = supabase.channel(channelName, {
      config: { broadcast: { self: false } },
    });

    channel
      .on("broadcast", { event: "participant_progress" }, (payload: any) => {
        if (payload.payload?.userId) {
          const prog = payload.payload as ParticipantProgress;
          setLiveProgressMap((prev) => ({
            ...prev,
            [prog.userId]: prog,
          }));
        }
      })
      .on("broadcast", { event: "participant_finished" }, () => {
        void fetchParticipants();
      })
      .on("broadcast", { event: "participant_abandoned" }, () => {
        void fetchParticipants();
      })
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "exam_challenge_participants",
          filter: `challenge_id=eq.${challengeId}`,
        },
        () => {
          void fetchParticipants();
        }
      )
      .subscribe();

    channelRef.current = channel;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchParticipants();
      }
    }, 15_000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, [challengeId, supabase, fetchParticipants]);

  useEffect(() => {
    if (!isExamActive || !challengeId || !currentUserId) return;

    const now = Date.now();
    if (now - lastBroadcastRef.current >= 600) {
      lastBroadcastRef.current = now;
      if (channelRef.current) {
        channelRef.current.send({
          type: "broadcast",
          event: "participant_progress",
          payload: {
            userId: currentUserId,
            currentIndex,
            answeredCount,
            totalQuestions,
            timestamp: now,
          },
        });
      }
    }
  }, [currentIndex, answeredCount, totalQuestions, isExamActive, challengeId, currentUserId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isOpen]);

  const getInitials = (name?: string) => {
    if (!name) return "?";
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  if (!challengeId || participants.length === 0) {
    return null;
  }

  const completedCount = participants.filter((p) => p.status === "completed" || !!p.exam_attempt).length;
  const youTag = loc("(Wowe)", "(Vous)", "(You)");

  // When hidden by the student, render only a minimal non-blocking inline restore chip
  if (isHidden) {
    return (
      <div className="flex items-center justify-end select-none">
        <button
          type="button"
          onClick={() => setHiddenPersisted(false)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium text-muted-foreground hover:text-foreground bg-muted/40 hover:bg-muted/80 border border-border/50 transition-colors cursor-pointer tabular-nums"
          title={loc("Erekana abo muri gukorana", "Afficher les participants", "Show group participants")}
        >
          <Eye className="h-3 w-3" />
          <span>
            {loc("Itsinda", "Groupe", "Group")} ({participants.length})
          </span>
        </button>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative w-full select-none z-20">
      {/* Compact Non-Blocking Inline Bar (Never floats over question text or options) */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border border-border/60 bg-card/80 dark:bg-zinc-900/75 backdrop-blur-md">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
          aria-expanded={isOpen}
          aria-label={isOpen ? "Collapse participants list" : "Expand participants list"}
        >
          <div className="flex -space-x-1.5 shrink-0">
            {participants.slice(0, 4).map((p, idx) => {
              const name = p.profile?.full_name || p.profile?.username || `S${idx + 1}`;
              return (
                <Avatar key={p.user_id || idx} className="h-5 w-5 ring-2 ring-background">
                  {canViewUserAvatar(p.profile?.avatar_url, p.user_id, currentUserId) &&
                    p.profile?.avatar_url && <AvatarImage src={p.profile.avatar_url} alt={name} />}
                  <AvatarFallback className="text-[9px] font-bold bg-primary/15 text-primary">
                    {getInitials(name)}
                  </AvatarFallback>
                </Avatar>
              );
            })}
          </div>

          <div className="min-w-0 flex items-center gap-1.5 text-xs">
            <span className="font-semibold text-foreground truncate tabular-nums">
              {participants.length} {t("participants") || loc("Abanyeshuri", "Participants", "Participants")}
            </span>
            <span className="text-muted-foreground/60">·</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap">
              {completedCount}/{participants.length} {loc("basoje", "terminés", "done")}
            </span>
          </div>

          <span className="text-muted-foreground group-hover:text-foreground shrink-0 ml-auto">
            {isOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </span>
        </button>

        <div className="h-4 w-px bg-border/60 shrink-0" />

        <button
          type="button"
          onClick={() => setHiddenPersisted(true)}
          title={loc("Hisha iyi bar kugira ngo itakubangamira", "Masquer cette barre", "Hide participants bar")}
          aria-label={loc("Hisha", "Masquer", "Hide")}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-muted/70 transition-colors cursor-pointer shrink-0"
        >
          <EyeOff className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{loc("Hisha", "Masquer", "Hide")}</span>
        </button>
      </div>

      {/* Expandable Dropdown Drawer Anchored Below the Inline Bar */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            className="absolute left-0 right-0 sm:left-auto sm:right-0 sm:w-96 mt-2 z-50 rounded-2xl border border-border/80 bg-card/98 dark:bg-zinc-950/98 backdrop-blur-xl shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-border/60 bg-muted/40 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="h-4 w-4 text-primary shrink-0" />
                <div className="min-w-0">
                  <h4 className="text-xs font-bold text-foreground truncate">
                    {t("liveParticipantsHUD") || loc("Abo Muri Gukorana", "Camarades en direct", "Live Classmates Status")}
                  </h4>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {completedCount} / {participants.length} {loc("basoje", "terminés", "completed")}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setHiddenPersisted(true)}
                  className="h-7 px-2 text-[11px] text-muted-foreground hover:text-foreground gap-1"
                >
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>{loc("Hisha", "Masquer", "Hide")}</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsOpen(false)}
                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="p-2.5 overflow-y-auto space-y-1.5 max-h-[50vh]">
              {participants.map((p, index) => {
                const isMe = p.user_id === currentUserId;
                const liveProg = isMe
                  ? { currentIndex, answeredCount, totalQuestions, timestamp: Date.now() }
                  : liveProgressMap[p.user_id];

                const isCompleted = p.status === "completed" || !!p.exam_attempt;
                const isAbandoned = p.status === "abandoned";
                const isPending = p.status === "pending" || p.status === "invited";
                const isReadyOrJoined = p.status === "ready" || p.status === "joined";
                const isJustCompleted = !!recentlyCompleted[p.user_id];

                const currAnswered = isCompleted
                  ? p.exam_attempt?.total_questions || totalQuestions
                  : liveProg?.answeredCount ?? 0;
                const currentQuestionNumber = isCompleted
                  ? p.exam_attempt?.total_questions || totalQuestions
                  : liveProg?.currentIndex !== undefined
                  ? liveProg.currentIndex + 1
                  : isMe
                  ? currentIndex + 1
                  : 1;

                const progressPercent = Math.min(
                  100,
                  Math.round((currAnswered / (totalQuestions || 20)) * 100)
                );

                const name =
                  p.profile?.full_name ||
                  p.profile?.username ||
                  (isMe ? t("you") || "You" : `Student ${index + 1}`);

                return (
                  <motion.div
                    key={p.user_id || index}
                    layout
                    animate={{ scale: isJustCompleted ? [1, 1.02, 1] : 1 }}
                    transition={{ duration: 0.2 }}
                    className={cn(
                      "flex items-center justify-between gap-3 p-2.5 rounded-xl border text-xs",
                      isMe
                        ? "bg-primary/10 border-primary/35"
                        : isCompleted
                        ? "bg-emerald-500/5 border-emerald-500/25"
                        : isAbandoned
                        ? "bg-destructive/5 border-destructive/20 opacity-70"
                        : "bg-background/60 border-border/60"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <Avatar className="h-7 w-7 border shrink-0">
                        {canViewUserAvatar(p.profile?.avatar_url, p.user_id, currentUserId) &&
                          p.profile?.avatar_url && (
                            <AvatarImage src={p.profile.avatar_url} alt={name} />
                          )}
                        <AvatarFallback className="text-[10px] font-bold bg-primary/10 text-primary">
                          {getInitials(name)}
                        </AvatarFallback>
                      </Avatar>

                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-foreground truncate text-xs">
                          {name}{" "}
                          {isMe && (
                            <span className="text-[10px] font-bold text-primary">{youTag}</span>
                          )}
                        </p>
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
                          {isCompleted ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>{t("participantFinished") || "Finished"}</span>
                            </span>
                          ) : isAbandoned ? (
                            <span className="text-destructive font-medium flex items-center gap-1">
                              <XCircle className="h-3 w-3" />
                              <span>{t("examLeftParticipant") || "Left"}</span>
                            </span>
                          ) : isPending ? (
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              <span>{t("notJoinedYet") || "Pending"}</span>
                            </span>
                          ) : isReadyOrJoined ? (
                            <span className="text-sky-600 dark:text-sky-400 font-medium flex items-center gap-1">
                              <Users className="h-3 w-3" />
                              <span>{t("inLobbyWaiting") || "Ready"}</span>
                            </span>
                          ) : (
                            <span className="text-amber-600 dark:text-amber-400 font-medium flex items-center gap-1 tabular-nums">
                              <Flame className="h-3 w-3" />
                              <span>
                                {t("answering") || "Q"}
                                {currentQuestionNumber}
                              </span>
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    <span
                      className={cn(
                        "font-mono text-xs font-bold tabular-nums shrink-0",
                        isCompleted
                          ? "text-emerald-600 dark:text-emerald-400"
                          : isAbandoned
                          ? "text-destructive"
                          : "text-foreground"
                      )}
                    >
                      {isCompleted ? "100%" : isAbandoned ? "—" : `${progressPercent}%`}
                    </span>
                  </motion.div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
