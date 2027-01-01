"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { createClient } from "@/lib/supabase/client";
import { authFetch } from "@/lib/e2e-crypto";
import { rotaAudio } from "@/lib/rota/audio";
import {
  getRotaCategoryLabel,
  getRotaDifficultyLabel,
  getRotaStrings,
} from "@/lib/rota/i18n";
import {
  normalizeRotaLanguage,
  normalizeRotaRoomCode,
  ROTA_MAX_PLAYERS,
  ROTA_MIN_PLAYERS,
  type RotaCategory,
  type RotaCategoryRecord,
  type RotaClientRoom,
  type RotaDifficulty,
  type RotaDifficultyLevel,
  type RotaEntryMode,
  type RotaJudgeMode,
  type RotaLanguage,
  type RotaOptionLetter,
  type RotaRoomSummary,
  type RotaRoomVisibility,
} from "@/lib/rota/types";
import {
  RotaAppIcon,
  PlayroomRoadSign,
  FriendsRoadSign,
  BotRoadSign,
  RotaCarBadge,
  CheckeredFlagIcon,
} from "@/components/rota/road-sign-svg";
import { RotaWheel } from "@/components/rota/rota-wheel";
import { RotaQuestionComposer } from "@/components/rota/rota-question-composer";
import { RotaQuestionStage } from "@/components/rota/rota-question-stage";
import { RotaPodium } from "@/components/rota/rota-podium";
import { RotaAvatar } from "@/components/rota/rota-avatar";
import { RoomCodeShare, getPublicShareOrigin } from "@/components/room-code-share";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import {
  Users,
  KeyRound,
  Volume2,
  VolumeX,
  Plus,
  Trash2,
  Play,
  ArrowLeft,
  ArrowRight,
  Loader2,
  Flame,
  Send,
  LogOut,
  Wifi,
  WifiOff,
  CheckCircle2,
  XCircle,
  Clock,
  Bot,
  X,
  RotateCcw,
  Flag,
  Sparkles,
  Globe,
  Lock,
} from "lucide-react";

interface FriendItem {
  id: string;
  full_name?: string;
  username?: string;
  avatar_url?: string;
}

export interface RotaViewProps {
  navigate: (view: string, params?: Record<string, string>) => void;
  params?: Record<string, string>;
}

const ALL_DIFF_LEVELS: RotaDifficultyLevel[] = ["easy", "medium", "hard"];
const TIMER_PRESETS = [15, 30, 60, 90];

export function RotaView({ navigate, params }: RotaViewProps) {
  const prefersReduced = useReducedMotion();
  const { user } = useAuth();
  const { language: appLanguage } = useLanguage();
  const supabaseRef = useRef(createClient());
  const supabase = supabaseRef.current;

  const defaultLang = normalizeRotaLanguage(appLanguage);
  const [uiLang, setUiLang] = useState<RotaLanguage>(defaultLang);
  const strings = useMemo(() => getRotaStrings(uiLang), [uiLang]);

  const [room, setRoom] = useState<RotaClientRoom | null>(null);
  const [activeCode, setActiveCode] = useState<string>("");
  const [loadingRoom, setLoadingRoom] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [muted, setMuted] = useState(false);

  // Hub setup state
  const [hubMode, setHubMode] = useState<"choose" | "friends" | "playroom" | "bot">("choose");
  const [codeRoomTab, setCodeRoomTab] = useState<"enter" | "create">("enter");
  const [draftVisibility, setDraftVisibility] = useState<RotaRoomVisibility>("public");
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [draftCustomCode, setDraftCustomCode] = useState("");
  const [draftLang, setDraftLang] = useState<RotaLanguage>(defaultLang);
  const [draftCategory, setDraftCategory] = useState<RotaCategory>("all");
  const [draftDifficulty, setDraftDifficulty] = useState<RotaDifficulty>("all");
  const [draftUseDifficulty, setDraftUseDifficulty] = useState(true);
  const [draftEnabledDiffs, setDraftEnabledDiffs] = useState<RotaDifficultyLevel[]>([...ALL_DIFF_LEVELS]);
  const [draftRoundsInput, setDraftRoundsInput] = useState("8");
  const [draftUnlimitedRounds, setDraftUnlimitedRounds] = useState(false);
  const [draftTimerInput, setDraftTimerInput] = useState("30");
  const [draftStreakBonus, setDraftStreakBonus] = useState(true);
  const [draftAutoPick, setDraftAutoPick] = useState(false);
  const [draftJudgeMode, setDraftJudgeMode] = useState<RotaJudgeMode>("ai");
  const [draftAddBot, setDraftAddBot] = useState(false);
  const [categories, setCategories] = useState<RotaCategoryRecord[]>([]);
  const [lobbyRoundsInput, setLobbyRoundsInput] = useState("8");
  const [lobbyTimerInput, setLobbyTimerInput] = useState("30");
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [selectedFriends, setSelectedFriends] = useState<Set<string>>(new Set());
  const [inviteOpen, setInviteOpen] = useState(false);
  const [quitToScoresRoom, setQuitToScoresRoom] = useState<RotaClientRoom | null>(null);
  const [openRooms, setOpenRooms] = useState<RotaRoomSummary[]>([]);
  const [botStepLoading, setBotStepLoading] = useState(false);
  const [botStepError, setBotStepError] = useState<string | null>(null);
  const [hoveredMode, setHoveredMode] = useState<"playroom" | "friends" | "bot" | null>(null);

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const roomVersionRef = useRef<number>(0);
  const lastRevealSoundAtRef = useRef<number>(0);
  const lastSummaryVersionRef = useRef<number>(0);
  const botStepTriggeredRef = useRef<string>("");
  const joinedParamRef = useRef<string>("");

  const userId = user?.id || "";

  useEffect(() => {
    setUiLang(room?.settings.language || defaultLang);
  }, [room?.settings.language, defaultLang]);

  useEffect(() => {
    if (room) {
      setLobbyRoundsInput(String(room.settings.rounds));
      setLobbyTimerInput(String(room.settings.timerSeconds));
    }
  }, [room?.settings.rounds, room?.settings.timerSeconds]);

  useEffect(() => {
    rotaAudio.setMuted(muted);
  }, [muted]);

  // Play outcome sounds on reveal transitions
  useEffect(() => {
    if (!room) return;
    if (room.phase === "reveal" && room.lastReveal) {
      if (room.lastReveal.revealedAt !== lastRevealSoundAtRef.current) {
        lastRevealSoundAtRef.current = room.lastReveal.revealedAt;
        if (room.lastReveal.isCorrect) rotaAudio.playCorrect();
        else rotaAudio.playWrong();
      }
    } else if (room.phase === "summary") {
      if (room.version !== lastSummaryVersionRef.current) {
        lastSummaryVersionRef.current = room.version;
        rotaAudio.playPodium();
      }
    }
  }, [room]);

  // Ensure and fetch Rota categories (creates missing defaults on server automatically)
  useEffect(() => {
    if (!userId) return;
    let active = true;
    authFetch("/api/rota/questions?mode=categories", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { categories: [] }))
      .then((data) => {
        if (active && Array.isArray(data.categories)) {
          setCategories(data.categories);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId]);

  // Fetch active, invited, and open rooms for quick join & Code Room Console
  useEffect(() => {
    if (!userId || room) return;
    let active = true;
    const checkPending = () => {
      authFetch("/api/rota/rooms", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { myRooms: [], invitedRooms: [], openRooms: [] }))
        .then((data) => {
          if (!active) return;
          const merged: RotaRoomSummary[] = [];
          const seen = new Set<string>();
          for (const item of [
            ...(data?.invitedRooms || []),
            ...(data?.myRooms || []),
            ...(data?.openRooms || []),
          ]) {
            if (item?.code && !seen.has(item.code)) {
              seen.add(item.code);
              merged.push(item);
            }
          }
          setOpenRooms(merged);
        })
        .catch(() => {
          if (active) setOpenRooms([]);
        });
    };
    checkPending();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") checkPending();
    }, 30_000);
    window.addEventListener("focus", checkPending);
    window.addEventListener("rota-invite-updated", checkPending);
    return () => {
      active = false;
      window.clearInterval(id);
      window.removeEventListener("focus", checkPending);
      window.removeEventListener("rota-invite-updated", checkPending);
    };
  }, [userId, room, hubMode]);

  // Load accepted friends for Play with Friends / Lobby Invite (and refresh on friend updates or invite toggle)
  const loadFriends = useCallback(async () => {
    if (!userId) return;
    try {
      const r = await authFetch("/api/classmate-requests", { cache: "no-store" });
      if (!r.ok) return;
      const data = await r.json();
      const map = new Map<string, FriendItem>();
      for (const req of data.requests || []) {
        if (req.status === "accepted" && req.other_user && req.other_user.id !== userId) {
          const u = req.other_user;
          if (!map.has(u.id)) {
            map.set(u.id, {
              id: u.id,
              full_name: u.full_name || u.username || "Driver",
              username: u.username,
              avatar_url: u.avatar_url,
            });
          }
        }
      }
      setFriends(Array.from(map.values()));
    } catch {
      // Ignore transient network error
    }
  }, [userId]);

  useEffect(() => {
    void loadFriends();
    const onFriendsUpdated = () => void loadFriends();
    window.addEventListener("friend-request-updated", onFriendsUpdated);
    return () => {
      window.removeEventListener("friend-request-updated", onFriendsUpdated);
    };
  }, [loadFriends]);

  useEffect(() => {
    if (inviteOpen) {
      void loadFriends();
    }
  }, [inviteOpen, loadFriends]);

  const fetchLatestRoom = useCallback(async (code: string) => {
    try {
      const res = await authFetch(`/api/rota/rooms/${encodeURIComponent(code)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        if (res.status === 404) {
          setRoom(null);
          setActiveCode("");
          roomVersionRef.current = 0;
        }
        return;
      }
      const data = await res.json();
      if (data?.room) {
        if (data.room.version >= roomVersionRef.current || data.room.code !== code) {
          roomVersionRef.current = data.room.version;
          setRoom(data.room);
          setActiveCode(data.room.code);
        }
      }
    } catch {
      // Ignore transient network hiccup
    }
  }, []);

  const broadcastSync = useCallback((eventName = "state_sync", version?: number) => {
    const ch = channelRef.current;
    if (!ch) return;
    void ch.send({
      type: "broadcast",
      event: eventName,
      payload: { version: version || roomVersionRef.current, at: Date.now() },
    });
  }, []);

  const dispatchActionRaw = useCallback(
    async (
      code: string,
      payload: Record<string, any>,
      options?: { silent?: boolean }
    ): Promise<Record<string, any> | null> => {
      if (!options?.silent) setSubmitting(true);
      try {
        const res = await authFetch(
          `/api/rota/rooms/${encodeURIComponent(code)}/action`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (!options?.silent && data?.error) toast.error(data.error);
          return null;
        }
        if (data.room) {
          roomVersionRef.current = data.room.version;
          setRoom(data.room);
          setActiveCode(data.room.code);
          broadcastSync(data.event || "state_sync", data.room.version);
        }
        return data;
      } catch {
        if (!options?.silent) toast.error("Network error. Please retry.");
        return null;
      } finally {
        if (!options?.silent) setSubmitting(false);
      }
    },
    [broadcastSync]
  );

  const dispatchAction = useCallback(
    async (
      code: string,
      payload: Record<string, any>,
      options?: { silent?: boolean }
    ): Promise<RotaClientRoom | null> => {
      const data = await dispatchActionRaw(code, payload, options);
      return (data?.room as RotaClientRoom) || null;
    },
    [dispatchActionRaw]
  );

  // Supabase Realtime channel per room code
  useEffect(() => {
    if (!activeCode) {
      setConnected(false);
      return;
    }

    const channel = supabase.channel(`rota-room:${activeCode}`, {
      config: { broadcast: { self: false } },
    });
    channelRef.current = channel;

    const handleSync = () => {
      void fetchLatestRoom(activeCode);
    };

    channel
      .on("broadcast", { event: "state_sync" }, handleSync)
      .on("broadcast", { event: "spin_started" }, handleSync)
      .on("broadcast", { event: "question_sent" }, handleSync)
      .on("broadcast", { event: "reply_sent" }, handleSync)
      .on("broadcast", { event: "answer_revealed" }, handleSync)
      .subscribe((status) => {
        setConnected(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") {
          void fetchLatestRoom(activeCode);
        }
      });

    // Gentle fallback sync if broadcast packet drops on mobile networks
    const pollId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchLatestRoom(activeCode);
      }
    }, 15_000);

    return () => {
      window.clearInterval(pollId);
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [activeCode, supabase, fetchLatestRoom]);

  // Auto-join when launched from invite link / notification param (?code=NAVO-XXXXXX)
  useEffect(() => {
    const paramCode = normalizeRotaRoomCode(params?.code);
    if (!paramCode || !userId || joinedParamRef.current === paramCode) return;
    joinedParamRef.current = paramCode;
    setLoadingRoom(true);
    void dispatchAction(paramCode, { action: "join" })
      .finally(() => setLoadingRoom(false));
  }, [params?.code, userId, dispatchAction]);

  // Safety fallback so spinning phase always completes even if host tab backgrounded or disconnected
  useEffect(() => {
    if (!room || room.phase !== "spinning" || !room.currentSpin) return;
    const extraWait = room.hostId === userId ? 1400 : 3200;
    const delay = Math.max(
      1800,
      room.currentSpin.startedAt + room.currentSpin.durationMs - Date.now() + extraWait
    );
    const id = window.setTimeout(() => {
      void dispatchAction(room.code, { action: "finish_spin" }, { silent: true });
    }, delay);
    return () => window.clearTimeout(id);
  }, [room?.phase, room?.currentSpin?.nonce, room?.hostId, room?.code, userId, dispatchAction]);

  const runBotStep = useCallback(
    async (code: string) => {
      setBotStepLoading(true);
      setBotStepError(null);
      try {
        const res = await authFetch(
          `/api/rota/rooms/${encodeURIComponent(code)}/action`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "bot_step" }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setBotStepError(data?.error || strings.sofiaFailedHint);
          return;
        }
        if (data?.room) {
          roomVersionRef.current = data.room.version;
          setRoom(data.room);
          setActiveCode(data.room.code);
          broadcastSync(data.event || "state_sync", data.room.version);
        }
      } catch {
        setBotStepError(strings.sofiaFailedHint);
      } finally {
        setBotStepLoading(false);
      }
    },
    [broadcastSync, strings.sofiaFailedHint]
  );

  // Host triggers bot answer after natural delay (keyed strictly on primitives so room polls don't cancel it)
  const botQuestionId = room?.currentQuestion?.id || "";
  const botActivePlayer = room?.players.find((p) => p.id === room?.activePlayerId);
  const botActiveIsBot = Boolean(botActivePlayer?.isBot);
  const botRoomCode = room?.code || "";
  const botPhase = room?.phase || "";
  const botHostId = room?.hostId || "";

  useEffect(() => {
    setBotStepError(null);
    setBotStepLoading(false);
  }, [botQuestionId, botPhase]);

  useEffect(() => {
    if (!botRoomCode || botPhase !== "question" || !botQuestionId) return;
    if (botHostId !== userId || !botActiveIsBot) return;

    const key = `${botRoomCode}:${botQuestionId}`;
    if (botStepTriggeredRef.current === key) return;
    botStepTriggeredRef.current = key;

    const delay = 1400 + Math.floor(Math.random() * 800);
    const id = window.setTimeout(() => {
      void runBotStep(botRoomCode);
    }, delay);
    return () => window.clearTimeout(id);
  }, [botRoomCode, botPhase, botQuestionId, botHostId, botActiveIsBot, userId, runBotStep]);

  const parsedDraftRounds = Math.max(
    1,
    Math.min(100, Math.round(Number(draftRoundsInput) || 8))
  );

  const parsedDraftTimer = Math.max(
    5,
    Math.min(300, Math.round(Number(draftTimerInput) || 30))
  );

  const handleCreateRoom = async (entryMode: RotaEntryMode, forceBot = false) => {
    setSubmitting(true);
    const visibility: RotaRoomVisibility =
      entryMode === "friends" ? "private" : forceBot ? "private" : draftVisibility;
    const includeInvites =
      entryMode === "friends" || (entryMode === "playroom" && !forceBot && visibility === "private");
    try {
      const res = await authFetch("/api/rota/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entryMode,
          visibility,
          customCode:
            entryMode === "playroom" && !forceBot && draftCustomCode.trim()
              ? draftCustomCode.trim()
              : undefined,
          addBot: forceBot || draftAddBot,
          inviteUserIds: includeInvites ? Array.from(selectedFriends) : [],
          settings: {
            language: draftLang,
            category: draftCategory,
            difficulty: draftUseDifficulty ? draftDifficulty : "all",
            useDifficulty: draftUseDifficulty,
            enabledDifficulties: draftEnabledDiffs,
            rounds: parsedDraftRounds,
            unlimitedRounds: draftUnlimitedRounds,
            timerSeconds: parsedDraftTimer,
            streakBonus: draftStreakBonus,
            autoPickQuestions: draftAutoPick,
            judgeMode: draftJudgeMode,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.room) {
        toast.error(data?.error || "Could not create room.");
        return;
      }
      const invitedCount = Number(data.invitedCount || 0);
      roomVersionRef.current = data.room.version;
      setRoom(data.room);
      setActiveCode(data.room.code);
      setSelectedFriends(new Set());
      setDraftCustomCode("");
      if (invitedCount > 0) {
        toast.success(`${strings.roomCode}: ${data.room.code} · ${strings.inviteSent} ${invitedCount}`);
      } else {
        toast.success(`${strings.roomCode}: ${data.room.code}`);
      }
    } catch {
      toast.error("Could not create room.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinRoom = async (codeOverride?: string) => {
    const code = normalizeRotaRoomCode(codeOverride ?? joinCodeInput);
    if (!code) {
      toast.error(strings.joinPlayroomHint);
      return;
    }
    setLoadingRoom(true);
    const joined = await dispatchAction(code, { action: "join" });
    setLoadingRoom(false);
    if (joined) {
      setJoinCodeInput("");
    }
  };

  const handleLeaveRoom = async () => {
    joinedParamRef.current = "";
    if (!room) {
      setQuitToScoresRoom(null);
      setHubMode("choose");
      return;
    }
    await dispatchAction(room.code, { action: "leave" }, { silent: true });
    setRoom(null);
    setQuitToScoresRoom(null);
    setActiveCode("");
    roomVersionRef.current = 0;
    setHubMode("choose");
  };

  const handleQuitToScores = async () => {
    if (!room) return;
    if (isHost) {
      await dispatchAction(room.code, { action: "finish_game" });
      return;
    }
    joinedParamRef.current = "";
    const snapshot: RotaClientRoom = { ...room, phase: "summary" };
    setQuitToScoresRoom(snapshot);
    await dispatchAction(room.code, { action: "leave" }, { silent: true });
    setRoom(null);
    setActiveCode("");
    roomVersionRef.current = 0;
  };

  const isHost = Boolean(room && room.hostId === userId);
  const activePlayer = room?.players.find((p) => p.id === room.activePlayerId) || null;
  const questionerPlayer = room?.players.find((p) => p.id === room.questionerPlayerId) || null;
  const isMyTurnToAnswer = Boolean(room && room.activePlayerId === userId);
  const canAskQuestion = Boolean(
    room &&
      room.phase === "asking" &&
      (room.questionerPlayerId === userId || room.hostId === userId)
  );
  const canJudge = Boolean(
    room &&
      room.phase === "judging" &&
      (room.questionerPlayerId === userId || room.hostId === userId)
  );

  const rankedPlayers = useMemo(() => {
    if (!room) return [];
    return [...room.players].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.name.localeCompare(b.name);
    });
  }, [room]);

  // --------------------------------------------------------------------------
  // Local Quit-to-Scores Snapshot (when non-host quits mid-game to view scores)
  // --------------------------------------------------------------------------
  if (!room && quitToScoresRoom) {
    return (
      <div className="min-h-full w-full bg-background text-foreground p-4 sm:p-6">
        <div className="max-w-4xl mx-auto rounded-2xl border border-border bg-card p-5 sm:p-6">
          <RotaPodium
            players={quitToScoresRoom.players}
            history={quitToScoresRoom.history}
            strings={strings}
            isHost={false}
            onPlayAgain={async () => {
              setQuitToScoresRoom(null);
              setHubMode("choose");
            }}
            onBackToHub={() => {
              setQuitToScoresRoom(null);
              setHubMode("choose");
            }}
          />
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // Hub / Entry Screen
  // --------------------------------------------------------------------------
  if (!room) {
    return (
      <div className="min-h-full w-full bg-background text-foreground p-4 sm:p-6">
        <div className="max-w-5xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-14 h-14 rounded-2xl border border-border bg-[#18181B] flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
                <RotaAppIcon className="w-full h-full" />
              </div>
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                  {strings.appTitle}
                </h1>
                <p className="text-xs text-muted-foreground">{strings.appSubtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-0.5 p-1 rounded-full border border-border/70 bg-muted/80">
                {(["rw", "en", "fr"] as RotaLanguage[]).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => {
                      setUiLang(l);
                      setDraftLang(l);
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-semibold uppercase cursor-pointer transition-colors ${
                      uiLang === l
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loadingRoom ? (
            <div className="rounded-2xl border border-border bg-card p-10 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin text-primary" />
              <span>{strings.joining}</span>
            </div>
          ) : hubMode === "choose" ? (
            <div className="relative flex flex-col items-center justify-center py-6 sm:py-10 gap-8 overflow-hidden rounded-3xl border border-border/60 bg-card/40 dark:bg-zinc-950/50">
              {/* Subtle wheel-dial SVG backdrop */}
              <svg
                viewBox="0 0 600 320"
                className="pointer-events-none absolute inset-0 w-full h-full opacity-50 dark:opacity-35"
                aria-hidden="true"
                preserveAspectRatio="xMidYMid slice"
              >
                <circle
                  cx="300"
                  cy="160"
                  r="210"
                  fill="none"
                  stroke="currentColor"
                  className="text-border"
                  strokeWidth="1"
                  strokeDasharray="6 10"
                />
                <circle
                  cx="300"
                  cy="160"
                  r="145"
                  fill="none"
                  stroke="currentColor"
                  className="text-border"
                  strokeWidth="1"
                />
                <circle
                  cx="300"
                  cy="160"
                  r="255"
                  fill="none"
                  stroke={
                    hoveredMode === "playroom"
                      ? "#2563EB"
                      : hoveredMode === "friends"
                      ? "#DC2626"
                      : hoveredMode === "bot"
                      ? "#DC2626"
                      : "currentColor"
                  }
                  className={hoveredMode ? "transition-colors duration-200" : "text-border/60 transition-colors duration-200"}
                  strokeWidth={hoveredMode ? "2" : "1"}
                  strokeDasharray="12 18"
                  opacity={hoveredMode ? "0.7" : "0.4"}
                />
              </svg>

              {/* Soft ambient radial tint responding to hovered road sign */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 transition-opacity duration-300"
                style={{
                  opacity: hoveredMode ? 1 : 0.45,
                  background:
                    hoveredMode === "playroom"
                      ? "radial-gradient(circle at 25% 48%, rgba(37,99,235,0.16), transparent 52%)"
                      : hoveredMode === "friends"
                      ? "radial-gradient(circle at 50% 42%, rgba(220,38,38,0.16), transparent 52%)"
                      : hoveredMode === "bot"
                      ? "radial-gradient(circle at 75% 48%, rgba(220,38,38,0.16), transparent 52%)"
                      : "radial-gradient(circle at 50% 50%, rgba(37,99,235,0.06), transparent 60%)",
                }}
              />

              {/* Authentic Custom Road-Sign Mode Buttons */}
              <div className="relative z-10 flex flex-col sm:flex-row items-center justify-center gap-8 sm:gap-9 lg:gap-14 px-4">
                {(
                  [
                    {
                      id: "playroom" as const,
                      shape: "circle" as const,
                      title: strings.createPlayroom,
                      meta: "CODE · RACE",
                      haloBorder: "border-blue-500/65",
                      accentText: "text-blue-600 dark:text-blue-400",
                      dropShadowClass:
                        "drop-shadow-[0_12px_18px_rgba(37,99,235,0.34)] group-hover:drop-shadow-[0_18px_28px_rgba(37,99,235,0.52)]",
                      focusRing: "focus-visible:ring-blue-500",
                      signHoverClass: "group-hover:rotate-[120deg]",
                      sizeClass: "w-36 h-36 sm:w-40 sm:h-40 md:w-44 md:h-44",
                      wrapperClass: "",
                      delay: 0.04,
                      renderSign: () => <PlayroomRoadSign className="w-full h-full" />,
                      onClick: () => {
                        rotaAudio.playTick();
                        setDraftAddBot(false);
                        setDraftVisibility("public");
                        setCodeRoomTab("enter");
                        setHubMode("playroom");
                      },
                    },
                    {
                      id: "friends" as const,
                      shape: "circle" as const,
                      title: strings.playWithFriends,
                      meta: `${friends.length} ${strings.players.toLowerCase()}`,
                      haloBorder: "border-red-500/70",
                      accentText: "text-red-600 dark:text-red-400",
                      dropShadowClass:
                        "drop-shadow-[0_12px_18px_rgba(220,38,38,0.32)] group-hover:drop-shadow-[0_18px_28px_rgba(220,38,38,0.5)]",
                      focusRing: "focus-visible:ring-red-500",
                      signHoverClass: "group-hover:scale-[1.04]",
                      sizeClass: "w-40 h-40 sm:w-44 sm:h-44 md:w-48 md:h-48",
                      wrapperClass: "sm:-translate-y-2.5",
                      delay: 0.1,
                      renderSign: () => <FriendsRoadSign className="w-full h-full" />,
                      onClick: () => {
                        rotaAudio.playTick();
                        setDraftAddBot(false);
                        setDraftVisibility("private");
                        setHubMode("friends");
                      },
                    },
                    {
                      id: "bot" as const,
                      shape: "triangle" as const,
                      title:
                        uiLang === "rw"
                          ? "Kina na Sofia"
                          : uiLang === "fr"
                          ? "Solo vs Bot"
                          : "Solo vs Bot",
                      meta:
                        uiLang === "rw"
                          ? "Wenyine · AI"
                          : uiLang === "fr"
                          ? "Entraînement · IA"
                          : "Practice · AI",
                      haloBorder: "border-red-500/70",
                      accentText: "text-red-600 dark:text-red-400",
                      dropShadowClass:
                        "drop-shadow-[0_12px_18px_rgba(220,38,38,0.32)] group-hover:drop-shadow-[0_18px_28px_rgba(220,38,38,0.52)]",
                      focusRing: "focus-visible:ring-red-500",
                      signHoverClass: "group-hover:scale-[1.05] group-hover:-rotate-2",
                      sizeClass: "w-40 h-[150px] sm:w-44 sm:h-[164px] md:w-48 md:h-[180px]",
                      wrapperClass: "",
                      delay: 0.16,
                      renderSign: () => <BotRoadSign className="w-full h-full" />,
                      onClick: () => {
                        rotaAudio.playTick();
                        setDraftAddBot(true);
                        setHubMode("bot");
                      },
                    },
                  ] as const
                ).map((item) => {
                  const isActiveHover = hoveredMode === item.id;
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      initial={prefersReduced ? false : { opacity: 0, scale: 0.86, y: 18 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={{ type: "spring", stiffness: 360, damping: 22, delay: item.delay }}
                      whileHover={prefersReduced ? undefined : { y: -8, scale: 1.05 }}
                      whileTap={prefersReduced ? undefined : { y: 4, scale: 0.96 }}
                      onMouseEnter={() => setHoveredMode(item.id)}
                      onMouseLeave={() => setHoveredMode((curr) => (curr === item.id ? null : curr))}
                      onFocus={() => setHoveredMode(item.id)}
                      onBlur={() => setHoveredMode((curr) => (curr === item.id ? null : curr))}
                      onClick={item.onClick}
                      className={`group flex flex-col items-center gap-4 cursor-pointer rounded-3xl p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-4 focus-visible:ring-offset-background ${item.focusRing} ${item.wrapperClass}`}
                    >
                      {/* Authentic road sign shape */}
                      <div className="relative flex items-center justify-center">
                        {/* Outer dashed hover halo matching sign shape */}
                        {item.shape === "circle" ? (
                          <motion.span
                            aria-hidden="true"
                            animate={
                              prefersReduced
                                ? undefined
                                : isActiveHover
                                ? { rotate: 360, opacity: 1, scale: 1.09 }
                                : { rotate: 0, opacity: 0, scale: 0.98 }
                            }
                            transition={
                              isActiveHover
                                ? {
                                    rotate: { duration: 10, ease: "linear", repeat: Infinity },
                                    opacity: { duration: 0.18 },
                                    scale: { type: "spring", stiffness: 300, damping: 20 },
                                  }
                                : { duration: 0.2 }
                            }
                            className={`pointer-events-none absolute -inset-2.5 rounded-full border-2 border-dashed ${item.haloBorder}`}
                          />
                        ) : (
                          <motion.svg
                            viewBox="0 0 112 106"
                            aria-hidden="true"
                            animate={
                              prefersReduced
                                ? undefined
                                : isActiveHover
                                ? { opacity: 1, scale: 1.08 }
                                : { opacity: 0, scale: 0.96 }
                            }
                            transition={{ type: "spring", stiffness: 300, damping: 20 }}
                            className="pointer-events-none absolute -inset-3 w-[calc(100%+1.5rem)] h-[calc(100%+1.5rem)]"
                          >
                            <path
                              d="M 56 6 L 106 96 L 6 96 Z"
                              fill="none"
                              stroke="#EF4444"
                              strokeWidth="2.2"
                              strokeDasharray="6 5"
                              strokeLinejoin="round"
                            />
                          </motion.svg>
                        )}

                        {/* Ground shadow disc underneath the sign */}
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute -bottom-3.5 left-1/2 -translate-x-1/2 w-24 h-3 rounded-full bg-black/30 dark:bg-black/55 blur-sm transition-transform duration-200 group-hover:scale-75 group-hover:opacity-60"
                        />

                        {/* Custom vector road sign */}
                        <div
                          className={`relative ${item.sizeClass} transition-[filter,transform] duration-500 ease-out select-none ${
                            item.dropShadowClass
                          } ${prefersReduced ? "" : item.signHoverClass}`}
                        >
                          {item.renderSign()}
                        </div>
                      </div>

                      {/* Crisp label & cue neatly below the road sign */}
                      <div className="flex flex-col items-center gap-0.5 text-center pt-1">
                        <span className="text-base md:text-lg font-extrabold tracking-tight text-foreground leading-tight">
                          {item.title}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${item.accentText}`}
                        >
                          <span>{item.meta}</span>
                          <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                        </span>
                      </div>
                    </motion.button>
                  );
                })}
              </div>

              {/* Compact dynamic hint line below signs */}
              <div className="relative z-10 min-h-[20px] px-6 text-center">
                <p className="text-xs sm:text-sm text-muted-foreground transition-opacity duration-200 max-w-md mx-auto">
                  {hoveredMode === "playroom"
                    ? strings.createPlayroomDesc
                    : hoveredMode === "friends"
                    ? strings.playWithFriendsDesc
                    : hoveredMode === "bot"
                    ? strings.playWithBotDesc
                    : uiLang === "rw"
                    ? "Hitamo uburyo bwo gukina"
                    : uiLang === "fr"
                    ? "Choisissez un mode de jeu"
                    : "Pick a mode to play"}
                </p>
              </div>

              {/* Always-visible Join Room by Code Bar + Invited/Active quick chips */}
              <motion.div
                initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 360, damping: 26, delay: 0.14 }}
                className="relative z-10 w-full max-w-lg px-4 space-y-2.5"
              >
                <div className="flex items-center gap-2 rounded-full border border-border/80 bg-background/95 dark:bg-zinc-900/90 p-1.5 pl-4 shadow-sm">
                  <KeyRound className="w-4 h-4 text-primary shrink-0" />
                  <Input
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleJoinRoom();
                    }}
                    placeholder={strings.joinPlayroomHint}
                    className="h-9 border-0 bg-transparent px-1 font-mono tracking-wider text-xs sm:text-sm shadow-none focus-visible:ring-0 flex-1"
                  />
                  <Button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleJoinRoom()}
                    className="h-9 px-5 rounded-full font-semibold shrink-0 cursor-pointer"
                  >
                    {submitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      strings.joinBtn
                    )}
                  </Button>
                </div>

                {openRooms.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {openRooms.slice(0, 4).map((r) => (
                      <button
                        key={r.code}
                        type="button"
                        onClick={() => void handleJoinRoom(r.code)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/90 hover:border-primary/60 hover:bg-muted/70 px-2.5 py-1 text-[11px] font-medium text-foreground cursor-pointer transition-colors"
                      >
                        <span className="font-mono font-bold text-primary">{r.code}</span>
                        <span className="text-muted-foreground">·</span>
                        <span className="truncate max-w-[90px]">{r.hostName}</span>
                        <span className="text-muted-foreground tabular-nums">
                          {r.playerCount}/{r.maxPlayers}
                        </span>
                        {r.isInvited && (
                          <span className="text-amber-500 font-semibold">
                            · {strings.invitedStatus}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </motion.div>
            </div>
          ) : (
            <motion.div
              initial={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ type: "spring", stiffness: 380, damping: 26 }}
              className="rounded-2xl border border-border bg-card p-6 space-y-5"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
                <div className="flex items-center gap-2.5">
                  {hubMode === "playroom" ? (
                    <KeyRound className="w-5 h-5 text-primary" />
                  ) : hubMode === "bot" ? (
                    <Bot className="w-5 h-5 text-emerald-500" />
                  ) : (
                    <Users className="w-5 h-5 text-primary" />
                  )}
                  <h2 className="text-lg font-bold text-foreground">
                    {hubMode === "playroom"
                      ? strings.createPlayroom
                      : hubMode === "bot"
                      ? strings.playWithBot
                      : strings.playWithFriends}
                  </h2>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setHubMode("choose")}
                  className="whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5 mr-1" />
                  {strings.backToHub}
                </Button>
              </div>

              {/* 2-tab Code Room Console: Enter Code (default, no config) vs Create New Code */}
              {hubMode === "playroom" && (
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-muted max-w-md">
                  <button
                    type="button"
                    onClick={() => setCodeRoomTab("enter")}
                    className={`min-h-[40px] rounded-lg px-3 text-xs font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                      codeRoomTab === "enter"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {strings.tabEnterCodeRoom}
                      {openRooms.length > 0 ? ` (${openRooms.length})` : ""}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodeRoomTab("create")}
                    className={`min-h-[40px] rounded-lg px-3 text-xs font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                      codeRoomTab === "create"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{strings.tabCreateCodeRoom}</span>
                  </button>
                </div>
              )}

              {hubMode === "playroom" && codeRoomTab === "enter" ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-border bg-background p-4 space-y-2.5">
                    <label className="text-xs font-semibold text-foreground block">
                      {strings.joinPlayroom}
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <Input
                        value={joinCodeInput}
                        onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleJoinRoom();
                        }}
                        placeholder={strings.joinPlayroomHint}
                        autoFocus
                        className="min-h-[46px] font-mono tracking-wider text-sm bg-card flex-1"
                      />
                      <Button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleJoinRoom()}
                        className="min-h-[46px] px-7 font-semibold cursor-pointer whitespace-nowrap"
                      >
                        {submitting ? (
                          <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                        ) : (
                          <KeyRound className="w-4 h-4 mr-1.5" />
                        )}
                        {strings.joinBtn}
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {strings.enterCodeOnlyHint}
                    </p>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-border">
                    <p className="text-xs font-semibold text-foreground">
                      {strings.openRoomsTitle}
                    </p>
                    {openRooms.length === 0 ? (
                      <p className="text-xs text-muted-foreground rounded-xl border border-dashed border-border p-4 text-center">
                        {strings.noOpenRooms}
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {openRooms.map((r) => {
                          const isPrivate =
                            r.visibility === "private" ||
                            (r.visibility !== "public" && r.entryMode === "friends");
                          return (
                            <div
                              key={r.code}
                              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background p-3"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-sm font-bold text-primary">
                                    {r.code}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                      isPrivate
                                        ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                        : "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                    }`}
                                  >
                                    {isPrivate ? (
                                      <Lock className="w-2.5 h-2.5" />
                                    ) : (
                                      <Globe className="w-2.5 h-2.5" />
                                    )}
                                    <span>
                                      {isPrivate ? strings.privateBadge : strings.publicBadge}
                                    </span>
                                  </span>
                                  {r.isInvited && (
                                    <span className="text-[11px] font-semibold text-amber-500">
                                      · {strings.invitedStatus}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-muted-foreground truncate mt-0.5 tabular-nums">
                                  {r.hostName} · {r.playerCount}/{r.maxPlayers} · {r.language.toUpperCase()}
                                </p>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                disabled={submitting}
                                onClick={() => void handleJoinRoom(r.code)}
                                className="h-9 px-4 font-semibold shrink-0 cursor-pointer"
                              >
                                {strings.joinBtn}
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {hubMode === "playroom" && (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-border bg-background p-4 space-y-2">
                        <label className="text-xs font-semibold text-foreground block">
                          {strings.customCodeLabel}
                        </label>
                        <Input
                          value={draftCustomCode}
                          onChange={(e) => setDraftCustomCode(e.target.value.toUpperCase())}
                          placeholder={strings.customCodePlaceholder}
                          maxLength={16}
                          className="h-11 w-full sm:max-w-md font-mono tracking-wider text-sm bg-card"
                        />
                        <p className="text-[11px] text-muted-foreground">
                          {strings.customCodeHint}
                        </p>
                      </div>

                      <div className="rounded-xl border border-border bg-background p-4 space-y-2.5">
                        <p className="text-xs font-semibold text-foreground">
                          {strings.visibilityLabel}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => setDraftVisibility("public")}
                            className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                              draftVisibility === "public"
                                ? "border-emerald-500 bg-emerald-500/10"
                                : "border-border bg-card hover:bg-muted/60"
                            }`}
                          >
                            <div
                              className={`mt-0.5 w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                draftVisibility === "public"
                                  ? "bg-emerald-500 text-white"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              <Globe className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-foreground">
                                {strings.visibilityPublic}
                              </p>
                              <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                                {strings.visibilityPublicHint}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDraftVisibility("private")}
                            className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                              draftVisibility === "private"
                                ? "border-amber-500 bg-amber-500/10"
                                : "border-border bg-card hover:bg-muted/60"
                            }`}
                          >
                            <div
                              className={`mt-0.5 w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                draftVisibility === "private"
                                  ? "bg-amber-500 text-white"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              <Lock className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-foreground">
                                {strings.visibilityPrivate}
                              </p>
                              <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                                {strings.visibilityPrivateHint}
                              </p>
                            </div>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    {strings.language}
                  </label>
                  <select
                    value={draftLang}
                    onChange={(e) => {
                      const l = e.target.value as RotaLanguage;
                      setDraftLang(l);
                      setUiLang(l);
                    }}
                    className="w-full min-h-[42px] rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                  >
                    <option value="rw">Kinyarwanda</option>
                    <option value="en">English</option>
                    <option value="fr">Français</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    {strings.category}
                  </label>
                  <select
                    value={draftCategory}
                    onChange={(e) => setDraftCategory(e.target.value as RotaCategory)}
                    className="w-full min-h-[42px] rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                  >
                    <option value="all">{strings.catAll}</option>
                    {(categories.length > 0
                      ? categories.map((c) => c.slug)
                      : ["road_signs", "right_of_way", "speed_limits", "intersections"]
                    ).map((slug) => (
                      <option key={slug} value={slug}>
                        {getRotaCategoryLabel(slug, uiLang, categories)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    {strings.rounds}
                  </label>
                  <Input
                    type={draftUnlimitedRounds ? "text" : "number"}
                    min={1}
                    max={100}
                    disabled={draftUnlimitedRounds}
                    value={draftUnlimitedRounds ? `∞ · ${strings.unlimitedLabel}` : draftRoundsInput}
                    onChange={(e) => setDraftRoundsInput(e.target.value)}
                    onBlur={() => setDraftRoundsInput(String(parsedDraftRounds))}
                    placeholder={strings.roundsAnyHint}
                    className="w-full min-h-[42px] bg-background text-sm tabular-nums"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground flex items-center justify-between gap-2">
                    <span>{strings.timer}</span>
                    <span className="text-[10px] font-mono tabular-nums text-muted-foreground/80">
                      {strings.timerAnyHint}
                    </span>
                  </label>
                  <div className="relative">
                    <Input
                      type="number"
                      min={5}
                      max={300}
                      value={draftTimerInput}
                      onChange={(e) => setDraftTimerInput(e.target.value)}
                      onBlur={() => setDraftTimerInput(String(parsedDraftTimer))}
                      placeholder="30"
                      className="w-full min-h-[42px] bg-background text-sm pr-8 tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                      s
                    </span>
                  </div>
                  <div className="flex items-center gap-1 pt-0.5">
                    {TIMER_PRESETS.map((tSec) => {
                      const active = Number(draftTimerInput) === tSec;
                      return (
                        <button
                          key={tSec}
                          type="button"
                          onClick={() => setDraftTimerInput(String(tSec))}
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold tabular-nums cursor-pointer transition-colors ${
                            active
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border bg-background text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {tSec}s
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Set / Remove Difficulty Options */}
              <div className="rounded-xl border border-border bg-background p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
                    <Checkbox
                      checked={draftUseDifficulty}
                      onCheckedChange={(v) => {
                        const next = Boolean(v);
                        setDraftUseDifficulty(next);
                        if (next && draftEnabledDiffs.length === 0) {
                          setDraftEnabledDiffs([...ALL_DIFF_LEVELS]);
                        }
                      }}
                    />
                    <span>{strings.useDifficulty}</span>
                  </label>
                  {draftUseDifficulty && draftEnabledDiffs.length < 3 && (
                    <button
                      type="button"
                      onClick={() => setDraftEnabledDiffs([...ALL_DIFF_LEVELS])}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {strings.restoreDifficulty}
                    </button>
                  )}
                </div>

                {draftUseDifficulty ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={draftDifficulty}
                      onChange={(e) => setDraftDifficulty(e.target.value as RotaDifficulty)}
                      className="min-h-[36px] rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground"
                    >
                      {(["all", ...draftEnabledDiffs] as RotaDifficulty[]).map((d) => (
                        <option key={d} value={d}>
                          {getRotaDifficultyLabel(d, uiLang)}
                        </option>
                      ))}
                    </select>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ALL_DIFF_LEVELS.map((lvl) => {
                        const active = draftEnabledDiffs.includes(lvl);
                        return (
                          <motion.button
                            key={lvl}
                            type="button"
                            whileTap={prefersReduced ? undefined : { scale: 0.94 }}
                            onClick={() => {
                              setDraftEnabledDiffs((prev) => {
                                const next = active
                                  ? prev.filter((x) => x !== lvl)
                                  : [...prev, lvl];
                                if (next.length === 0) setDraftUseDifficulty(false);
                                if (draftDifficulty === lvl && active) setDraftDifficulty("all");
                                return next;
                              });
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                              active
                                ? "border-border bg-card text-foreground hover:border-rose-500/50"
                                : "border-dashed border-border bg-muted/40 text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            <span>{getRotaDifficultyLabel(lvl, uiLang)}</span>
                            {active ? (
                              <X className="w-3 h-3 text-muted-foreground" />
                            ) : (
                              <Plus className="w-3 h-3 text-primary" />
                            )}
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">{strings.difficultyRemoved}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-foreground">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={draftUnlimitedRounds}
                    onCheckedChange={(v) => setDraftUnlimitedRounds(Boolean(v))}
                  />
                  <span>{strings.noRoundsLimit}</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={draftStreakBonus}
                    onCheckedChange={(v) => setDraftStreakBonus(Boolean(v))}
                  />
                  <span>{strings.streakBonus}</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={draftAutoPick}
                    onCheckedChange={(v) => setDraftAutoPick(Boolean(v))}
                  />
                  <span>{strings.autoPickQuestions}</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={draftJudgeMode === "ai"}
                    onCheckedChange={(v) => setDraftJudgeMode(v ? "ai" : "manual")}
                  />
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                  <span>{strings.aiAutoJudge}</span>
                </label>
                {hubMode !== "bot" && (
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <Checkbox
                      checked={draftAddBot}
                      onCheckedChange={(v) => setDraftAddBot(Boolean(v))}
                    />
                    <span>{strings.addBot}</span>
                  </label>
                )}
              </div>

              {(hubMode === "friends" || (hubMode === "playroom" && draftVisibility === "private")) && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <p className="text-xs font-semibold text-foreground">
                    {hubMode === "friends" ? strings.inviteFriends : strings.inviteFriendsOptional}
                  </p>
                  {friends.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-background px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0">
                          <Users className="w-4 h-4 text-muted-foreground" />
                        </div>
                        <p className="text-xs sm:text-sm font-medium text-muted-foreground">
                          {strings.noFriendsYet}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => navigate("classmates", { tab: "classmates" })}
                        className="rounded-xl h-9 px-4 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Users className="w-3.5 h-3.5 mr-1.5" />
                        {strings.findFriendsAgora}
                      </Button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
                      {friends.map((f) => {
                        const checked = selectedFriends.has(f.id);
                        return (
                          <label
                            key={f.id}
                            className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer text-xs ${
                              checked
                                ? "border-primary bg-primary/10"
                                : "border-border bg-background hover:bg-muted/60"
                            }`}
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(val) => {
                                setSelectedFriends((prev) => {
                                  const next = new Set(prev);
                                  if (val) next.add(f.id);
                                  else next.delete(f.id);
                                  return next;
                                });
                              }}
                            />
                            <RotaAvatar
                              name={f.full_name || f.username || "Driver"}
                              avatarUrl={f.avatar_url}
                              size="sm"
                            />
                            <span className="truncate font-medium text-foreground">
                              {f.full_name || f.username}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end pt-2">
                <Button
                  type="button"
                  size="lg"
                  disabled={submitting}
                  onClick={() =>
                    void handleCreateRoom(
                      hubMode === "friends" ? "friends" : "playroom",
                      hubMode === "bot"
                    )
                  }
                  className="min-h-[44px] px-7 font-semibold whitespace-nowrap"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : (
                    <Play className="w-4 h-4 mr-2" />
                  )}
                  {submitting ? strings.creating : strings.createRoomBtn}
                </Button>
              </div>
                </>
              )}
            </motion.div>
          )}
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // Active Room (Lobby + Game + Podium)
  // --------------------------------------------------------------------------
  return (
    <div className="min-h-full w-full bg-background text-foreground p-3 sm:p-5">
      <div className="max-w-7xl mx-auto space-y-4">
        {/* Compact Room Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border-2 border-b-[4px] border-border bg-card px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <RotaAppIcon className="w-10 h-10 rounded-xl shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm sm:text-base font-bold tracking-tight text-foreground">
                <span>{strings.appTitle}</span>
                <span className="text-muted-foreground font-normal" aria-hidden="true">·</span>
                <span className="font-mono text-xs sm:text-sm tracking-wider tabular-nums text-primary">
                  {room.code}
                </span>
              </div>
              <p className="text-[11px] font-medium text-muted-foreground tabular-nums truncate">
                {getRotaCategoryLabel(room.settings.category, uiLang, categories)}
                {room.settings.useDifficulty
                  ? ` · ${getRotaDifficultyLabel(room.settings.difficulty, uiLang)}`
                  : ""}
                {" · "}
                <span className="font-semibold text-foreground/85">
                  {room.settings.unlimitedRounds
                    ? room.phase === "lobby"
                      ? strings.unlimitedLabel
                      : `${strings.roundOf} ${room.roundIndex}`
                    : room.phase === "lobby"
                    ? `${room.totalRounds} ${strings.rounds.toLowerCase()}`
                    : `${strings.roundOf} ${Math.min(room.roundIndex, room.totalRounds)}/${room.totalRounds}`}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground mr-1"
              title={connected ? strings.live : strings.reconnecting}
            >
              {connected ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-500" />
              )}
              <span>{connected ? strings.live : strings.reconnecting}</span>
            </span>

            {room.phase !== "lobby" && room.phase !== "summary" && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleQuitToScores()}
                className="min-h-[38px] px-3 rounded-xl border-2 border-b-[3px] border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 active:translate-y-0.5 active:border-b-[2px] text-amber-500 inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap transition-[transform,background-color]"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>{isHost ? strings.finishViewScores : strings.quitViewScores}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? strings.soundOff : strings.soundOn}
              className="min-h-[38px] px-3 rounded-xl border-2 border-b-[3px] border-border bg-background hover:bg-muted active:translate-y-0.5 active:border-b-[2px] text-foreground inline-flex items-center gap-1.5 text-xs cursor-pointer transition-[transform,background-color]"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => void handleLeaveRoom()}
              className="min-h-[38px] px-3 rounded-xl border-2 border-b-[3px] border-border bg-background hover:bg-muted active:translate-y-0.5 active:border-b-[2px] text-foreground inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap transition-[transform,background-color]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{strings.leaveRoom}</span>
            </button>
          </div>
        </div>

        {/* Driving Circuit Race Track (active gameplay rounds) */}
        {room.phase !== "lobby" && room.phase !== "summary" && (
          <div className="rounded-2xl border border-border bg-card px-4 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-foreground">
                <CheckeredFlagIcon className="w-4 h-4 text-primary" />
                <span>{strings.circuitLap}</span>
              </div>
              <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                {strings.polePosition}: {rankedPlayers[0]?.name || "—"} · {rankedPlayers[0]?.score ?? 0} pts
              </span>
            </div>
            <div className="relative space-y-2">
              {rankedPlayers.map((p) => {
                const topScore = Math.max(300, rankedPlayers[0]?.score || 0);
                const progressPct =
                  p.score > 0
                    ? Math.min(88, Math.max(8, Math.round((p.score / topScore) * 82) + 6))
                    : 6;
                const isTurn = room.activePlayerId === p.id;
                return (
                  <div key={p.id} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span
                        className={`font-semibold truncate ${
                          isTurn ? "text-primary" : "text-foreground"
                        }`}
                      >
                        {p.name}
                      </span>
                      <span className="font-mono tabular-nums text-muted-foreground">
                        {p.score} pts
                      </span>
                    </div>
                    <div className="relative h-6 rounded-full bg-zinc-900/90 dark:bg-zinc-950 border border-border/70 overflow-hidden flex items-center px-2">
                      <div
                        aria-hidden="true"
                        className="w-full border-t border-dashed border-amber-400/35"
                      />
                      <div
                        className="absolute right-2 top-1/2 -translate-y-1/2 opacity-75"
                        aria-hidden="true"
                      >
                        <CheckeredFlagIcon className="w-3.5 h-3.5 text-zinc-200" />
                      </div>
                      <motion.div
                        animate={{ left: `${progressPct}%` }}
                        transition={{ type: "spring", stiffness: 220, damping: 24 }}
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex items-center"
                      >
                        <RotaCarBadge
                          color={p.color}
                          className={`w-8 h-4 ${
                            isTurn ? "drop-shadow-[0_0_6px_rgba(34,197,94,0.65)]" : ""
                          }`}
                        />
                      </motion.div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Main Game Arena Grid: ~68% Stage / ~32% Standings */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Primary Game Arena Stage */}
          <div className="relative overflow-hidden lg:col-span-8 rounded-3xl border-2 border-b-[4px] border-border bg-card p-4 sm:p-7 min-h-[460px] flex flex-col justify-center">
            {/* Subtle concentric game-arena spotlight rings */}
            <svg
              viewBox="0 0 600 420"
              aria-hidden="true"
              preserveAspectRatio="xMidYMid slice"
              className="pointer-events-none absolute inset-0 w-full h-full opacity-40 dark:opacity-25"
            >
              <circle cx="300" cy="210" r="190" fill="none" stroke="currentColor" className="text-border" strokeWidth="1" strokeDasharray="8 12" />
              <circle cx="300" cy="210" r="260" fill="none" stroke="currentColor" className="text-border" strokeWidth="1" />
            </svg>
            <div className="relative z-10 w-full">
            {room.phase === "lobby" && (
              <div className="space-y-5 w-full">
                {/* Shareable NAVO code bar */}
                <RoomCodeShare
                  compact
                  shareMode="rota"
                  roomCode={room.code}
                  shareUrl={`${getPublicShareOrigin()}/dashboard#rota?code=${encodeURIComponent(room.code)}`}
                  categoryName={getRotaCategoryLabel(room.settings.category, uiLang, categories)}
                />

                {/* Room Visibility Badge (read-only for invited players, toggleable by host) */}
                {(() => {
                  const roomIsPrivate =
                    room.visibility === "private" ||
                    (room.visibility !== "public" && room.entryMode === "friends");
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {roomIsPrivate ? (
                          <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        ) : (
                          <Globe className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-foreground">
                          {roomIsPrivate ? strings.visibilityPrivate : strings.visibilityPublic}
                        </span>
                        {!isHost && (
                          <span className="text-[11px] text-muted-foreground truncate">
                            · {strings.invitedNoConfigNote}
                          </span>
                        )}
                      </div>
                      {isHost && (
                        <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-muted">
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => {
                              if (roomIsPrivate) {
                                void dispatchAction(room.code, {
                                  action: "settings",
                                  visibility: "public",
                                });
                              }
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                              !roomIsPrivate
                                ? "bg-card text-emerald-600 dark:text-emerald-400 shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            <Globe className="w-3 h-3" />
                            {strings.publicBadge}
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => {
                              if (!roomIsPrivate) {
                                void dispatchAction(room.code, {
                                  action: "settings",
                                  visibility: "private",
                                });
                              }
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                              roomIsPrivate
                                ? "bg-card text-amber-600 dark:text-amber-400 shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            <Lock className="w-3 h-3" />
                            {strings.privateBadge}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Lobby Players Grid (2–8) */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground tabular-nums">
                      {strings.players} · {room.players.length}/{ROTA_MAX_PLAYERS}
                    </p>
                    <div className="flex items-center gap-2">
                      {(isHost ||
                        (room.visibility !== "private" &&
                          (room.visibility === "public" || room.entryMode !== "friends"))) &&
                        (friends.length > 0 ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setInviteOpen((v) => !v)}
                            className="min-h-[36px] text-xs whitespace-nowrap"
                          >
                            <Users className="w-3.5 h-3.5 mr-1" />
                            {strings.inviteFriends}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => navigate("classmates", { tab: "classmates" })}
                            className="min-h-[36px] text-xs whitespace-nowrap"
                          >
                            <Users className="w-3.5 h-3.5 mr-1" />
                            {strings.findFriendsAgora}
                          </Button>
                        ))}
                      {isHost && room.players.length < ROTA_MAX_PLAYERS && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={submitting}
                          onClick={() => void dispatchAction(room.code, { action: "add_bot" })}
                          className="min-h-[36px] text-xs whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5 mr-1" />
                          {strings.addBot}
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {room.players.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <RotaAvatar
                            name={p.name}
                            avatarUrl={p.avatarUrl}
                            color={p.color}
                            isBot={p.isBot}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-foreground truncate">
                              {p.name}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {p.isHost
                                ? strings.host
                                : p.isBot
                                ? strings.bot
                                : p.id === userId
                                ? strings.you
                                : "Player"}
                            </p>
                          </div>
                        </div>
                        {isHost && p.isBot && (
                          <button
                            type="button"
                            onClick={() =>
                              void dispatchAction(room.code, {
                                action: "remove_bot",
                                botId: p.id,
                              })
                            }
                            aria-label={strings.removeBot}
                            className="p-1.5 rounded-md text-muted-foreground hover:text-rose-500 hover:bg-muted cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Pending invited friends waiting to accept */}
                  {Array.isArray(room.invitedUserIds) &&
                    room.invitedUserIds.some(
                      (invId) => !room.players.some((p) => p.id === invId)
                    ) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
                        <span className="font-semibold text-foreground">
                          {strings.invitedStatus}:
                        </span>
                        {room.invitedUserIds
                          .filter((invId) => !room.players.some((p) => p.id === invId))
                          .map((invId) => {
                            const saved = room.invitedPlayers?.find((p) => p.id === invId);
                            const f = friends.find((fr) => fr.id === invId);
                            const label = saved?.name || f?.full_name || f?.username || "Driver";
                            return (
                              <span
                                key={invId}
                                className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-border bg-background px-2 py-0.5 text-[11px]"
                              >
                                <span>{label}</span>
                              </span>
                            );
                          })}
                      </div>
                    )}
                </div>

                {/* Quick invite friends panel inside lobby */}
                {inviteOpen &&
                  friends.length > 0 &&
                  (isHost ||
                    (room.visibility !== "private" &&
                      (room.visibility === "public" || room.entryMode !== "friends"))) &&
                  (() => {
                  const invitableFriends = friends.filter(
                    (f) => !room.players.some((p) => p.id === f.id)
                  );
                  return (
                    <div className="space-y-2 pt-2 border-t border-border">
                      {invitableFriends.length === 0 ? (
                        <p className="text-xs text-muted-foreground py-2">
                          {strings.allFriendsInRoom}
                        </p>
                      ) : (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                            {invitableFriends.map((f) => {
                              const checked = selectedFriends.has(f.id);
                              const alreadyInvited = Boolean(room.invitedUserIds?.includes(f.id));
                              return (
                                <label
                                  key={f.id}
                                  className={`flex items-center justify-between gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                                    checked
                                      ? "border-primary bg-primary/10"
                                      : "border-border bg-background hover:bg-muted/60"
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <Checkbox
                                      checked={checked}
                                      onCheckedChange={(v) => {
                                        setSelectedFriends((prev) => {
                                          const next = new Set(prev);
                                          if (v) next.add(f.id);
                                          else next.delete(f.id);
                                          return next;
                                        });
                                      }}
                                    />
                                    <RotaAvatar
                                      name={f.full_name || f.username || "Driver"}
                                      avatarUrl={f.avatar_url}
                                      size="xs"
                                    />
                                    <span className="truncate font-medium text-foreground">
                                      {f.full_name || f.username}
                                    </span>
                                  </span>
                                  {alreadyInvited && (
                                    <span className="text-[10px] font-semibold text-amber-500 shrink-0">
                                      {strings.alreadyInvited}
                                    </span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            disabled={selectedFriends.size === 0 || submitting}
                            onClick={async () => {
                              const res = await dispatchActionRaw(room.code, {
                                action: "invite",
                                inviteUserIds: Array.from(selectedFriends),
                              });
                              if (!res) return;
                              const invitedCount = Number(res.invitedCount || 0);
                              const notifiedCount = Number(res.notifiedCount ?? invitedCount);
                              const failedCount = Number(res.failedCount || 0);
                              setSelectedFriends(new Set());
                              setInviteOpen(false);
                              if (notifiedCount > 0 && failedCount === 0) {
                                toast.success(`${strings.inviteSent} ${notifiedCount}`);
                              } else if (notifiedCount > 0 && failedCount > 0) {
                                toast.warning(
                                  `${strings.inviteSent} ${notifiedCount} (${failedCount} failed)`
                                );
                              } else {
                                toast.error(strings.inviteFailed);
                              }
                            }}
                          >
                            <Send className="w-3.5 h-3.5 mr-1.5" />
                            {strings.sendInvitesBtn}
                          </Button>
                        </>
                      )}
                    </div>
                  );
                })()}

                {/* Host lobby rules: rounds, difficulty options, auto-pick, streak */}
                {isHost && (
                  <div className="space-y-3 pt-3 border-t border-border text-xs text-foreground">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">
                          {strings.rounds}
                        </label>
                        <Input
                          type={room.settings.unlimitedRounds ? "text" : "number"}
                          min={1}
                          max={100}
                          disabled={Boolean(room.settings.unlimitedRounds)}
                          value={
                            room.settings.unlimitedRounds
                              ? `∞ · ${strings.unlimitedLabel}`
                              : lobbyRoundsInput
                          }
                          onChange={(e) => setLobbyRoundsInput(e.target.value)}
                          onBlur={() => {
                            if (room.settings.unlimitedRounds) return;
                            const val = Math.max(
                              1,
                              Math.min(100, Math.round(Number(lobbyRoundsInput) || room.settings.rounds))
                            );
                            setLobbyRoundsInput(String(val));
                            if (val !== room.settings.rounds) {
                              void dispatchAction(room.code, {
                                action: "settings",
                                rounds: val,
                              });
                            }
                          }}
                          className="h-9 text-xs bg-background tabular-nums"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">
                          {strings.timer} ({strings.timerAnyHint})
                        </label>
                        <div className="relative">
                          <Input
                            type="number"
                            min={5}
                            max={300}
                            value={lobbyTimerInput}
                            onChange={(e) => setLobbyTimerInput(e.target.value)}
                            onBlur={() => {
                              const val = Math.max(
                                5,
                                Math.min(300, Math.round(Number(lobbyTimerInput) || room.settings.timerSeconds))
                              );
                              setLobbyTimerInput(String(val));
                              if (val !== room.settings.timerSeconds) {
                                void dispatchAction(room.code, {
                                  action: "settings",
                                  timerSeconds: val,
                                });
                              }
                            }}
                            className="h-9 text-xs bg-background pr-7 tabular-nums"
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-muted-foreground">
                            s
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] text-muted-foreground">
                          {strings.category}
                        </label>
                        <select
                          value={room.settings.category}
                          onChange={(e) =>
                            void dispatchAction(room.code, {
                              action: "settings",
                              category: e.target.value,
                            })
                          }
                          className="w-full h-9 rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
                        >
                          <option value="all">{strings.catAll}</option>
                          {(categories.length > 0
                            ? categories.map((c) => c.slug)
                            : ["road_signs", "right_of_way", "speed_limits", "intersections"]
                          ).map((slug) => (
                            <option key={slug} value={slug}>
                              {getRotaCategoryLabel(slug, uiLang, categories)}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1 flex flex-col justify-end">
                        <label className="inline-flex items-center gap-2 cursor-pointer h-9">
                          <Checkbox
                            checked={room.settings.useDifficulty}
                            onCheckedChange={(v) =>
                              void dispatchAction(room.code, {
                                action: "settings",
                                useDifficulty: Boolean(v),
                              })
                            }
                          />
                          <span>{strings.useDifficulty}</span>
                        </label>
                      </div>
                    </div>

                    {room.settings.useDifficulty && (
                      <div className="flex flex-wrap items-center gap-2">
                        {ALL_DIFF_LEVELS.map((lvl) => {
                          const enabledList =
                            room.settings.enabledDifficulties || ALL_DIFF_LEVELS;
                          const active = enabledList.includes(lvl);
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => {
                                const next = active
                                  ? enabledList.filter((x) => x !== lvl)
                                  : [...enabledList, lvl];
                                void dispatchAction(room.code, {
                                  action: "settings",
                                  enabledDifficulties: next,
                                  useDifficulty: next.length > 0,
                                });
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer ${
                                active
                                  ? "border-border bg-background text-foreground hover:border-rose-500/50"
                                  : "border-dashed border-border bg-muted/40 text-muted-foreground"
                              }`}
                            >
                              <span>{getRotaDifficultyLabel(lvl, uiLang)}</span>
                              {active ? (
                                <X className="w-3 h-3 text-muted-foreground" />
                              ) : (
                                <Plus className="w-3 h-3 text-primary" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={Boolean(room.settings.unlimitedRounds)}
                          onCheckedChange={(v) =>
                            void dispatchAction(room.code, {
                              action: "settings",
                              unlimitedRounds: Boolean(v),
                            })
                          }
                        />
                        <span>{strings.noRoundsLimit}</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={room.settings.autoPickQuestions}
                          onCheckedChange={(v) =>
                            void dispatchAction(room.code, {
                              action: "settings",
                              autoPickQuestions: Boolean(v),
                            })
                          }
                        />
                        <span>{strings.autoPickQuestions}</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={room.settings.streakBonus}
                          onCheckedChange={(v) =>
                            void dispatchAction(room.code, {
                              action: "settings",
                              streakBonus: Boolean(v),
                            })
                          }
                        />
                        <span>{strings.streakBonus}</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={room.settings.judgeMode !== "manual"}
                          onCheckedChange={(v) =>
                            void dispatchAction(room.code, {
                              action: "settings",
                              judgeMode: v ? "ai" : "manual",
                            })
                          }
                        />
                        <Sparkles className="w-3.5 h-3.5 text-primary" />
                        <span>{strings.aiAutoJudge}</span>
                      </label>
                    </div>
                  </div>
                )}

                {/* Start Game */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  {room.players.length < ROTA_MIN_PLAYERS ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs text-amber-500">{strings.needTwoPlayers}</p>
                      {isHost && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={submitting}
                          onClick={() => void dispatchAction(room.code, { action: "add_bot" })}
                          className="h-8 text-xs whitespace-nowrap"
                        >
                          <Bot className="w-3.5 h-3.5 mr-1.5 text-emerald-500" />
                          {strings.addBotPractice}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {room.settings.timerSeconds}s ·{" "}
                      {room.settings.unlimitedRounds
                        ? strings.unlimitedLabel
                        : `${room.totalRounds} ${strings.rounds.toLowerCase()}`}
                    </span>
                  )}

                  {isHost && (
                    <Button
                      type="button"
                      size="lg"
                      disabled={submitting || room.players.length < ROTA_MIN_PLAYERS}
                      onClick={() => void dispatchAction(room.code, { action: "start" })}
                      className="min-h-[44px] px-7 font-semibold whitespace-nowrap"
                    >
                      <Play className="w-4 h-4 mr-2" />
                      {strings.startGame}
                    </Button>
                  )}
                </div>
              </div>
            )}

            {room.phase === "spinning" && (
              <RotaWheel
                players={room.players}
                spin={room.currentSpin}
                activePlayerId={room.activePlayerId}
                isSpinningPhase={true}
                canSpin={isHost}
                spinLabel={strings.spinWheel}
                spinningLabel={strings.spinning}
                waitingLabel={strings.waitingForHostSpin}
                onSpin={() => void dispatchAction(room.code, { action: "spin" })}
                onSpinComplete={() => {
                  if (isHost) {
                    void dispatchAction(room.code, { action: "finish_spin" }, { silent: true });
                  }
                }}
              />
            )}

            {room.phase === "asking" &&
              (canAskQuestion ? (
                <RotaQuestionComposer
                  language={uiLang}
                  strings={strings}
                  targetPlayerName={activePlayer?.name || "Player"}
                  initialCategory={room.settings.category}
                  initialDifficulty={room.settings.difficulty}
                  useDifficulty={room.settings.useDifficulty}
                  enabledDifficulties={room.settings.enabledDifficulties || ALL_DIFF_LEVELS}
                  categories={categories}
                  askDeadlineAt={room.askDeadlineAt}
                  submitting={submitting}
                  onSubmitQuestion={async (payload) => {
                    await dispatchAction(room.code, { action: "ask", ...payload });
                  }}
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-primary" />
                  <p className="text-base font-semibold text-foreground">
                    {questionerPlayer?.name || "Host"} {strings.waitingForQuestion}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {strings.answeringNow}: {activePlayer?.name}
                  </p>
                </div>
              ))}

            {(room.phase === "question" ||
              room.phase === "judging" ||
              room.phase === "reveal") && (
              <RotaQuestionStage
                phase={room.phase}
                language={uiLang}
                strings={strings}
                categories={categories}
                useDifficulty={room.settings.useDifficulty}
                unlimitedRounds={Boolean(room.settings.unlimitedRounds)}
                question={room.currentQuestion}
                pendingReply={room.pendingReply}
                referenceForJudge={room.referenceForJudge}
                reveal={room.lastReveal}
                activePlayerName={activePlayer?.name || "Player"}
                isMyTurnToAnswer={isMyTurnToAnswer}
                canJudge={canJudge}
                isHost={isHost}
                isLastRound={
                  !room.settings.unlimitedRounds && room.roundIndex >= room.totalRounds
                }
                submitting={submitting}
                botStepLoading={botStepLoading}
                botStepError={botStepError}
                onRetryBotStep={() => void runBotStep(room.code)}
                onAnswerMcq={async (letter: RotaOptionLetter) => {
                  await dispatchAction(room.code, {
                    action: "answer",
                    selectedOption: letter,
                  });
                }}
                onAnswerText={async (text: string) => {
                  await dispatchAction(room.code, {
                    action: "answer",
                    text,
                  });
                }}
                onSkip={async () => {
                  await dispatchAction(room.code, {
                    action: "answer",
                    skipped: true,
                  });
                }}
                onJudge={async (isCorrect: boolean, note?: string) => {
                  await dispatchAction(room.code, {
                    action: "judge",
                    isCorrect,
                    note,
                  });
                }}
                onAiJudge={async () => {
                  await dispatchAction(room.code, {
                    action: "judge",
                    useAi: true,
                  });
                }}
                onTimeout={() => {
                  if (isHost || isMyTurnToAnswer) {
                    void dispatchAction(room.code, { action: "timeout" }, { silent: true });
                  }
                }}
                onNext={async () => {
                  await dispatchAction(room.code, { action: "next" });
                }}
                onFinishGame={
                  isHost
                    ? async () => {
                        await dispatchAction(room.code, { action: "finish_game" });
                      }
                    : undefined
                }
              />
            )}

            {room.phase === "summary" && (
              <RotaPodium
                players={room.players}
                history={room.history}
                strings={strings}
                isHost={isHost}
                onPlayAgain={async () => {
                  await dispatchAction(room.code, { action: "rematch" });
                }}
                onBackToHub={() => void handleLeaveRoom()}
              />
            )}
            </div>
          </div>

          {/* Game Standings Rail */}
          <div className="lg:col-span-4 rounded-3xl border-2 border-b-[4px] border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between pb-2.5 border-b border-border">
              <h2 className="text-sm font-bold tracking-tight text-foreground">
                {strings.players}
              </h2>
              <span className="px-2 py-0.5 rounded-md bg-muted font-mono text-xs font-semibold tabular-nums text-muted-foreground">
                {room.players.length}/{ROTA_MAX_PLAYERS}
              </span>
            </div>

            <div className="space-y-2.5">
              {rankedPlayers.map((p, idx) => {
                const isActive =
                  room.phase !== "lobby" &&
                  room.phase !== "summary" &&
                  room.activePlayerId === p.id;
                const isAsking =
                  room.phase === "asking" && room.questionerPlayerId === p.id;
                const rankBadgeClass =
                  idx === 0
                    ? "bg-foreground text-background"
                    : "bg-muted text-muted-foreground";

                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-2.5 rounded-2xl border-2 border-b-[3px] px-3 py-2.5 transition-all ${
                      isActive
                        ? "border-primary bg-primary/10 -translate-y-0.5"
                        : isAsking
                        ? "border-amber-500/40 bg-amber-500/5"
                        : "border-border bg-background"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`w-6 h-6 rounded-lg text-[11px] font-bold tabular-nums flex items-center justify-center shrink-0 ${rankBadgeClass}`}
                      >
                        {idx + 1}
                      </span>
                      <RotaAvatar
                        name={p.name}
                        avatarUrl={p.avatarUrl}
                        color={p.color}
                        isBot={p.isBot}
                        size="md"
                      />
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-foreground truncate">
                          {p.name}
                        </p>
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
                          {isActive ? (
                            <span className="text-primary font-semibold">
                              {strings.answeringNow}
                            </span>
                          ) : isAsking ? (
                            <span className="text-amber-500 font-semibold">
                              {strings.askingNow}
                            </span>
                          ) : p.isBot ? (
                            <span>{strings.bot}</span>
                          ) : p.isHost ? (
                            <span>{strings.host}</span>
                          ) : null}

                          {p.streak >= 2 && (
                            <span className="inline-flex items-center gap-0.5 text-amber-500 tabular-nums">
                              <Flame className="w-3 h-3" />
                              {p.streak}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-base font-mono font-bold tabular-nums text-foreground">
                        {p.score}
                      </p>
                      {p.lastDelta !== null && (
                        <p
                          className={`text-[10px] font-mono tabular-nums inline-flex items-center gap-0.5 ${
                            p.lastOutcome === "correct"
                              ? "text-emerald-500"
                              : "text-rose-500"
                          }`}
                        >
                          {p.lastOutcome === "correct" ? (
                            <CheckCircle2 className="w-2.5 h-2.5" />
                          ) : p.lastOutcome === "timeout" ? (
                            <Clock className="w-2.5 h-2.5" />
                          ) : (
                            <XCircle className="w-2.5 h-2.5" />
                          )}
                          <span>
                            {p.lastDelta > 0 ? `+${p.lastDelta}` : p.lastDelta}
                            {p.lastWasFloored ? " (0)" : ""}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
