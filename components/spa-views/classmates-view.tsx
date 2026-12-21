"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Search, Send, Loader2, Users, UserPlus, MessageCircle, Trophy, X, Check, CheckCheck, ArrowLeft, ChevronRight, Eye, EyeOff, Bell, Clock, Play, Smile, Heart, Sparkles, CheckCircle2, Globe, ShieldCheck, KeyRound, DoorOpen, RotateCcw, Lock } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { RoomCodeShare, getPublicShareOrigin } from "@/components/room-code-share";
import { PublicRoomsList, type PublicRoomSummary } from "@/components/public-rooms-list";

const REACTION_EMOJIS = ["👍", "❤️", "😂", "🔥", "😮", "👏"] as const;
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { useLanguage } from "@/lib/language-context";
import { getExamResultLanguageName } from "@/lib/exam-settings";
import { canViewUserAvatar, getDisplayAvatarUrl } from "@/lib/avatar-helper";
import { useAuth } from "@/lib/auth-context";
import { createClient } from "@/lib/supabase/client";
import {
  isGroupExamEnabled,
  getCachedGroupExamEnabled,
} from "@/lib/feature-flags";
import {
  ChallengeCardSkeleton,
  ChatMessageBubblesSkeleton,
  ClassmatesViewSkeleton,
} from "@/components/skeletons";
import { spaCache } from "@/lib/spa-cache";
import type { ChatMessage, ExamChallenge, ExamChallengeParticipant } from "@/lib/database.types";
import { toast } from "sonner";

interface ClassmatesViewProps {
  navigate: (view: string, params?: Record<string, string>) => void;
  params?: URLSearchParams;
}

interface FriendProfile {
  id: string;
  full_name?: string;
  username?: string;
  avatar_url?: string;
  last_seen?: string;
  is_admin_friend?: boolean;
}

interface ClassmateRequestWithProfile {
  id: string;
  sender_id: string;
  receiver_id: string;
  status: string;
  created_at: string;
  other_user: FriendProfile;
  direction: "sent" | "received";
}

interface ChallengeWithParticipants extends ExamChallenge {
  participants?: (ExamChallengeParticipant & { 
    profile?: FriendProfile;
    exam_attempt?: { score?: number; percentage?: number };
  })[];
  creator_profile?: FriendProfile;
}

function MessageTicks({ msg }: { msg: ChatMessage }) {
  if (msg.is_read) {
    return <CheckCheck className="inline-block h-3 w-3 text-sky-500" />;
  } else if (msg.delivered_at) {
    return <CheckCheck className="inline-block h-3 w-3 text-muted-foreground" />;
  } else {
    return <Check className="inline-block h-3 w-3 text-muted-foreground" />;
  }
}

function ChatExamInviteBanner({
  challenge,
  currentUserId,
  selectedFriend,
  onRespond,
  navigate,
  t,
}: {
  challenge: ChallengeWithParticipants;
  currentUserId: string;
  selectedFriend: FriendProfile;
  onRespond: (challengeId: string, accept: boolean) => Promise<void>;
  navigate?: (view: string, params?: Record<string, string>) => void;
  t: (key: string) => string;
}) {
  const [acting, setActing] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(30);

  useEffect(() => {
    if (!challenge.created_at) return;
    const createdAt = new Date(challenge.created_at).getTime();
    const updateTicker = () => {
      const remaining = Math.max(0, 30 - Math.floor((Date.now() - createdAt) / 1000));
      setSecondsRemaining(remaining);
    };
    updateTicker();
    const interval = setInterval(updateTicker, 1000);
    return () => clearInterval(interval);
  }, [challenge.created_at]);

  const myParticipation = challenge.participants?.find((p) => p.user_id === currentUserId);
  const isCreator = challenge.creator_id === currentUserId;
  const isExpired = secondsRemaining <= 0;

  const inviterName =
    challenge.creator_profile?.full_name ||
    challenge.creator_profile?.username ||
    selectedFriend.full_name ||
    selectedFriend.username ||
    "Classmate";

  // If user is invited and pending
  if (myParticipation?.status === "pending" && !isCreator && challenge.status === "pending") {
    if (isExpired) {
      return null;
    }

    return (
      <div className="mb-2 rounded-2xl border-2 border-amber-500/40 bg-gradient-to-b from-amber-500/10 via-primary/5 to-card p-4 shadow-md animate-in fade-in duration-300 flex flex-col items-center text-center">
        <div className="w-full flex items-center justify-between gap-2 mb-2">
          <span className="text-[11px] font-semibold text-muted-foreground truncate">
            {inviterName}
          </span>
          <Badge variant="outline" className="text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 px-1.5 py-0.5 shrink-0 tabular-nums">
            <Clock className="h-2.5 w-2.5 mr-1 animate-spin" />
            {secondsRemaining}s
          </Badge>
        </div>

        <div className="mb-2.5 flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400/25 via-amber-500/15 to-primary/15 border-2 border-amber-500/40 text-amber-500 dark:text-amber-400 shadow-md">
          <Trophy className="h-9 w-9 sm:h-10 sm:w-10" />
        </div>

        <p className="text-xs sm:text-sm font-bold text-foreground">
          {t("groupExam") || "Group Exam"}
        </p>
        <p className="text-xs text-muted-foreground truncate max-w-full mt-0.5 font-medium">
          {getExamResultLanguageName({
            language: (challenge as any).language,
            category_name: challenge.category_name,
          })}
        </p>

        <div className="mt-3 w-full max-w-xs grid grid-cols-2 gap-2">
          <Button
            size="sm"
            disabled={acting || isExpired}
            onClick={async () => {
              setActing(true);
              try {
                await onRespond(challenge.id, true);
                const langParam = (challenge as any).language ? `&language=${encodeURIComponent((challenge as any).language)}` : "";
                window.location.hash = `#exam?challenge_id=${encodeURIComponent(challenge.id)}&category_id=${encodeURIComponent(challenge.category_id || "")}${langParam}&from=classmates`;
                window.dispatchEvent(new CustomEvent("navo-hash-route-change"));
              } finally {
                setActing(false);
              }
            }}
            className="h-9 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm cursor-pointer"
          >
            {acting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
            ) : (
              <Check className="h-3.5 w-3.5 mr-1.5" />
            )}
            {t("accept") || "Accept"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={acting}
            onClick={async () => {
              setActing(true);
              try {
                await onRespond(challenge.id, false);
              } finally {
                setActing(false);
              }
            }}
            className="h-9 text-xs font-bold rounded-xl text-destructive hover:bg-destructive/10 border-destructive/30 cursor-pointer"
          >
            <X className="h-3.5 w-3.5 mr-1.5" />
            {t("reject") || "Reject"}
          </Button>
        </div>
      </div>
    );
  }

  // If user is creator and invitation is pending
  if (isCreator && challenge.status === "pending") {
    const creatorSecondsLeft = challenge.created_at
      ? Math.max(0, 60 - Math.floor((Date.now() - new Date(challenge.created_at).getTime()) / 1000))
      : 0;
    if (creatorSecondsLeft <= 0) {
      return null;
    }

    return (
      <div className="mb-2 rounded-2xl border border-primary/30 bg-primary/5 p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-primary">
            <Trophy className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-foreground truncate">
                {t("examRequestSent") || "Group Exam Request Sent"}
              </span>
              {secondsRemaining > 0 && (
                <Badge variant="outline" className="text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 px-1.5 py-0.5">
                  <Clock className="h-2.5 w-2.5 mr-1 animate-spin" />
                  {secondsRemaining}s
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground truncate">
              {getExamResultLanguageName({
                language: (challenge as any).language,
                category_name: challenge.category_name,
              })} • {selectedFriend.full_name || selectedFriend.username}
            </p>
          </div>
        </div>
        <Button
          size="sm"
          onClick={() => {
            const langParam = (challenge as any).language ? `&language=${encodeURIComponent((challenge as any).language)}` : "";
            window.location.hash = `#exam?challenge_id=${encodeURIComponent(challenge.id)}&category_id=${encodeURIComponent(challenge.category_id || "")}${langParam}&from=classmates`;
            window.dispatchEvent(new CustomEvent("navo-hash-route-change"));
          }}
          className="h-8 px-3.5 text-xs font-bold self-end sm:self-auto shrink-0 bg-primary text-primary-foreground shadow-sm"
        >
          <Play className="h-3 w-3 mr-1" />
          {t("joinRoom") || "Join / Enter Room"} {secondsRemaining > 0 ? `(${secondsRemaining}s)` : ""}
        </Button>
      </div>
    );
  }

  // If challenge is active and joined by user (and not completed)
  const hasCompleted =
    myParticipation?.status === "completed" ||
    myParticipation?.status === "abandoned" ||
    myParticipation?.status === "rejected" ||
    Boolean(myParticipation?.exam_attempt_id);
  const isActiveValid =
    challenge.status === "active" &&
    !hasCompleted &&
    challenge.created_at &&
    Date.now() - new Date(challenge.created_at).getTime() <= 30 * 60 * 1000 &&
    (myParticipation?.status === "joined" || myParticipation?.status === "ready" || myParticipation?.status === "in_progress" || isCreator);

  if (isActiveValid) {
    return (
      <div className="mb-2 rounded-xl border border-green-500/30 bg-green-500/10 p-2.5 flex items-center justify-between gap-2 shadow-sm">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy className="h-4 w-4 text-green-600 dark:text-green-400 shrink-0" />
          <p className="text-xs font-bold truncate text-foreground">
            {t("examInProgress") || "Group Exam Active"}: {getExamResultLanguageName({
              language: (challenge as any).language,
              category_name: challenge.category_name,
            })}
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            const langParam = (challenge as any).language ? `&language=${encodeURIComponent((challenge as any).language)}` : "";
            window.location.hash = `#exam?challenge_id=${encodeURIComponent(challenge.id)}&category_id=${encodeURIComponent(challenge.category_id || "")}${langParam}&from=classmates`;
            window.dispatchEvent(new CustomEvent("navo-hash-route-change"));
          }}
          className="h-7 px-3 text-xs font-bold bg-green-600 hover:bg-green-700 text-white shrink-0"
        >
          <Play className="h-3 w-3 mr-1 fill-current" />
          {t("enterExam") || "Enter Exam"}
        </Button>
      </div>
    );
  }

  return null;
}

function ExamInvitationsContent({ 
  user, 
  supabase, 
  t, 
  navigate, 
  searchQuery = "", 
  onPendingCountChange, 
  onOpenCreateExam 
}: { 
  user: any; 
  supabase: any; 
  t: any; 
  navigate: (view: string, params?: Record<string, string>) => void; 
  searchQuery?: string; 
  onPendingCountChange?: (count: number) => void; 
  onOpenCreateExam?: () => void; 
}) {
  const [challenges, setChallenges] = useState<ChallengeWithParticipants[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"ongoing" | "completed">("ongoing");
  const [now, setNow] = useState<number>(Date.now());
  const [actionLoadingKey, setActionLoadingKey] = useState<string | null>(null);

  // Live timer tick every second
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchChallenges = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/exam-challenges");
      const data = await res.json();
      setChallenges(data.challenges || []);
    } catch (error) {
      console.error("Failed to fetch challenges:", error);
      toast.error(t("failedToLoadChallenges") || "Failed to load challenges");
    } finally {
      setLoading(false);
    }
  }, [user, t]);

  useEffect(() => {
    fetchChallenges();
  }, [fetchChallenges]);

  useEffect(() => {
    if (!user) return;

    const channelName = `exam_challenges:${user.id}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "exam_challenges" },
        () => fetchChallenges()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "exam_challenge_participants" },
        () => fetchChallenges()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, supabase, fetchChallenges]);

  // Compute pending non-expired count
  const pendingActiveCount = challenges.filter((c) => {
    const p = c.participants?.find((x) => x.user_id === user?.id);
    if (p?.status !== "pending") return false;
    const createdAt = c.created_at ? new Date(c.created_at).getTime() : 0;
    const secondsLeft = Math.max(0, 30 - Math.floor((now - createdAt) / 1000));
    return secondsLeft > 0;
  }).length;

  useEffect(() => {
    if (onPendingCountChange) {
      onPendingCountChange(pendingActiveCount);
    }
  }, [pendingActiveCount, onPendingCountChange]);

  const handleRespondToInvitation = async (challengeId: string, categoryId: string | undefined, accept: boolean) => {
    const actionKey = `${challengeId}-${accept ? "join" : "deny"}`;
    setActionLoadingKey(actionKey);
    try {
      const endpoint = accept ? `/api/exam-challenges/${challengeId}/join` : `/api/exam-challenges/${challengeId}/deny`;
      const res = await fetch(endpoint, { method: "POST" });
      
      if (res.ok) {
        toast.success(accept ? (t("invitationAccepted") || "Invitation accepted") : (t("invitationDeclined") || "Invitation declined"));
        await fetchChallenges();
        if (accept) {
          navigate("exam", { challenge_id: challengeId, category_id: categoryId || "", from: "classmates" });
        }
      } else {
        const data = await res.json();
        toast.error(data.error || t("failedToRespond") || "Failed to respond");
      }
    } catch (error) {
      console.error("Failed to respond to invitation:", error);
      toast.error(t("failedToRespond") || "Failed to respond");
    } finally {
      setActionLoadingKey(null);
    }
  };

  const handleCancelChallenge = async (challengeId: string) => {
    const actionKey = `${challengeId}-cancel`;
    setActionLoadingKey(actionKey);
    try {
      const res = await fetch(`/api/exam-challenges/${challengeId}`, { method: "DELETE" });
      if (res.ok) {
        toast.success(t("examCancelledSuccess") || "Exam cancelled successfully.");
        await fetchChallenges();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to cancel exam challenge");
      }
    } catch (error) {
      console.error("Failed to cancel challenge:", error);
      toast.error("Failed to cancel exam challenge");
    } finally {
      setActionLoadingKey(null);
    }
  };

  const handleLeaveChallenge = async (challengeId: string) => {
    const actionKey = `${challengeId}-leave`;
    setActionLoadingKey(actionKey);
    try {
      const res = await fetch(`/api/exam-challenges/${challengeId}/deny`, { method: "POST" });
      if (res.ok) {
        toast.success(t("examLeftSuccess") || "You left the exam room.");
        await fetchChallenges();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to leave exam room");
      }
    } catch (error) {
      console.error("Failed to leave challenge:", error);
      toast.error("Failed to leave exam room");
    } finally {
      setActionLoadingKey(null);
    }
  };

  const getInitials = (name?: string) => {
    if (!name) return "?";
    return name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);
  };

  const isChallengeOngoing = (c: ChallengeWithParticipants) => {
    if (!c.created_at) return false;
    if (c.status === "completed" || c.status === "cancelled" || c.status === "expired") return false;

    const p = c.participants?.find((x) => x.user_id === user?.id);
    const hasCompleted =
      p?.status === "completed" ||
      p?.status === "abandoned" ||
      p?.status === "rejected" ||
      p?.status === "declined" ||
      p?.status === "expired" ||
      Boolean(p?.exam_attempt_id);
    if (hasCompleted) return false;

    const isCreator = c.creator_id === user?.id;
    const age = now - new Date(c.created_at).getTime();

    if (c.status === "pending") {
      if (isCreator) return age <= 60 * 1000;
      if (p?.status === "pending") return age <= 30 * 1000;
      if (p?.status === "joined" || p?.status === "ready") return age <= 60 * 1000;
      return false;
    }

    if (c.status === "active") {
      const isParticipantOrCreator = isCreator || p?.status === "joined" || p?.status === "ready" || p?.status === "in_progress";
      return isParticipantOrCreator && age <= 30 * 60 * 1000;
    }

    return false;
  };

  const ongoingCount = challenges.filter((c) => isChallengeOngoing(c)).length;

  useEffect(() => {
    if (onPendingCountChange) {
      onPendingCountChange(ongoingCount);
    }
  }, [ongoingCount, onPendingCountChange]);

  const filteredChallenges = challenges
    .filter((challenge) => {
      const userParticipation = challenge.participants?.find((p) => p.user_id === user?.id);
      if (!userParticipation && challenge.creator_id !== user?.id) return false;

      return isChallengeOngoing(challenge);
    })
    .filter((challenge) => {
      if (!searchQuery?.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      const langName = getExamResultLanguageName({
        language: (challenge as any).language,
        category_name: challenge.category_name,
      }).toLowerCase();
      const catName = (challenge.category_name || "").toLowerCase();
      const creatorName = (challenge.creator_profile?.full_name || challenge.creator_profile?.username || "").toLowerCase();
      return langName.includes(q) || catName.includes(q) || creatorName.includes(q);
    })
    .sort((a, b) => {
      const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
      const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
      return bTime - aTime;
    });

  if (loading) {
    return (
      <div className="flex flex-col h-full bg-background/50">
        <div className="p-3 border-b bg-card/60 backdrop-blur-sm sticky top-0 z-10 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Play className="h-3.5 w-3.5 fill-current text-blue-600 dark:text-blue-400" />
            <span>{t("ongoing") || "Biri Gukorwa"}</span>
          </div>
          <div className="h-5 w-7 rounded-full skeleton-shimmer" />
        </div>
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3.5">
          {[0, 1, 2].map((i) => (
            <ChallengeCardSkeleton key={i} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-background/50">
      {/* Header Banner */}
      <div className="p-3 border-b bg-card/60 backdrop-blur-sm sticky top-0 z-10 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          <Play className="h-3.5 w-3.5 fill-current text-blue-600 dark:text-blue-400" />
          <span>{t("ongoing") || "Biri Gukorwa"}</span>
        </div>
        {ongoingCount > 0 && (
          <span className="inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 rounded-full bg-blue-600 text-white text-[10px] font-bold">
            {ongoingCount > 99 ? "99+" : ongoingCount}
          </span>
        )}
      </div>

      {/* Challenges List View */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3.5">
        {filteredChallenges.length === 0 ? (
          <div className="text-center py-12 px-4 rounded-2xl border border-dashed bg-card/40 my-4">
            <div className="h-12 w-12 rounded-2xl bg-muted/60 flex items-center justify-center mx-auto mb-3 text-muted-foreground">
              <Play className="h-6 w-6" />
            </div>
            <h4 className="text-sm font-bold text-foreground mb-1">
              {t("noOngoingExams") || "Nta kizamini kiri gukorwa ubu"}
            </h4>
            <p className="text-xs text-muted-foreground max-w-xs mx-auto mb-4">
              {t("noOngoingExamsDesc") || "All group exams you joined that are in progress appear here."}
            </p>
            {onOpenCreateExam && (
              <Button
                size="sm"
                onClick={onOpenCreateExam}
                className="gap-1.5 rounded-xl text-xs font-bold shadow-sm"
              >
                <Trophy className="h-3.5 w-3.5" />
                <span>{t("prepareNewGroupExam") || "Prepare New Group Exam"}</span>
              </Button>
            )}
          </div>
        ) : (
          filteredChallenges.map((challenge) => {
            const userParticipation = challenge.participants?.find((p) => p.user_id === user?.id);
            const isCancelled = challenge.status === "cancelled";
            const isDbExpired = challenge.status === "expired" || userParticipation?.status === "expired";
            const hasCompleted = userParticipation?.status === "completed" || Boolean(userParticipation?.exam_attempt_id) || challenge.status === "completed";
            const isPending = userParticipation?.status === "pending" && !hasCompleted && !isCancelled && !isDbExpired;
            const isOngoing = (userParticipation?.status === "joined" || userParticipation?.status === "ready" || userParticipation?.status === "in_progress" || challenge.creator_id === user?.id) && challenge.status === "active" && !hasCompleted;
            const isCompleted = hasCompleted || challenge.status === "completed";

            const createdAt = challenge.created_at ? new Date(challenge.created_at).getTime() : Date.now();
            const secondsLeft = Math.max(0, 30 - Math.floor((now - createdAt) / 1000));
            const isExpired = isDbExpired || (isPending && secondsLeft <= 0);
            const isActivePending = isPending && secondsLeft > 0;

            return (
              <div
                key={challenge.id}
                className={`rounded-2xl border transition-all duration-200 p-3.5 sm:p-4 shadow-sm ${
                  isActivePending
                    ? "bg-card border-primary/40 ring-1 ring-primary/20 shadow-md"
                    : isCancelled
                    ? "bg-slate-500/5 dark:bg-slate-950/10 border-slate-500/20 opacity-80"
                    : isExpired
                    ? "bg-rose-500/5 dark:bg-rose-950/10 border-rose-500/30 dark:border-rose-500/20"
                    : isOngoing
                    ? "bg-card border-blue-500/40 ring-1 ring-blue-500/20"
                    : "bg-card border-border hover:border-primary/30"
                }`}
              >
                {/* Header: Title + Status Badge */}
                <div className="flex items-start justify-between gap-2.5 mb-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 text-xs font-bold ${
                        isActivePending
                          ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          : isCancelled
                          ? "bg-slate-500/15 text-slate-600 dark:text-slate-400 border border-slate-500/30"
                          : isExpired
                          ? "bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30"
                          : isOngoing
                          ? "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                          : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {isCompleted ? (
                        <Trophy className="h-4 w-4" />
                      ) : isCancelled ? (
                        <X className="h-4 w-4" />
                      ) : isOngoing ? (
                        <Play className="h-4 w-4 fill-current" />
                      ) : (
                        <Clock className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm text-foreground truncate leading-tight">
                        {getExamResultLanguageName({
                          language: (challenge as any).language,
                          category_name: challenge.category_name,
                        })}
                      </h3>
                      <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                        {challenge.created_at ? formatDistanceToNow(new Date(challenge.created_at), { addSuffix: true }) : ""}
                      </p>
                    </div>
                  </div>

                  {/* Status Badges */}
                  <div className="shrink-0">
                    {isActivePending ? (
                      <Badge
                        variant="outline"
                        className="text-[11px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 px-2.5 py-0.5 animate-pulse flex items-center gap-1"
                      >
                        <Clock className="h-3 w-3 animate-spin" />
                        <span>{secondsLeft}s {t("left") || "left"}</span>
                      </Badge>
                    ) : isCancelled ? (
                      <Badge
                        variant="outline"
                        className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 bg-slate-500/10 border-slate-500/30 px-2.5 py-0.5 flex items-center gap-1"
                      >
                        <X className="h-3 w-3" />
                        <span>{t("cancelled") || "Cancelled"}</span>
                      </Badge>
                    ) : isExpired ? (
                      <Badge
                        variant="outline"
                        className="text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-rose-500/20 border-rose-500/40 px-2.5 py-0.5 flex items-center gap-1 shadow-xs"
                      >
                        <Clock className="h-3 w-3 text-rose-500" />
                        <span>0s • {t("expired") || "Expired"}</span>
                      </Badge>
                    ) : isOngoing ? (
                      <Badge
                        variant="outline"
                        className="text-[11px] font-bold bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30 px-2.5 py-0.5 flex items-center gap-1.5"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-ping" />
                        <span>{t("ongoing") || "Ongoing"}</span>
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-[11px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 px-2.5 py-0.5 flex items-center gap-1"
                      >
                        <Trophy className="h-3 w-3" />
                        <span>{t("completed") || "Completed"}</span>
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Creator and Participants Details */}
                <div className="space-y-2 mb-3 bg-muted/30 dark:bg-muted/20 rounded-xl p-2.5 border border-border/40 text-xs">
                  <div className="flex items-center justify-between gap-2 text-muted-foreground">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="text-[11px]">{t("createdBy") || "Created by"}:</span>
                      <span className="font-semibold text-foreground truncate">
                        {challenge.creator_id === user?.id
                          ? `${challenge.creator_profile?.full_name || challenge.creator_profile?.username || "You"} (${t("you") || "You"})`
                          : challenge.creator_profile?.full_name || challenge.creator_profile?.username || "Classmate"}
                      </span>
                    </div>
                  </div>

                  {/* Timestamps: Invited At & Ended/Expired At */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-border/30 text-[11px] text-muted-foreground">
                    <div className="flex items-center gap-1">
                      <Clock className="h-3 w-3 text-primary" />
                      <span>{t("invitedAt") || "Invited"}: {new Date(challenge.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    {isCompleted && (
                      <div className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                        <Check className="h-3 w-3" />
                        <span>{t("endedAt") || "Ended"}: {new Date(challenge.updated_at || challenge.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    )}
                    {isExpired && (
                      <div className="flex items-center gap-1 text-muted-foreground">
                        <Clock className="h-3 w-3 text-amber-500" />
                        <span>{t("expiredAt") || "Expired"}: {new Date(new Date(challenge.created_at).getTime() + 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/30">
                    <span className="text-[11px] text-muted-foreground font-medium">
                      {t("participants") || "Abitabiriye"} ({challenge.participants?.length || 0}):
                    </span>
                    <div className="flex items-center -space-x-1.5">
                      {challenge.participants?.slice(0, 4).map((participant) => {
                        const canShow = canViewUserAvatar(
                          participant.profile?.avatar_url,
                          participant.user_id || participant.profile?.id,
                          user?.id,
                          user?.user_metadata?.role
                        );
                        return (
                          <Avatar key={participant.id} className="w-5 h-5 border-2 border-card ring-1 ring-border/20">
                            {canShow && participant.profile?.avatar_url ? (
                              <AvatarImage src={participant.profile.avatar_url} />
                            ) : (
                              <AvatarFallback className="text-[7px] font-bold bg-primary/20 text-primary">
                                {getInitials(participant.profile?.full_name || participant.profile?.username)}
                              </AvatarFallback>
                            )}
                          </Avatar>
                        );
                      })}
                      {(challenge.participants?.length || 0) > 4 && (
                        <div className="w-5 h-5 rounded-full bg-muted border-2 border-card flex items-center justify-center text-[7px] font-bold text-muted-foreground">
                          +{(challenge.participants?.length || 0) - 4}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Leaderboard preview for completed challenges */}
                {isCompleted && challenge.participants && (
                  <div className="space-y-1.5 mb-3">
                    {challenge.participants
                      .filter((p) => p.status === "completed" || Boolean(p.exam_attempt_id) || Boolean((p as any).exam_attempt))
                      .slice()
                      .sort((a, b) => {
                        const aAttempt = (a as any).exam_attempt;
                        const bAttempt = (b as any).exam_attempt;
                        const aScore = aAttempt?.score !== undefined ? Number(aAttempt.score) : -1;
                        const bScore = bAttempt?.score !== undefined ? Number(bAttempt.score) : -1;
                        const aTotal = aAttempt?.total_questions || 20;
                        const bTotal = bAttempt?.total_questions || 20;
                        const aPct = aAttempt?.percentage ?? (aScore >= 0 ? Math.round((aScore / aTotal) * 100) : -1);
                        const bPct = bAttempt?.percentage ?? (bScore >= 0 ? Math.round((bScore / bTotal) * 100) : -1);

                        // 1. Primary: Score percentage
                        if (bPct !== aPct) return bPct - aPct;
                        // 2. Secondary: Raw score
                        if (bScore !== aScore) return bScore - aScore;

                        // 3. Tertiary: Time duration (fastest / lowest seconds first)
                        const aDuration = aAttempt?.duration_seconds !== undefined && aAttempt?.duration_seconds !== null ? Number(aAttempt.duration_seconds) : Infinity;
                        const bDuration = bAttempt?.duration_seconds !== undefined && bAttempt?.duration_seconds !== null ? Number(bAttempt.duration_seconds) : Infinity;
                        if (aDuration !== bDuration) return aDuration - bDuration;

                        // 4. Quaternary: Earliest timestamp
                        const aTime = aAttempt?.created_at ? new Date(aAttempt.created_at).getTime() : 0;
                        const bTime = bAttempt?.created_at ? new Date(bAttempt.created_at).getTime() : 0;
                        return aTime - bTime;
                      })
                      .slice(0, 3)
                      .map((participant, index) => {
                        const attempt = (participant as any).exam_attempt;
                        const score = attempt?.score;
                        const total = attempt?.total_questions || 20;
                        const pct = attempt?.percentage ?? (score !== undefined ? Math.round((Number(score) / total) * 100) : null);
                        const duration = attempt?.duration_seconds;
                        const formattedDuration =
                          duration !== undefined && duration !== null
                            ? `${Math.floor(Number(duration) / 60)}:${(Number(duration) % 60).toString().padStart(2, "0")}`
                            : null;

                        return (
                          <div
                            key={participant.id}
                            className={`flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg border ${
                              index === 0
                                ? "bg-amber-500/10 border-amber-500/20"
                                : "bg-muted/40 border-border/30"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-xs shrink-0">
                                {index === 0 ? "🥇" : index === 1 ? "🥈" : "🥉"}
                              </span>
                              <span className="font-medium truncate text-[11px] text-foreground">
                                {participant.profile?.full_name || participant.profile?.username || "Classmate"}
                                {participant.user_id === user?.id ? ` (${t("you") || "You"})` : ""}
                              </span>
                              {index === 0 && (
                                <span className="bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[9px] font-bold px-1.5 py-0.2 rounded shrink-0">
                                  {t("winner") || "Winner"}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-bold text-foreground text-[11px]">
                                {pct !== null ? `${pct}%` : ""}
                              </span>
                              {formattedDuration && (
                                <span className="text-[10px] text-muted-foreground font-normal">⏱ {formattedDuration}</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}

                {/* Action Buttons Section */}
                <div>
                  {hasCompleted ? (
                    <div className="space-y-2 pt-0.5">
                      <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{t("youCompletedThisExam") || "Wasoje iki kizamini"}</span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          navigate?.("classmates/group-results", { id: challenge.id });
                        }}
                        className="w-full h-9 rounded-xl text-xs font-semibold gap-1.5 hover:bg-primary/5 hover:text-primary hover:border-primary/30 transition-all"
                      >
                        <Trophy className="h-3.5 w-3.5 text-amber-500" />
                        <span>{t("viewRankings") || t("viewDetails") || "Reba Uko Bakurikirana mu Manota"}</span>
                      </Button>
                    </div>
                  ) : isCancelled ? (
                    <div className="space-y-2 pt-0.5">
                      <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-500/10 border border-slate-500/20 text-slate-600 dark:text-slate-400 text-xs font-medium">
                        <X className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        <span>{t("examWasCancelled") || "Iki kizamini cyahagaritswe cyangwa nticyatangiye."}</span>
                      </div>
                    </div>
                  ) : challenge.status === "expired" ? (
                    <div className="space-y-2 pt-0.5">
                      <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium">
                        <Clock className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                        <span>{t("examExpiredNotice") || "Iki kizamini cyarengeje igihe cyagenwe."}</span>
                      </div>
                    </div>
                  ) : challenge.status === "completed" ? (
                    <div className="space-y-2 pt-0.5">
                      <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-muted/40 border border-border/60 text-muted-foreground text-xs font-medium">
                        <Trophy className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                        <span>{t("examCompletedNotice") || "Iki kizamini cyararangiye."}</span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          navigate?.("classmates/group-results", { id: challenge.id });
                        }}
                        className="w-full h-9 rounded-xl text-xs font-semibold gap-1.5 hover:bg-primary/5 hover:text-primary hover:border-primary/30 transition-all"
                      >
                        <Trophy className="h-3.5 w-3.5 text-amber-500" />
                        <span>{t("viewRankings") || t("viewDetails") || "Reba Uko Bakurikirana mu Manota"}</span>
                      </Button>
                    </div>
                  ) : (
                    <>
                      {/* Case 1: Creator of Pending Challenge */}
                      {challenge.status === "pending" && challenge.creator_id === user?.id && (
                        <div className="flex items-center gap-2 pt-0.5">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={actionLoadingKey !== null}
                            onClick={() => handleCancelChallenge(challenge.id)}
                            className="h-9 rounded-xl text-xs font-semibold text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive gap-1 px-3 transition-all"
                          >
                            {actionLoadingKey === `${challenge.id}-cancel` ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <>
                                <X className="h-3.5 w-3.5" />
                                <span>{t("cancelExam")}</span>
                              </>
                            )}
                          </Button>

                          <Button
                            size="sm"
                            onClick={() => {
                              navigate("exam", {
                                challenge_id: challenge.id,
                                category_id: challenge.category_id || "",
                                from: "classmates",
                              });
                            }}
                            className="flex-1 h-9 rounded-xl text-xs font-bold bg-primary text-primary-foreground shadow-sm gap-1.5 transition-all"
                          >
                            <Users className="h-3.5 w-3.5" />
                            <span>{t("enterWaitingRoom")} {secondsLeft > 0 ? `(${secondsLeft}s)` : ""}</span>
                          </Button>
                        </div>
                      )}

                      {/* Case 2: Joined/Ready Participant of Pending Challenge */}
                      {challenge.status === "pending" && challenge.creator_id !== user?.id && (userParticipation?.status === "joined" || userParticipation?.status === "ready") && (
                        <div className="flex items-center gap-2 pt-0.5">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={actionLoadingKey !== null}
                            onClick={() => handleLeaveChallenge(challenge.id)}
                            className="h-9 rounded-xl text-xs font-semibold text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive gap-1 px-3 transition-all"
                          >
                            {actionLoadingKey === `${challenge.id}-leave` ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <>
                                <X className="h-3.5 w-3.5" />
                                <span>{t("leaveExam")}</span>
                              </>
                            )}
                          </Button>

                          <Button
                            size="sm"
                            onClick={() => {
                              navigate("exam", {
                                challenge_id: challenge.id,
                                category_id: challenge.category_id || "",
                                from: "classmates",
                              });
                            }}
                            className="flex-1 h-9 rounded-xl text-xs font-bold bg-primary text-primary-foreground shadow-sm gap-1.5 transition-all"
                          >
                            <Users className="h-3.5 w-3.5" />
                            <span>{t("enterWaitingRoom")}</span>
                          </Button>
                        </div>
                      )}

                      {/* Case 3: Active Pending Invitation (Not joined yet) */}
                      {challenge.status === "pending" && challenge.creator_id !== user?.id && isActivePending && (
                        <div className="flex items-center gap-2 pt-0.5">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={actionLoadingKey !== null}
                            onClick={() => handleRespondToInvitation(challenge.id, challenge.category_id, false)}
                            className="flex-1 h-9 rounded-xl text-xs font-semibold text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive gap-1.5 transition-all"
                          >
                            {actionLoadingKey === `${challenge.id}-deny` ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <>
                                <X className="h-3.5 w-3.5" />
                                <span>{t("decline") || "Guhakana"}</span>
                              </>
                            )}
                          </Button>

                          <Button
                            size="sm"
                            disabled={actionLoadingKey !== null}
                            onClick={() => handleRespondToInvitation(challenge.id, challenge.category_id, true)}
                            className="flex-1 h-9 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm gap-1.5 transition-all"
                          >
                            {actionLoadingKey === `${challenge.id}-join` ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <>
                                <Check className="h-3.5 w-3.5" />
                                <span>{t("accept") || "Injira"} ({secondsLeft}s)</span>
                              </>
                            )}
                          </Button>
                        </div>
                      )}

                      {/* Case 4: Expired Pending */}
                      {challenge.status === "pending" && challenge.creator_id !== user?.id && isExpired && (
                        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                          <Clock className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                          <span className="truncate">
                            {t("invitationExpired") || "Igihe cyo kwinjira cyarangiye (Amasegonda 30 yarenze)"}
                          </span>
                        </div>
                      )}

                      {/* Case 5: Active Exam */}
                      {challenge.status === "active" && (
                        <Button
                          size="sm"
                          onClick={() => {
                            navigate("exam", {
                              challenge_id: challenge.id,
                              category_id: challenge.category_id || "",
                              from: "classmates",
                            });
                          }}
                          className="w-full h-9 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm gap-1.5 transition-all"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>{t("joinExam") || "Injira mu Kizamini Ubu"}</span>
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function ClassmatesView({ navigate, params }: ClassmatesViewProps) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const supabase = createClient();

  const requestedTab = params?.get("tab");

  const cachedData = user ? spaCache.get<{
    friends: FriendProfile[];
    adminFriend?: FriendProfile | null;
    classmates: FriendProfile[];
    requests: ClassmateRequestWithProfile[];
    sentRequestIds: [string, string][];
    isPublic: boolean;
  }>(`spa_classmates_${user.id}`) : null;

  const [activeTab, setActiveTab] = useState<"friends" | "classmates" | "invitations">(
    requestedTab === "classmates" || requestedTab === "invitations" ? requestedTab : "friends"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(!cachedData);
  const [friends, setFriends] = useState<FriendProfile[]>(cachedData?.friends || []);
  const [adminFriend, setAdminFriend] = useState<FriendProfile | null>(cachedData?.adminFriend ?? null);
  const adminFriendRef = useRef<FriendProfile | null>(adminFriend);
  useEffect(() => {
    adminFriendRef.current = adminFriend;
  }, [adminFriend]);
  const [classmates, setClassmates] = useState<FriendProfile[]>(cachedData?.classmates || []);
  const [requests, setRequests] = useState<ClassmateRequestWithProfile[]>(cachedData?.requests || []);
  const [sentRequestIds, setSentRequestIds] = useState<Map<string, string>>(
    cachedData?.sentRequestIds ? new Map(cachedData.sentRequestIds) : new Map()
  );
  const [isPublic, setIsPublic] = useState(cachedData?.isPublic ?? true);

  const [selectedFriend, setSelectedFriend] = useState<FriendProfile | null>(null);
  const [showRequestsPanel, setShowRequestsPanel] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const [challenges, setChallenges] = useState<ChallengeWithParticipants[]>([]);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [examCategories, setExamCategories] = useState<{ id: string; name: string }[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedExamLanguage, setSelectedExamLanguage] = useState<"Kinyarwanda" | "English" | "French">(() => {
    const l = (language || "").toLowerCase();
    if (l === "en" || l === "english") return "English";
    if (l === "fr" || l === "french") return "French";
    return "Kinyarwanda";
  });
  const [selectedInvitees, setSelectedInvitees] = useState<Set<string>>(new Set());
  const [creatingChallenge, setCreatingChallenge] = useState(false);
  const [inviteSearchQuery, setInviteSearchQuery] = useState("");
  const [inviteTab, setInviteTab] = useState<"friends" | "room">("friends");
  const [createdRoomModal, setCreatedRoomModal] = useState<{
    id: string;
    roomCode: string;
    categoryId: string;
    categoryName: string;
    language: string;
    isPublic: boolean;
  } | null>(null);
  const [modalMakePublic, setModalMakePublic] = useState(false);
  const [togglingModalPublic, setTogglingModalPublic] = useState(false);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [joiningPublicId, setJoiningPublicId] = useState<string | null>(null);
  const [creatingRoomModal, setCreatingRoomModal] = useState(false);
  const [modalJoinCode, setModalJoinCode] = useState("");
  const [joiningModalRoom, setJoiningModalRoom] = useState(false);
  const [pictureViewer, setPictureViewer] = useState<{ url: string; name: string } | null>(null);
  const [isFriendTyping, setIsFriendTyping] = useState(false);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState<{ senderId: string; senderName: string; message: string; conversationId: string }[]>([]);
  const [friendLastMessages, setFriendLastMessages] = useState<Map<string, { message: string; time: string; unread: number }>>(new Map());
  const [pendingExamInvites, setPendingExamInvites] = useState(0);
  const cachedGroup = getCachedGroupExamEnabled();
  const [groupExamEnabled, setGroupExamEnabled] = useState(cachedGroup !== null ? cachedGroup : true);

  // Realtime message reactions state
  const [messageReactions, setMessageReactions] = useState<Record<string, Record<string, { count: number; users: { id: string; name: string }[] }>>>({});

  useEffect(() => {
    if (showInviteModal) {
      sessionStorage.setItem("group-creation-active", "true");
      window.dispatchEvent(new CustomEvent("group-creation-state-change"));
    } else {
      sessionStorage.removeItem("group-creation-active");
      window.dispatchEvent(new CustomEvent("group-creation-state-change"));
    }
  }, [showInviteModal]);
  const [activeReactionPickerMessageId, setActiveReactionPickerMessageId] = useState<string | null>(null);
  const [floatingReactions, setFloatingReactions] = useState<{ id: string; emoji: string; x: number; y: number }[]>([]);

  // Handle back button / shortcuts to close modals and chat on mobile / desktop
  useEffect(() => {
    const handleAppBack = (e: Event) => {
      if (pictureViewer) {
        e.preventDefault();
        setPictureViewer(null);
        return;
      }
      if (showInviteModal) {
        e.preventDefault();
        setShowInviteModal(false);
        return;
      }
      if (selectedFriend) {
        e.preventDefault();
        setSelectedFriend(null);
        setConversationId(null);
        setMessages([]);
        setChallenges([]);
        return;
      }
      if (showRequestsPanel) {
        e.preventDefault();
        setShowRequestsPanel(false);
        return;
      }
    };

    window.addEventListener("app:request-back", handleAppBack);
    return () => window.removeEventListener("app:request-back", handleAppBack);
  }, [pictureViewer, showInviteModal, selectedFriend, showRequestsPanel]);

  // Handle browser popstate on mobile/desktop when chat is open
  useEffect(() => {
    if (!selectedFriend) return;

    window.history.pushState({ chatOpen: true, friendId: selectedFriend.id }, "", window.location.href);

    const handlePopState = () => {
      setSelectedFriend(null);
      setConversationId(null);
      setMessages([]);
      setChallenges([]);
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [selectedFriend]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const messageChannelRef = useRef<ReturnType<typeof createClient> extends infer T ? any : any>(null);
  const hasAutoSwitchedRef = useRef(false);
  const selectedFriendRef = useRef<FriendProfile | null>(selectedFriend);
  selectedFriendRef.current = selectedFriend;
  const conversationIdRef = useRef<string | null>(conversationId);
  conversationIdRef.current = conversationId;

  // Respond to explicit tab deep link (e.g. from "Find Friends" CTA in Group Exam)
  useEffect(() => {
    if (requestedTab === "classmates" || requestedTab === "invitations" || requestedTab === "friends") {
      setActiveTab(requestedTab);
      if (requestedTab === "classmates") {
        setSelectedFriend(null);
        setShowRequestsPanel(false);
      }
      hasAutoSwitchedRef.current = true;
    }
  }, [requestedTab]);

  // Auto-switch to classmates tab only if neither Admin friend nor friends/requests exist
  useEffect(() => {
    if (!loading && !hasAutoSwitchedRef.current) {
      if (!adminFriend && friends.length === 0 && requests.filter((r) => r.status === "pending").length === 0) {
        setActiveTab("classmates");
      }
      hasAutoSwitchedRef.current = true;
    }
  }, [loading, adminFriend, friends.length, requests]);

  const isOnline = (lastSeen?: string) => {
    if (!lastSeen) return false;
    const diff = Date.now() - new Date(lastSeen).getTime();
    return diff < 5 * 60 * 1000;
  };

  const formatLastSeen = (lastSeen?: string) => {
    if (!lastSeen) return null;
    try {
      return formatDistanceToNow(new Date(lastSeen), { addSuffix: true });
    } catch {
      return null;
    }
  };

  const getSortedFriends = (list: FriendProfile[]) => {
    return [...list].sort((a, b) => {
      const aOnline = isOnline(a.last_seen);
      const bOnline = isOnline(b.last_seen);
      if (aOnline && !bOnline) return -1;
      if (!aOnline && bOnline) return 1;
      // Both online or both offline: sort by last_seen descending (most recent first)
      const aTime = a.last_seen ? new Date(a.last_seen).getTime() : 0;
      const bTime = b.last_seen ? new Date(b.last_seen).getTime() : 0;
      return bTime - aTime;
    });
  };

  const fetchData = useCallback(async (isInitial = false) => {
    if (!user) return;
    if (isInitial) setLoading(true);
    try {
      const [classmatesRes, requestsRes] = await Promise.all([
        fetch("/api/classmate-requests/classmates").then((r) => r.json()),
        fetch("/api/classmate-requests").then((r) => r.json()),
      ]);

      const classmatesData = classmatesRes as { classmates?: FriendProfile[]; error?: string };
      const requestsData = requestsRes as {
        requests?: ClassmateRequestWithProfile[];
        is_public?: boolean;
        admin_friend?: FriendProfile | null;
      };
      const allRequests: ClassmateRequestWithProfile[] = requestsData.requests || [];
      const fetchedAdminFriend = requestsData.admin_friend || null;
      setAdminFriend(fetchedAdminFriend);

      const acceptedFriends = allRequests
        .filter((r) => r.status === "accepted")
        .map((r) => r.other_user);

      // Double-check: ensure we don't include pending requests in friends
      const pendingRequestIds = new Set(
        allRequests.filter((r) => r.status === "pending").map((r) => r.other_user.id)
      );

      const friendIds = new Set(acceptedFriends.map((f) => f.id));
      if (fetchedAdminFriend?.id) {
        friendIds.add(fetchedAdminFriend.id);
      }
      const sentMap = new Map<string, string>();
      allRequests.filter((r) => r.direction === "sent" && r.status === "pending").forEach((r) => {
        sentMap.set(r.other_user.id, r.id);
      });

      // Filter out any users who have pending requests or the pinned Admin from peer friends
      const filteredFriends = acceptedFriends.filter(
        (f) => !pendingRequestIds.has(f.id) && f.id !== fetchedAdminFriend?.id
      );
      setFriends(filteredFriends);
      setSentRequestIds(sentMap);
      setRequests(allRequests.filter((r) => r.status === "pending"));
      setIsPublic(requestsData.is_public ?? true);

      const classmatesList = classmatesData.classmates || [];
      // Filter out both accepted friends, Admin friend, and users with pending requests
      const allKnownUserIds = new Set([...friendIds, ...pendingRequestIds]);
      const filteredClassmates = classmatesList.filter((c: FriendProfile) => !allKnownUserIds.has(c.id));
      setClassmates(filteredClassmates);

      if (user?.id) {
        spaCache.set(`spa_classmates_${user.id}`, {
          friends: filteredFriends,
          adminFriend: fetchedAdminFriend,
          classmates: filteredClassmates,
          requests: allRequests.filter((r) => r.status === "pending"),
          sentRequestIds: Array.from(sentMap.entries()),
          isPublic: requestsData.is_public ?? true,
        });
      }
    } catch (error) {
      console.error("Failed to fetch classmates data:", error);
    } finally {
      if (isInitial) setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchData(true);
  }, [fetchData]);

  // Fetch challenges for chat with a specific user
  const fetchChallenges = useCallback(async (otherUserId: string) => {
    try {
      const res = await fetch(`/api/exam-challenges?with_user=${otherUserId}`);
      const data = await res.json();
      setChallenges(data.challenges || []);
    } catch (error) {
      console.error("Failed to fetch challenges:", error);
    }
  }, []);

  // Fetch pending / ongoing exam challenge invitations count
  const [allChallengesList, setAllChallengesList] = useState<ChallengeWithParticipants[]>([]);
  const fetchPendingExamInvites = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/exam-challenges");
      const data = await res.json();
      setAllChallengesList(data.challenges || []);
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    fetchPendingExamInvites();
  }, [fetchPendingExamInvites]);

  useEffect(() => {
    const computeOngoingCount = () => {
      if (!user) {
        setPendingExamInvites(0);
        return;
      }
      const now = Date.now();
      const ongoing = allChallengesList.filter((c: any) => {
        if (!c?.created_at) return false;
        if (c.status === "completed" || c.status === "cancelled" || c.status === "expired") return false;

        const p = c.participants?.find((x: any) => x.user_id === user.id);
        const hasCompleted =
          p?.status === "completed" ||
          p?.status === "abandoned" ||
          p?.status === "rejected" ||
          p?.status === "declined" ||
          p?.status === "expired" ||
          Boolean(p?.exam_attempt_id);
        if (hasCompleted) return false;

        const isCreator = c.creator_id === user.id;
        const ageMs = now - new Date(c.created_at).getTime();

        if (c.status === "pending") {
          if (isCreator) return ageMs <= 60 * 1000;
          if (p?.status === "pending") return ageMs <= 30 * 1000;
          if (p?.status === "joined" || p?.status === "ready") return ageMs <= 60 * 1000;
          return false;
        }

        if (c.status === "active") {
          const isParticipantOrCreator = isCreator || p?.status === "joined" || p?.status === "ready" || p?.status === "in_progress";
          return isParticipantOrCreator && ageMs <= 30 * 60 * 1000;
        }

        return false;
      });
      setPendingExamInvites(ongoing.length);
    };

    computeOngoingCount();
    const timer = setInterval(computeOngoingCount, 1000);
    return () => clearInterval(timer);
  }, [allChallengesList, user]);

  useEffect(() => {
    const hasFriendsNow = friends.length > 0;
    const hasReceivedNow = requests.some((r) => r.direction === "received");
    const hasPendingNow = hasReceivedNow || requests.some((r) => r.direction === "sent");
    if (!hasReceivedNow && showRequestsPanel) {
      setShowRequestsPanel(false);
    }
    if (activeTab === "invitations" && pendingExamInvites === 0) {
      setActiveTab(hasFriendsNow || hasPendingNow ? "friends" : "classmates");
    }
  }, [activeTab, pendingExamInvites, friends.length, requests, showRequestsPanel]);

  useEffect(() => {
    void isGroupExamEnabled().then(setGroupExamEnabled);
  }, []);

  // Realtime subscription for exam challenge updates (invites + active challenges in chat)
  useEffect(() => {
    if (!user?.id) return;
    const channelName = `exam_invite_count:${user.id}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "exam_challenge_participants" },
        () => {
          fetchPendingExamInvites();
          if (selectedFriendRef.current) {
            fetchChallenges(selectedFriendRef.current.id);
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "exam_challenges" },
        () => {
          fetchPendingExamInvites();
          if (selectedFriendRef.current) {
            fetchChallenges(selectedFriendRef.current.id);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, supabase, fetchPendingExamInvites, fetchChallenges]);

  // Global realtime subscription for new message notifications
  useEffect(() => {
    if (!user?.id || typeof window === "undefined") return;

    const channelName = `chat_notifications:${user.id}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_messages" },
        async (payload: any) => {
          const newMsg = payload.new;
          if (!newMsg || newMsg.sender_id === user.id) return;
          // Don't notify if we're currently viewing this conversation
          if (conversationIdRef.current === newMsg.conversation_id) return;

          // Fetch conversation to get the friend ID
          const { data: conversation } = await supabase
            .from("chat_conversations")
            .select("driver_id, student_id")
            .eq("id", newMsg.conversation_id)
            .maybeSingle();

          if (!conversation) return;

          const friendId = conversation.driver_id === user.id ? conversation.student_id : conversation.driver_id;

          // Update friend last messages
          setFriendLastMessages((prev) => {
            const existing = prev.get(friendId);
            return new Map(prev).set(friendId, {
              message: newMsg.message,
              time: newMsg.created_at,
              unread: (existing?.unread || 0) + 1,
            });
          });

          const currentAdminFriend = adminFriendRef.current;
          let senderName = "Friend";
          if (currentAdminFriend && newMsg.sender_id === currentAdminFriend.id) {
            senderName = currentAdminFriend.full_name || "Navo's Admin";
          } else {
            // Fetch sender profile
            const { data: senderProfile } = await supabase
              .from("user_profiles")
              .select("full_name, username, role")
              .eq("id", newMsg.sender_id)
              .maybeSingle();

            const isSenderAdmin = senderProfile?.role?.toLowerCase() === "admin";
            senderName = isSenderAdmin
              ? currentAdminFriend?.full_name || "Navo's Admin"
              : senderProfile?.full_name || senderProfile?.username || "Friend";
          }
          setUnreadNotifications((prev) => {
            const filtered = prev.filter((n) => n.conversationId !== newMsg.conversation_id);
            return [...filtered, {
              senderId: newMsg.sender_id,
              senderName,
              message: newMsg.message,
              conversationId: newMsg.conversation_id,
            }].slice(-5);
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, supabase]);

  // Auto-dismiss notifications after 5 seconds
  useEffect(() => {
    if (unreadNotifications.length === 0) return;
    const timer = setTimeout(() => setUnreadNotifications([]), 5000);
    return () => clearTimeout(timer);
  }, [unreadNotifications]);

  // Real-time subscription for classmate_requests and user_profiles
  useEffect(() => {
    if (!user?.id || typeof window === "undefined") return;

    // Helper: enrich a raw classmate_request row with the other user's profile
    const enrichRequest = async (
      row: any,
      currentUserId: string
    ): Promise<ClassmateRequestWithProfile | null> => {
      const otherUserId = row.sender_id === currentUserId ? row.receiver_id : row.sender_id;
      try {
        const { data: profile } = await supabase
          .from("user_profiles")
          .select("id, full_name, username, avatar_url, last_seen")
          .eq("id", otherUserId)
          .maybeSingle();
        if (!profile) return null;
        return {
          ...row,
          other_user: profile,
          direction: row.sender_id === currentUserId ? "sent" : "received",
        };
      } catch {
        return null;
      }
    };

    // Subscribe to classmate_requests changes in real-time
    const reqChannelName = `classmate_requests_rt:${user.id}`;
    const reqChannel = supabase
      .channel(reqChannelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "classmate_requests" },
        async (payload: any) => {
          const row = payload.new || payload.old;
          if (!row) return;

          // Only care about rows involving the current user
          if (row.sender_id !== user.id && row.receiver_id !== user.id) return;

          // Re-sync full data asynchronously to guarantee 100% accurate state
          void fetchData();

          if (payload.eventType === "INSERT") {
            const enriched = await enrichRequest(row, user.id);
            if (!enriched) return;

            if (enriched.direction === "received") {
              // Someone sent us a friend request
              setRequests((prev) => {
                const filtered = prev.filter((r) => r.id !== row.id);
                return [enriched, ...filtered];
              });
              toast.success(t("newFriendRequest"), {
                description: `${enriched.other_user.full_name || enriched.other_user.username} ${t("wantsToBeYourFriend")}`,
              });
            } else {
              // We sent a request
              setSentRequestIds((prev) => new Map([...prev, [enriched.other_user.id, row.id]]));
              setRequests((prev) => {
                const filtered = prev.filter((r) => r.id !== row.id);
                return [enriched, ...filtered];
              });
            }
          } else if (payload.eventType === "UPDATE") {
            const status = row.status;
            const enriched = await enrichRequest(row, user.id);

            if (status === "pending") {
              if (row.receiver_id === user.id && enriched) {
                setRequests((prev) => {
                  const filtered = prev.filter((r) => r.id !== row.id);
                  return [enriched, ...filtered];
                });
                toast.success(t("newFriendRequest"), {
                  description: `${enriched.other_user.full_name || enriched.other_user.username} ${t("wantsToBeYourFriend")}`,
                });
              }
            } else if (status === "accepted") {
              setRequests((prev) => prev.filter((r) => r.id !== row.id));
              if (enriched) {
                setSentRequestIds((prev) => {
                  const next = new Map(prev);
                  next.delete(enriched.other_user.id);
                  return next;
                });
                setFriends((prev) => {
                  if (prev.some((f) => f.id === enriched.other_user.id)) return prev;
                  return [...prev, enriched.other_user];
                });
                setClassmates((prev) => prev.filter((c) => c.id !== enriched.other_user.id));

                if (row.sender_id === user.id) {
                  toast.success(t("friendRequestAccepted"), {
                    description: `${enriched.other_user.full_name || enriched.other_user.username} ${t("acceptedYourFriendRequest")}`,
                  });
                }
              }
            } else if (status === "rejected") {
              setRequests((prev) => prev.filter((r) => r.id !== row.id));
              if (enriched) {
                setSentRequestIds((prev) => {
                  const next = new Map(prev);
                  next.delete(enriched.other_user.id);
                  return next;
                });
                if (row.sender_id === user.id) {
                  toast.error(t("friendRequestRejected"), {
                    description: `${enriched.other_user.full_name || enriched.other_user.username} ${t("declinedYourFriendRequest")}`,
                  });
                }
              }
            }
          } else if (payload.eventType === "DELETE") {
            const targetId = payload.old?.id || row.id;
            setRequests((prev) => prev.filter((r) => r.id !== targetId));
            const otherUserId = row.sender_id === user.id ? row.receiver_id : row.sender_id;
            if (otherUserId) {
              setSentRequestIds((prev) => {
                const next = new Map(prev);
                next.delete(otherUserId);
                return next;
              });
            }
          }
        }
      )
      .subscribe();

    // Subscribe to user_profiles changes for online status and profile updates
    const profileChannelName = `user_profiles_rt:${user.id}`;
    const profileChannel = supabase
      .channel(profileChannelName)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "user_profiles" },
        (payload: any) => {
          const updated = payload.new as FriendProfile;
          if (!updated?.id) return;

          // Update friends list
          setFriends((prev) =>
            prev.map((f) => (f.id === updated.id ? { ...f, ...updated } : f))
          );
          // Update classmates list
          setClassmates((prev) =>
            prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c))
          );
          // Update selected friend
          setSelectedFriend((prev) =>
            prev?.id === updated.id ? { ...prev, ...updated } : prev
          );
          // Update requests other_user
          setRequests((prev) =>
            prev.map((r) =>
              r.other_user.id === updated.id
                ? { ...r, other_user: { ...r.other_user, ...updated } }
                : r
            )
          );
        }
      )
      .subscribe();

    // Listen for custom friend-request-updated events from other components (like notifications dropdown)
    const handleFriendRequestEvent = () => {
      void fetchData();
    };
    window.addEventListener("friend-request-updated", handleFriendRequestEvent);

    return () => {
      supabase.removeChannel(reqChannel);
      supabase.removeChannel(profileChannel);
      window.removeEventListener("friend-request-updated", handleFriendRequestEvent);
    };
  }, [user?.id, supabase, t, fetchData]);

  const handleChatRespondToInvitation = async (challengeId: string, accept: boolean) => {
    try {
      const endpoint = accept ? `/api/exam-challenges/${challengeId}/join` : `/api/exam-challenges/${challengeId}/deny`;
      const res = await fetch(endpoint, { method: "POST" });
      if (res.ok) {
        toast.success(accept ? t("invitationAccepted") || "Invitation accepted" : t("invitationDeclined") || "Invitation declined");
        if (selectedFriend) {
          fetchChallenges(selectedFriend.id);
        }
      } else {
        const data = await res.json();
        toast.error(data.error || t("failedToRespond") || "Failed to respond");
      }
    } catch {
      toast.error(t("failedToRespond") || "Failed to respond");
    }
  };

  const openChat = async (friend: FriendProfile) => {
    if (!user) return;
    setLoadingChat(true);
    setShowRequestsPanel(false);
    setSelectedFriend(friend);
    // Clear unread counter when opening chat
    setFriendLastMessages((prev) => {
      const existing = prev.get(friend.id);
      if (existing) {
        return new Map(prev).set(friend.id, { ...existing, unread: 0 });
      }
      return prev;
    });
    try {
      const res = await fetch("/api/chat/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ peer_id: friend.id }),
      });
      const data = await res.json();
      if (data.conversation) {
        setConversationId(data.conversation.id);
        setMessages([]);

        // Fetch messages via API route (handles delivered_at marking and error recovery)
        const msgRes = await fetch(`/api/chat/messages?conversation_id=${data.conversation.id}`);
        const msgData = await msgRes.json();
        if (msgData.messages) {
          setMessages(msgData.messages as ChatMessage[]);
          // Update last message from the most recent message
          const latestMessage = msgData.messages[msgData.messages.length - 1];
          if (latestMessage) {
            setFriendLastMessages((prev) => {
              return new Map(prev).set(friend.id, {
                message: latestMessage.message,
                time: latestMessage.created_at,
                unread: 0,
              });
            });
          }
        }

        // Mark messages as read
        await fetch("/api/chat/messages", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversation_id: data.conversation.id }),
        });
        window.dispatchEvent(new CustomEvent("chat-messages-updated"));

        if (!friend.is_admin_friend) {
          fetchChallenges(friend.id);
        } else {
          setChallenges([]);
        }
      }
    } catch (error) {
      console.error("Failed to open chat:", error);
    } finally {
      setLoadingChat(false);
    }
  };

  useEffect(() => {
    if (!conversationId) return;

    const channelName = `chat_messages:${conversationId}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_messages", filter: `conversation_id=eq.${conversationId}` },
        (payload: any) => {
          const newMsg = payload.new as ChatMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            return [...prev, newMsg].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
          });
          // Clear typing indicator when a message arrives
          setIsFriendTyping(false);
          if (selectedFriendRef.current) {
            setFriendLastMessages((prev) => {
              return new Map(prev).set(selectedFriendRef.current!.id, {
                message: newMsg.message,
                time: newMsg.created_at,
                unread: 0,
              });
            });
          }
          if (newMsg.sender_id !== user?.id) {
            // Mark as read since we're viewing the chat
            fetch("/api/chat/messages", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ conversation_id: conversationId }),
            }).then(() => {
              window.dispatchEvent(new CustomEvent("chat-messages-updated"));
            }).catch(() => {});
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "chat_messages", filter: `conversation_id=eq.${conversationId}` },
        (payload: any) => {
          const updatedMsg = payload.new as ChatMessage;
          setMessages((prev) =>
            prev.map((m) => (m.id === updatedMsg.id ? updatedMsg : m))
          );
        }
      )
      .on("broadcast", { event: "typing" }, (payload: any) => {
        if (payload.payload?.userId !== user?.id) {
          setIsFriendTyping(true);
          // Auto-clear typing after 3 seconds
          if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = setTimeout(() => setIsFriendTyping(false), 3000);
        }
      })
      .on("broadcast", { event: "stop_typing" }, (payload: any) => {
        if (payload.payload?.userId !== user?.id) {
          setIsFriendTyping(false);
        }
      })
      .on("broadcast", { event: "message_reaction" }, (payload: any) => {
        const { messageId, emoji, userId, userName, action } = payload.payload || {};
        if (!messageId || !emoji || !userId) return;

        setMessageReactions((prev) => {
          const msgMap = { ...(prev[messageId] || {}) };
          const currentEmojiData = msgMap[emoji] || { count: 0, users: [] };
          const existingUserIdx = currentEmojiData.users.findIndex((u) => u.id === userId);

          if (action === "remove") {
            if (existingUserIdx >= 0) {
              const updatedUsers = currentEmojiData.users.filter((u) => u.id !== userId);
              if (updatedUsers.length === 0) {
                delete msgMap[emoji];
              } else {
                msgMap[emoji] = { count: updatedUsers.length, users: updatedUsers };
              }
            }
          } else {
            if (existingUserIdx === -1) {
              msgMap[emoji] = {
                count: currentEmojiData.users.length + 1,
                users: [...currentEmojiData.users, { id: userId, name: userName || "Friend" }],
              };
            }
          }
          return { ...prev, [messageId]: msgMap };
        });

        // Trigger floating burst
        const animId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setFloatingReactions((prev) => [...prev, { id: animId, emoji, x: Math.random() * 30 - 15, y: -20 }]);
        setTimeout(() => {
          setFloatingReactions((prev) => prev.filter((r) => r.id !== animId));
        }, 1400);
      })
      .subscribe();

    messageChannelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
      messageChannelRef.current = null;
      setIsFriendTyping(false);
    };
  }, [conversationId, user?.id, supabase]);

  // Toggle or add a reaction to a message with instant local update and realtime broadcast
  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string) => {
      if (!user) return;
      const currentUserName = user.user_metadata?.full_name || user.email?.split("@")[0] || "Me";

      setMessageReactions((prev) => {
        const msgMap = { ...(prev[messageId] || {}) };
        const currentEmojiData = msgMap[emoji] || { count: 0, users: [] };
        const hasReacted = currentEmojiData.users.some((u) => u.id === user.id);
        const action = hasReacted ? "remove" : "add";

        if (hasReacted) {
          const updatedUsers = currentEmojiData.users.filter((u) => u.id !== user.id);
          if (updatedUsers.length === 0) {
            delete msgMap[emoji];
          } else {
            msgMap[emoji] = { count: updatedUsers.length, users: updatedUsers };
          }
        } else {
          msgMap[emoji] = {
            count: currentEmojiData.users.length + 1,
            users: [...currentEmojiData.users, { id: user.id, name: currentUserName }],
          };
        }

        // Broadcast to channel
        if (messageChannelRef.current) {
          messageChannelRef.current.send({
            type: "broadcast",
            event: "message_reaction",
            payload: {
              messageId,
              emoji,
              userId: user.id,
              userName: currentUserName,
              action,
            },
          });
        }

        return { ...prev, [messageId]: msgMap };
      });

      const animId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setFloatingReactions((prev) => [...prev, { id: animId, emoji, x: 0, y: -20 }]);
      setTimeout(() => {
        setFloatingReactions((prev) => prev.filter((r) => r.id !== animId));
      }, 1400);

      setActiveReactionPickerMessageId(null);
    },
    [user]
  );

  // Broadcast typing status
  const broadcastTyping = () => {
    if (!messageChannelRef.current) return;
    messageChannelRef.current.send({ type: "broadcast", event: "typing", payload: { userId: user?.id } });
  };

  const broadcastStopTyping = () => {
    if (!messageChannelRef.current) return;
    messageChannelRef.current.send({ type: "broadcast", event: "stop_typing", payload: { userId: user?.id } });
  };

  const handleMessageInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setNewMessage(e.target.value);
    if (e.target.value.trim()) {
      broadcastTyping();
    } else {
      broadcastStopTyping();
    }
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Notify layout to hide dock nav when chat is open
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (selectedFriend) {
      sessionStorage.setItem("chat-active", "true");
      sessionStorage.setItem("student-chat-active", "true");
    } else {
      sessionStorage.removeItem("chat-active");
      sessionStorage.removeItem("student-chat-active");
    }
    window.dispatchEvent(new CustomEvent("chat-state-change"));
    window.dispatchEvent(new CustomEvent("student-chat-state-change"));
  }, [selectedFriend]);

  // Clean up chat-active flag when component unmounts
  useEffect(() => {
    return () => {
      if (typeof window === "undefined") return;
      sessionStorage.removeItem("chat-active");
      sessionStorage.removeItem("student-chat-active");
      window.dispatchEvent(new CustomEvent("chat-state-change"));
      window.dispatchEvent(new CustomEvent("student-chat-state-change"));
    };
  }, []);

  const handleSendMessage = async () => {
    if (!newMessage.trim() || !conversationId || !user || sendingMessage) return;
    const msgText = newMessage.trim();
    setNewMessage("");
    setSendingMessage(true);
    try {
      const res = await fetch("/api/chat/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: conversationId, message: msgText }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || t("failedToSendMessage"));
        setNewMessage(msgText);
      } else if (data.message) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === data.message.id)) return prev;
          return [...prev, data.message as ChatMessage];
        });
        // Update last message when we send a message
        if (selectedFriend) {
          setFriendLastMessages((prev) => {
            return new Map(prev).set(selectedFriend.id, {
              message: data.message.message,
              time: data.message.created_at,
              unread: 0,
            });
          });
        }
      }
    } catch (error) {
      console.error("Failed to send message:", error);
      toast.error(t("failedToSendMessage"));
      setNewMessage(msgText);
    } finally {
      setSendingMessage(false);
    }
  };

  const handleSendRequest = async (classmateId: string) => {
    try {
      const res = await fetch("/api/classmate-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ receiver_id: classmateId }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success(t("classmateRequestSent"));
        if (data.request?.id) {
          setSentRequestIds((prev) => new Map([...prev, [classmateId, data.request.id]]));
        }
        fetchData();
      } else {
        toast.error(data.error || t("failedToSendRequest"));
      }
    } catch {
      toast.error(t("failedToSendRequest"));
    }
  };

  const handleAcceptRequest = async (requestId: string) => {
    try {
      const res = await fetch(`/api/classmate-requests/${requestId}/accept`, { method: "POST" });
      if (res.ok) {
        toast.success(t("requestAccepted"));
        fetchData();
        window.dispatchEvent(new CustomEvent("friend-request-updated"));
      } else {
        toast.error(t("failedToRespondRequest"));
      }
    } catch {
      toast.error(t("failedToRespondRequest"));
    }
  };

  const handleRejectRequest = async (requestId: string) => {
    try {
      const res = await fetch(`/api/classmate-requests/${requestId}/reject`, { method: "POST" });
      if (res.ok) {
        toast.success(t("requestRejected"));
        fetchData();
        window.dispatchEvent(new CustomEvent("friend-request-updated"));
      } else {
        toast.error(t("failedToRespondRequest"));
      }
    } catch {
      toast.error(t("failedToRespondRequest"));
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    try {
      const res = await fetch(`/api/classmate-requests/${requestId}`, { method: "DELETE" });
      if (res.ok) {
        toast.success(t("requestCancelled"));
        fetchData();
        window.dispatchEvent(new CustomEvent("friend-request-updated"));
      }
    } catch {
      toast.error(t("failedToRespondRequest"));
    }
  };

  const handleToggleVisibility = async () => {
    const newValue = !isPublic;
    setIsPublic(newValue);
    try {
      const res = await fetch("/api/classmate-requests/visibility", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_public: newValue }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed");
      }
      toast.success(t("visibilityUpdated"));
    } catch (error) {
      setIsPublic(!newValue);
      const message = error instanceof Error ? error.message : "Failed";
      toast.error(`${t("failedToUpdateVisibility")}: ${message}`);
    }
  };

  const fetchPublicRooms = useCallback(async () => {
    try {
      const res = await fetch("/api/exam-challenges/join-code", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.publicRooms)) {
        setPublicRooms(data.publicRooms);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const openInviteModal = async () => {
    const isRw = language === "Kinyarwanda" || language === "rw";
    const isFr = language === "French" || language === "fr";
    setShowInviteModal(true);
    setInviteSearchQuery("");
    setCreatedRoomModal(null);
    setModalJoinCode("");
    void fetchPublicRooms();
    if (friends.length === 0) {
      setInviteTab("room");
      toast.warning(
        isRw
          ? "Nta nshuti uragira — kora kode y'icyumba cyangwa ushake inshuti."
          : isFr
          ? "Aucun ami — créez un code de salle ou ajoutez des amis."
          : "No friends yet — create a room code or add classmates."
      );
    } else {
      setInviteTab("friends");
    }
    if (examCategories.length === 0) {
      try {
        const { data, error } = await supabase
          .from("exam_categories")
          .select("id, name")
          .eq("is_published", true)
          .order("name", { ascending: true });
        if (error) {
          console.error("Failed to fetch exam categories:", error);
        }
        const cats = data || [];
        setExamCategories(cats);
        if (cats.length > 0 && !selectedCategory) {
          setSelectedCategory(cats[0].id);
        }
      } catch {
        // ignore
      }
    } else if (examCategories.length > 0 && !selectedCategory) {
      setSelectedCategory(examCategories[0].id);
    }
    if (selectedFriend) {
      setSelectedInvitees(new Set([selectedFriend.id]));
    }
  };

  const handleCreateRoomInModal = async () => {
    const catId = selectedCategory || examCategories[0]?.id;
    const catObj = examCategories.find((c) => c.id === catId) || examCategories[0];
    if (!catId) {
      toast.error(t("selectExamCategory"));
      return;
    }
    setCreatingRoomModal(true);
    try {
      const res = await fetch("/api/exam-challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category_id: catId,
          category_name: catObj?.name || "",
          invite_user_ids: [],
          language: selectedExamLanguage,
          mode: "playroom",
          is_public: modalMakePublic,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.challenge?.id) {
        toast.error(data?.error || t("failedToCreateChallenge"));
        return;
      }
      const code =
        data.room_code ||
        data.challenge?.room_code ||
        `NAVO-${String(data.challenge.id).replace(/-/g, "").slice(0, 8).toUpperCase()}`;
      setCreatedRoomModal({
        id: data.challenge.id,
        roomCode: code,
        categoryId: catId,
        categoryName: catObj?.name || "",
        language: data.challenge.language || selectedExamLanguage,
        isPublic: Boolean(data.challenge.is_public ?? modalMakePublic),
      });
      toast.success(code);
      if (modalMakePublic) void fetchPublicRooms();
    } catch {
      toast.error(t("failedToCreateChallenge"));
    } finally {
      setCreatingRoomModal(false);
    }
  };

  const handleToggleModalPublic = async (nextPublic: boolean) => {
    if (!createdRoomModal || togglingModalPublic) return;
    setTogglingModalPublic(true);
    setCreatedRoomModal((prev) => (prev ? { ...prev, isPublic: nextPublic } : prev));
    try {
      const res = await fetch(`/api/exam-challenges/${createdRoomModal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_public: nextPublic }),
      });
      if (!res.ok) {
        setCreatedRoomModal((prev) => (prev ? { ...prev, isPublic: !nextPublic } : prev));
        toast.error("Could not update room visibility.");
        return;
      }
      void fetchPublicRooms();
    } catch {
      setCreatedRoomModal((prev) => (prev ? { ...prev, isPublic: !nextPublic } : prev));
      toast.error("Could not update room visibility.");
    } finally {
      setTogglingModalPublic(false);
    }
  };

  const handleJoinPublicRoom = async (room: PublicRoomSummary) => {
    setJoiningPublicId(room.id);
    try {
      const res = await fetch("/api/exam-challenges/join-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challenge_id: room.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.challenge?.id) {
        toast.error(data?.error || "Could not join room.");
        void fetchPublicRooms();
        return;
      }
      setShowInviteModal(false);
      navigate("exam", {
        challenge_id: data.challenge.id,
        category_id: data.challenge.category_id || room.category_id || "",
        language: data.challenge.language || room.language || selectedExamLanguage,
        from: "classmates",
      });
    } catch {
      toast.error("Failed to join room.");
    } finally {
      setJoiningPublicId(null);
    }
  };

  const handleJoinRoomInModal = async () => {
    const cleaned = modalJoinCode.trim().toUpperCase();
    if (!cleaned) {
      toast.warning("Enter a room code.");
      return;
    }
    setJoiningModalRoom(true);
    try {
      const res = await fetch("/api/exam-challenges/join-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: cleaned }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.challenge?.id) {
        toast.error(data?.error || "Room not found.");
        return;
      }
      setShowInviteModal(false);
      navigate("exam", {
        challenge_id: data.challenge.id,
        category_id: data.challenge.category_id || "",
        language: data.challenge.language || selectedExamLanguage,
        from: "classmates",
      });
    } catch {
      toast.error("Failed to join room.");
    } finally {
      setJoiningModalRoom(false);
    }
  };

  const handleCreateChallenge = async () => {
    if (!selectedCategory) {
      toast.error(t("selectExamCategory"));
      return;
    }
    if (selectedInvitees.size === 0) {
      toast.warning(t("selectAtLeastOneFriend"));
      return;
    }
    setCreatingChallenge(true);
    try {
      const category = examCategories.find((c) => c.id === selectedCategory);
      const res = await fetch("/api/exam-challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category_id: selectedCategory,
          category_name: category?.name || "",
          invite_user_ids: Array.from(selectedInvitees),
          language: selectedExamLanguage,
        }),
      });
      const data = await res.json();
      if (res.ok && data.challenge?.id) {
        toast.success(t("challengeCreated") || "Group exam created!");
        setShowInviteModal(false);
        const catId = selectedCategory;
        const examLang = data.challenge?.language || selectedExamLanguage;
        setSelectedCategory("");
        setSelectedInvitees(new Set());
        navigate("exam", {
          challenge_id: data.challenge.id,
          category_id: catId,
          language: examLang,
          from: "classmates",
        });
      } else {
        toast.error(data.error || t("failedToCreateChallenge"));
      }
    } catch {
      toast.error(t("failedToCreateChallenge"));
    } finally {
      setCreatingChallenge(false);
    }
  };

  const pendingReceivedRequests = requests.filter((r) => r.direction === "received");
  const pendingSentRequests = requests.filter((r) => r.direction === "sent");

  const filteredFriends = getSortedFriends(
    friends.filter((f) => {
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase();
      return (
        f.full_name?.toLowerCase().includes(q) ||
        f.username?.toLowerCase().includes(q)
      );
    })
  );

  const filteredClassmates = getSortedFriends(
    classmates.filter((c) => {
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase();
      return (
        c.full_name?.toLowerCase().includes(q) ||
        c.username?.toLowerCase().includes(q)
      );
    })
  );

  const hasFriends = friends.length > 0;
  const hasPendingRequests = pendingReceivedRequests.length > 0 || pendingSentRequests.length > 0;
  const showFriendsTab = Boolean(adminFriend) || hasFriends || hasPendingRequests;
  const adminMatchesSearch =
    Boolean(adminFriend) &&
    (!searchQuery ||
      (adminFriend?.full_name || "Navo's Admin").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (adminFriend?.username || "admin").toLowerCase().includes(searchQuery.toLowerCase()));

  if (loading) return <ClassmatesViewSkeleton />;

  const getAvatarUrl = (profile?: FriendProfile | null) => {
    if (!profile) return undefined;
    return getDisplayAvatarUrl(profile.avatar_url, profile.id, user?.id, user?.user_metadata?.role);
  };

  const getInitials = (profile?: FriendProfile | null) => {
    if (!profile) return "?";
    const name = profile.full_name || profile.username || "?";
    return name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);
  };

  const ProfileAvatar = ({ profile, size = "h-10 w-10" }: { profile?: FriendProfile | null; size?: string }) => {
    if (!profile) return <div className={`${size} rounded-full bg-muted animate-pulse`} />;
    const url = getAvatarUrl(profile);

    if (url) {
      return (
        <button
          onClick={() => setPictureViewer({ url, name: profile.full_name || profile.username || "" })}
          className="rounded-full overflow-hidden hover:ring-2 hover:ring-primary/40 transition-all"
          title={t("viewProfilePicture")}
        >
          <Avatar className={size}>
            <AvatarImage src={url} alt={profile.full_name || ""} />
            <AvatarFallback className={`bg-primary/10 text-primary font-bold text-xs ${size}`}>{getInitials(profile)}</AvatarFallback>
          </Avatar>
        </button>
      );
    }
    return (
      <Avatar className={size}>
        <AvatarFallback className={`bg-primary/10 text-primary font-bold text-xs ${size}`}>{getInitials(profile)}</AvatarFallback>
      </Avatar>
    );
  };

  return (
    <div
      className={`flex w-full overflow-hidden bg-background ${
        selectedFriend
          ? "h-[calc(100dvh-5.75rem-env(safe-area-inset-bottom,0px))] sm:h-[calc(100dvh-6.625rem)]"
          : "h-[calc(100dvh-9.75rem-env(safe-area-inset-bottom,0px))] sm:h-[calc(100dvh-11.25rem)]"
      }`}
    >
      {/* Left Sidebar */}
      <div className={`${selectedFriend || showRequestsPanel ? 'hidden sm:flex' : 'flex'} w-full sm:w-96 md:w-[400px] border-r flex-col bg-background h-full min-h-0`}>
        {/* Tab Switcher + Visibility */}
        <div className="px-3 py-2 border-b space-y-2">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <button
                onClick={() => navigate("back", { fallback: "home" })}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0"
                title={t("back") || t("backToHome") || "Back"}
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="flex gap-1 bg-muted rounded-xl p-1 overflow-x-auto no-scrollbar max-w-full">
              {showFriendsTab && (
                <button
                  onClick={() => setActiveTab("friends")}
                  className={`whitespace-nowrap px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors shrink-0 ${
                    activeTab === "friends" ? "bg-background text-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("friends")}
                  {pendingReceivedRequests.length > 0 && (
                    <span className="ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold tabular-nums">
                      {pendingReceivedRequests.length}
                    </span>
                  )}
                </button>
              )}
              <button
                onClick={() => setActiveTab("classmates")}
                className={`whitespace-nowrap px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors shrink-0 ${
                  activeTab === "classmates" ? "bg-background text-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("classmatesList")}
              </button>
              {groupExamEnabled && pendingExamInvites > 0 && (
              <button
                onClick={() => {
                  setShowRequestsPanel(false);
                  setActiveTab("invitations");
                }}
                className={`whitespace-nowrap px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors shrink-0 ${
                  activeTab === "invitations" ? "bg-background text-foreground shadow-sm font-semibold" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("examInvitations") || "Exam Invitations"}
                <span className="ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold animate-pulse">
                  {pendingExamInvites > 99 ? "99+" : pendingExamInvites}
                </span>
              </button>
              )}
              </div>
            </div>
            <button
              onClick={handleToggleVisibility}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground shrink-0"
              title={isPublic ? t("youArePublic") : t("youArePrivate")}
            >
              {isPublic ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === "friends"
                  ? t("searchFriends")
                  : activeTab === "invitations"
                  ? (t("searchExams") || "Shakisha mu butumire bw'ibizamini...")
                  : t("searchClassmates")
              }
              className="w-full rounded-lg border bg-background pl-8 pr-3 py-2 text-sm outline-none focus:border-primary"
            />
          </div>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden">
          {activeTab === "friends" ? (
            <>
              {/* Invite to Group Exam button (available outside chat) */}
              {friends.length > 0 && groupExamEnabled && (
                <button
                  onClick={() => {
                    setSelectedInvitees(new Set());
                    openInviteModal();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 border-b bg-primary/5 hover:bg-primary/10 transition-colors text-left"
                >
                  <Trophy className="h-4 w-4 text-primary shrink-0" />
                  <span className="text-sm font-medium text-primary">{t("inviteToGroupExam")}</span>
                </button>
              )}

              {/* Compact trigger to open Friend Requests on mobile or when viewing a chat on desktop */}
              {pendingReceivedRequests.length > 0 && (
                <button
                  onClick={() => {
                    setSelectedFriend(null);
                    setConversationId(null);
                    setMessages([]);
                    setChallenges([]);
                    setShowRequestsPanel(true);
                  }}
                  className={`${
                    selectedFriend ? "flex" : "flex sm:hidden"
                  } w-full items-center justify-between gap-3 px-3 py-2.5 border-b border-indigo-200/70 dark:border-indigo-500/20 bg-indigo-50/80 dark:bg-indigo-950/35 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/55 transition-colors text-left`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-indigo-500/15 dark:bg-indigo-400/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                      <UserPlus className="h-4 w-4" />
                    </div>
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {t("pendingRequests")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-bold tabular-nums">
                      {pendingReceivedRequests.length}
                    </span>
                    <ChevronRight className="h-4 w-4 text-indigo-600 dark:text-indigo-300" />
                  </div>
                </button>
              )}

              {/* Sent Requests */}
              {pendingSentRequests.length > 0 && (
                <div className="border-b px-2 py-2 space-y-1">
                  <span className="text-[11px] font-semibold text-muted-foreground tracking-wide px-2 py-1 block">
                    {t("requestSent")} ({pendingSentRequests.length})
                  </span>
                  {pendingSentRequests.map((req) => (
                    <div key={req.id} className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-muted/50 transition-colors">
                      <ProfileAvatar profile={req.other_user} size="h-9 w-9" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium leading-snug break-words">
                          {req.other_user.full_name || req.other_user.username || t("student")}
                        </p>
                        {req.other_user.username?.trim() && (
                          <p className="text-xs text-muted-foreground break-words">@{req.other_user.username.trim()}</p>
                        )}
                      </div>
                      <button
                        onClick={() => handleCancelRequest(req.id)}
                        className="group/btn inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-500/10 h-8 px-2 transition-all duration-200 shrink-0"
                        title={t("cancelRequest")}
                      >
                        <X className="h-3.5 w-3.5 shrink-0" />
                        <span className="max-w-0 overflow-hidden opacity-0 group-hover/btn:max-w-[140px] group-hover/btn:opacity-100 group-hover/btn:ml-1.5 transition-all duration-200 whitespace-nowrap text-xs font-medium">
                          {t("cancelRequest")}
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Pinned Universal Admin Friend Card (Solid Non-Transparent) */}
              {adminFriend && adminMatchesSearch && (
                <div className="p-2 pb-1">
                  <button
                    type="button"
                    onClick={() => openChat(adminFriend)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border transition-colors text-left cursor-pointer ${
                      selectedFriend?.id === adminFriend.id
                        ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                        : "bg-white dark:bg-[#111318] border-indigo-200 dark:border-indigo-800 hover:bg-zinc-50 dark:hover:bg-[#181B22]"
                    }`}
                  >
                    <div className="relative shrink-0">
                      <ProfileAvatar profile={adminFriend} size="h-10 w-10" />
                      <span className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full bg-indigo-600 text-white border-2 border-white dark:border-[#111318] flex items-center justify-center">
                        <ShieldCheck className="h-2.5 w-2.5" />
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-sm font-bold leading-snug truncate ${
                            selectedFriend?.id === adminFriend.id
                              ? "text-white"
                              : "text-zinc-900 dark:text-zinc-100"
                          }`}
                        >
                          {adminFriend.full_name || "Navo's Admin"}
                        </p>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                            selectedFriend?.id === adminFriend.id
                              ? "bg-white text-indigo-700"
                              : "bg-indigo-600 text-white"
                          }`}
                        >
                          Admin
                        </span>
                      </div>
                      <p
                        className={`text-xs truncate mt-0.5 ${
                          selectedFriend?.id === adminFriend.id
                            ? "text-indigo-100"
                            : "text-zinc-500 dark:text-zinc-400"
                        }`}
                      >
                        {friendLastMessages.get(adminFriend.id)?.message ||
                          (language === "Kinyarwanda" || language === "rw"
                            ? "Baza cyangwa utange ikibazo"
                            : language === "French" || language === "fr"
                            ? "Poser une question ou signaler"
                            : "Ask a question or report an issue")}
                      </p>
                    </div>
                  </button>
                </div>
              )}

              {/* Friends List */}
              {filteredFriends.length === 0 && !adminMatchesSearch ? (
                <div className="text-center py-10 px-5">
                  <div className="h-12 w-12 rounded-2xl bg-muted/70 text-muted-foreground flex items-center justify-center mx-auto mb-3">
                    <Users className="h-6 w-6 opacity-70" />
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed">{t("noFriendsYet")}</p>
                  {!searchQuery && friends.length === 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setActiveTab("classmates")}
                      className="mt-4 rounded-xl text-xs font-medium gap-1.5"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>{t("classmatesList")}</span>
                    </Button>
                  )}
                </div>
              ) : filteredFriends.length > 0 ? (
                <div className="p-2 space-y-1">
                  {filteredFriends.map((friend) => {
                    const lastMessageData = friendLastMessages.get(friend.id);
                    const cleanUsername = friend.username?.trim();
                    return (
                      <button
                        key={friend.id}
                        onClick={() => openChat(friend)}
                        className={`w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl border transition-colors text-left ${
                          selectedFriend?.id === friend.id
                            ? "bg-primary/10 border-primary/20 shadow-xs"
                            : "border-transparent hover:bg-muted/60"
                        }`}
                      >
                        <div className="relative shrink-0">
                          <ProfileAvatar profile={friend} size="h-10 w-10" />
                          {isOnline(friend.last_seen) && (
                            <div className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-green-500 border-2 border-background" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium leading-snug break-words">
                              {friend.full_name || cleanUsername || t("student")}
                            </p>
                            {lastMessageData?.time && (
                              <span className="text-[10px] text-muted-foreground shrink-0 mt-0.5 tabular-nums">
                                {new Date(lastMessageData.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <p className="text-xs text-muted-foreground truncate flex-1">
                              {lastMessageData?.message || (isOnline(friend.last_seen) ? t("online") : (formatLastSeen(friend.last_seen) || (cleanUsername ? `@${cleanUsername}` : "")))}
                            </p>
                            {lastMessageData?.unread && lastMessageData.unread > 0 && (
                              <span className="ml-2 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[10px] font-bold px-1 shrink-0 tabular-nums">
                                {lastMessageData.unread > 9 ? "9+" : lastMessageData.unread}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </>
          ) : activeTab === "invitations" ? (
            <ExamInvitationsContent 
              user={user} 
              supabase={supabase} 
              t={t} 
              navigate={navigate} 
              searchQuery={searchQuery}
              onPendingCountChange={setPendingExamInvites} 
              onOpenCreateExam={() => {
                setSelectedInvitees(new Set());
                openInviteModal();
              }}
            />
          ) : (
            <>
              {filteredClassmates.length === 0 ? (
                <div className="text-center py-8 px-4">
                  <Users className="h-8 w-8 text-muted-foreground mx-auto mb-2 opacity-50" />
                  <p className="text-sm text-muted-foreground">{t("noClassmatesFound")}</p>
                </div>
              ) : (
                filteredClassmates.map((classmate) => (
                  <div
                    key={classmate.id}
                    className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/50 transition-colors"
                  >
                    <div className="relative shrink-0">
                      <ProfileAvatar profile={classmate} size="h-10 w-10" />
                      {isOnline(classmate.last_seen) && (
                        <div className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-green-500 border-2 border-background" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium leading-snug break-words text-foreground">
                        {classmate.full_name || classmate.username}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {isOnline(classmate.last_seen)
                          ? t("online")
                          : (formatLastSeen(classmate.last_seen) || (classmate.username?.trim() ? `@${classmate.username.trim()}` : ""))}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(() => {
                        const receivedReq = pendingReceivedRequests.find((r) => r.other_user.id === classmate.id);
                        const sentReqId = sentRequestIds.get(classmate.id);

                        if (receivedReq) {
                          return (
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                size="sm"
                                variant="default"
                                onClick={() => handleAcceptRequest(receivedReq.id)}
                                className="group/btn text-xs h-8 px-2.5 rounded-full bg-green-600 hover:bg-green-700 text-white transition-all duration-200"
                                title={t("accept") || "Accept"}
                              >
                                <Check className="h-3.5 w-3.5 shrink-0" />
                                <span className="max-w-0 overflow-hidden opacity-0 group-hover/btn:max-w-[120px] group-hover/btn:opacity-100 group-hover/btn:ml-1.5 transition-all duration-200 whitespace-nowrap">
                                  {t("accept") || "Accept"}
                                </span>
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleRejectRequest(receivedReq.id)}
                                className="group/btn text-xs h-8 px-2 rounded-full text-destructive hover:bg-destructive/10 transition-all duration-200"
                                title={t("deny") || "Reject"}
                              >
                                <X className="h-3.5 w-3.5 shrink-0" />
                                <span className="max-w-0 overflow-hidden opacity-0 group-hover/btn:max-w-[120px] group-hover/btn:opacity-100 group-hover/btn:ml-1.5 transition-all duration-200 whitespace-nowrap">
                                  {t("deny") || "Reject"}
                                </span>
                              </Button>
                            </div>
                          );
                        }

                        if (sentReqId) {
                          return (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleCancelRequest(sentReqId)}
                              className="group/btn text-xs h-8 px-2.5 rounded-full text-muted-foreground hover:text-red-600 hover:bg-red-500/10 shrink-0 transition-all duration-200"
                              title={t("cancelRequest")}
                            >
                              <X className="h-3.5 w-3.5 shrink-0" />
                              <span className="max-w-0 overflow-hidden opacity-0 group-hover/btn:max-w-[160px] group-hover/btn:opacity-100 group-hover/btn:ml-1.5 transition-all duration-200 whitespace-nowrap">
                                {t("cancelRequest")}
                              </span>
                            </Button>
                          );
                        }

                        return (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleSendRequest(classmate.id)}
                            className="group/btn text-xs h-8 px-2.5 rounded-full shrink-0 transition-all duration-200"
                            title={t("addClassmate")}
                          >
                            <UserPlus className="h-3.5 w-3.5 shrink-0" />
                            <span className="max-w-0 overflow-hidden opacity-0 group-hover/btn:max-w-[160px] group-hover/btn:opacity-100 group-hover/btn:ml-1.5 transition-all duration-200 whitespace-nowrap">
                              {t("addClassmate")}
                            </span>
                          </Button>
                        );
                      })()}
                    </div>
                  </div>
                ))
              )}
            </>
          )}
        </div>
      </div>

      {/* Right Panel — Chat & Friend Requests */}
      <div className={`${selectedFriend || showRequestsPanel ? 'flex' : 'hidden sm:flex'} flex-1 flex-col bg-background h-full min-h-0 overflow-hidden`}>
        {!selectedFriend ? (
          pendingReceivedRequests.length > 0 ? (
            <div className="flex-1 flex flex-col overflow-y-auto bg-gradient-to-br from-indigo-50/95 via-sky-50/70 to-slate-100 dark:from-[#0e192d] dark:via-[#12203b] dark:to-[#0b1323]">
              {/* Mobile Top Bar for Friend Requests */}
              <div className="sm:hidden sticky top-0 z-10 flex items-center gap-2.5 px-4 py-3 border-b border-indigo-200/70 dark:border-indigo-400/20 bg-white/80 dark:bg-[#0e192d]/90 backdrop-blur-md">
                <button
                  onClick={() => setShowRequestsPanel(false)}
                  className="p-1.5 rounded-lg hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 text-slate-700 dark:text-slate-200 transition-colors"
                  title={t("back") || "Back"}
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-50 truncate">
                  {t("pendingRequests")}
                </span>
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-xs font-bold tabular-nums">
                  {pendingReceivedRequests.length}
                </span>
              </div>

              <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8">
                <div className="w-full max-w-xl">
                  {/* Section Header */}
                  <div className="flex items-center justify-between gap-4 mb-5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-11 w-11 rounded-2xl bg-indigo-500/15 dark:bg-indigo-400/15 border border-indigo-500/25 dark:border-indigo-400/30 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                        <UserPlus className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5">
                          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 truncate">
                            {t("pendingRequests")}
                          </h2>
                          <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-rose-500 text-white text-xs font-bold tabular-nums shadow-xs shrink-0">
                            {pendingReceivedRequests.length}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300/80 mt-0.5 truncate">
                          {t("wantsToBeYourFriend")}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Request Cards */}
                  <div className="space-y-3">
                    {pendingReceivedRequests.map((req) => {
                      const cleanUsername = req.other_user.username?.trim();
                      const reqTime = formatLastSeen(req.created_at);
                      const senderOnline = isOnline(req.other_user.last_seen);
                      return (
                        <div
                          key={req.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 rounded-2xl border border-indigo-200/80 dark:border-indigo-400/20 bg-white/95 dark:bg-[#192846]/95 hover:border-indigo-400 dark:hover:border-indigo-400/45 p-4 shadow-sm dark:shadow-lg dark:shadow-black/25 transition-all duration-200"
                        >
                          <div className="flex items-center gap-3.5 min-w-0 flex-1">
                            <div className="relative shrink-0">
                              <ProfileAvatar profile={req.other_user} size="h-12 w-12" />
                              {senderOnline && (
                                <div className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-emerald-500 border-2 border-white dark:border-[#192846]" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm sm:text-base font-semibold leading-snug break-words text-slate-900 dark:text-slate-50">
                                {req.other_user.full_name || cleanUsername || t("student")}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-300/75 mt-0.5">
                                {cleanUsername ? (
                                  <span>@{cleanUsername}</span>
                                ) : (
                                  <span>{t("wantsToBeYourFriend")}</span>
                                )}
                                {reqTime && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{reqTime}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 sm:pl-2">
                            <Button
                              size="sm"
                              onClick={() => handleAcceptRequest(req.id)}
                              className="h-10 sm:h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-xs transition-colors flex-1 sm:flex-initial gap-1.5 whitespace-nowrap shrink-0"
                            >
                              <Check className="h-4 w-4 shrink-0" />
                              <span>{t("accept") || "Accept"}</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleRejectRequest(req.id)}
                              className="h-10 sm:h-9 px-4 rounded-xl border-rose-300/80 dark:border-rose-400/30 bg-rose-50/80 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 font-semibold text-xs transition-colors flex-1 sm:flex-initial gap-1.5 whitespace-nowrap shrink-0"
                            >
                              <X className="h-4 w-4 shrink-0" />
                              <span>{t("deny") || "Reject"}</span>
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          ) : activeTab === "invitations" ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 max-w-md mx-auto text-center text-muted-foreground">
              <div className="h-16 w-16 rounded-3xl bg-primary/10 text-primary flex items-center justify-center mb-4 shadow-sm ring-1 ring-primary/20">
                <Trophy className="h-8 w-8" />
              </div>
              <h3 className="text-lg font-bold text-foreground mb-1.5">
                {t("examInvitations") || "Exam Invitations"}
              </h3>
              <p className="text-xs text-muted-foreground mb-6 leading-relaxed">
                {t("examInvitationsDesc") || "Set up a group exam and invite your classmates to compete together in real-time."}
              </p>

              <div className="grid grid-cols-2 gap-3 w-full mb-6 text-left">
                <div className="p-3 rounded-xl border bg-card/60">
                  <div className="flex items-center gap-1.5 font-bold text-xs text-foreground mb-1">
                    <Clock className="h-3.5 w-3.5 text-amber-500" />
                    <span>{t("thirtySeconds") || "30 Seconds"}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-tight">
                    {t("invitationsLast30Seconds") || "Invitations last only 30 seconds for classmates to accept."}
                  </p>
                </div>

                <div className="p-3 rounded-xl border bg-card/60">
                  <div className="flex items-center gap-1.5 font-bold text-xs text-foreground mb-1">
                    <Trophy className="h-3.5 w-3.5 text-emerald-500" />
                    <span>{t("realTimeScores") || "Real-Time Scores"}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-tight">
                    {t("realTimeScoresDesc") || "See live comparative rankings and scores as classmates start and complete."}
                  </p>
                </div>
              </div>

              <Button
                onClick={() => {
                  setSelectedInvitees(new Set());
                  openInviteModal();
                }}
                className="gap-2 rounded-xl text-xs font-bold shadow-md px-5 h-9"
              >
                <Trophy className="h-4 w-4" />
                <span>{t("prepareNewGroupExam") || "Prepare New Group Exam"}</span>
              </Button>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground p-6 text-center">
              <MessageCircle className="h-12 w-12 mb-3 opacity-30" />
              <p className="text-sm">{t("selectFriendToChat")}</p>
            </div>
          )
        ) : (
          <>
            {/* Chat Header */}
            <div className="sticky top-0 z-10 shrink-0 border-b px-4 py-3 flex items-center gap-3 bg-background max-h-[60px]">
              <button
                onClick={() => {
                  setSelectedFriend(null);
                  setConversationId(null);
                  setMessages([]);
                  setChallenges([]);
                }}
                className="rounded-lg p-1.5 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                title={t("back") || "Close chat"}
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <ProfileAvatar profile={selectedFriend} size="h-10 w-10" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-bold text-sm truncate">
                    {selectedFriend.is_admin_friend
                      ? selectedFriend.full_name || "Navo's Admin"
                      : selectedFriend.full_name || selectedFriend.username}
                  </h2>
                  {selectedFriend.is_admin_friend && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-600 text-white shrink-0">
                      Admin
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {isFriendTyping
                    ? t("typing")
                    : selectedFriend.is_admin_friend
                    ? (language === "Kinyarwanda" || language === "rw"
                        ? "Baza cyangwa utange ikibazo"
                        : language === "French" || language === "fr"
                        ? "Support direct Admin"
                        : "Direct Admin Support")
                    : isOnline(selectedFriend.last_seen)
                    ? t("online")
                    : (formatLastSeen(selectedFriend.last_seen) || (selectedFriend.username ? `@${selectedFriend.username}` : ""))}
                </p>
              </div>
            </div>

            {/* Group Exam Chat Invitations */}
            {groupExamEnabled && !selectedFriend.is_admin_friend && challenges.length > 0 && (
              <div className="px-4 pt-2.5">
                {challenges.map((ch) => (
                  <ChatExamInviteBanner
                    key={ch.id}
                    challenge={ch}
                    currentUserId={user?.id || ""}
                    selectedFriend={selectedFriend}
                    onRespond={handleChatRespondToInvitation}
                    navigate={navigate}
                    t={t}
                  />
                ))}
              </div>
            )}

            {/* Messages */}
            <div ref={scrollRef} className="relative flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-3">
              {/* Floating Reaction Animation Burst */}
              {floatingReactions.length > 0 && (
                <div className="pointer-events-none absolute inset-x-0 bottom-16 z-30 flex justify-center items-center">
                  {floatingReactions.map((item) => (
                    <span
                      key={item.id}
                      className="absolute text-2xl animate-in fade-in zoom-in-50 slide-out-to-top-12 duration-1000 fill-mode-forwards"
                      style={{
                        transform: `translate(${item.x}px, ${item.y}px)`,
                      }}
                    >
                      {item.emoji}
                    </span>
                  ))}
                </div>
              )}

              {loadingChat ? (
                <ChatMessageBubblesSkeleton count={5} />
              ) : messages.filter((msg) => !(msg.message?.startsWith("🏆 ") && msg.message?.includes("exam together"))).length === 0 ? (
                <p className="text-center text-sm text-muted-foreground py-8">{t("noMessagesYet")}</p>
              ) : (
                messages
                  .filter((msg) => !(msg.message?.startsWith("🏆 ") && msg.message?.includes("exam together")))
                  .map((msg) => {
                  const isOwn = msg.sender_id === user?.id;
                  const reactionsOnMsg = messageReactions[msg.id] || {};
                  const hasReactions = Object.keys(reactionsOnMsg).length > 0;
                  const isPickerOpen = activeReactionPickerMessageId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className={`group relative flex flex-col ${
                        isOwn ? "items-end self-end ml-auto" : "items-start self-start mr-auto"
                      } max-w-[84%] sm:max-w-[78%]`}
                    >
                      {/* Reaction Picker Popover */}
                      {isPickerOpen && (
                        <div
                          className={`absolute -top-10 z-20 flex items-center gap-1 px-1.5 py-1 bg-card/95 backdrop-blur-md border border-border rounded-full shadow-lg transition-all animate-in fade-in zoom-in-90 duration-150 ${
                            isOwn ? "right-0" : "left-0"
                          }`}
                        >
                          {REACTION_EMOJIS.map((emoji) => {
                            const hasThisReaction = (reactionsOnMsg[emoji]?.users || []).some(
                              (u) => u.id === user?.id
                            );
                            return (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => handleToggleReaction(msg.id, emoji)}
                                className={`flex items-center justify-center h-7 w-7 rounded-full text-sm hover:scale-125 active:scale-100 transition-all ${
                                  hasThisReaction ? "bg-primary/20 ring-1 ring-primary/40" : "hover:bg-muted"
                                }`}
                              >
                                {emoji}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Bubble with Quick Reaction Button */}
                      <div className={`relative flex items-center gap-1.5 ${isOwn ? "flex-row-reverse" : "flex-row"}`}>
                        <div
                          className={`rounded-2xl px-3.5 py-2 text-sm shadow-xs transition-all ${
                            isOwn
                              ? "bg-primary text-primary-foreground rounded-br-xs"
                              : "bg-muted text-foreground rounded-bl-xs"
                          }`}
                        >
                          <p className="leading-relaxed break-words">{msg.message}</p>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setActiveReactionPickerMessageId((prev) => (prev === msg.id ? null : msg.id))
                          }
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-all"
                          title="React"
                        >
                          <Smile className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {/* Reaction Badges */}
                      {hasReactions && (
                        <div className={`flex flex-wrap gap-1 mt-1 ${isOwn ? "justify-end" : "justify-start"}`}>
                          {Object.entries(reactionsOnMsg).map(([emoji, data]) => {
                            if (!data || data.count <= 0) return null;
                            const hasUserReacted = data.users.some((u) => u.id === user?.id);
                            const userNames = data.users.map((u) => u.name).join(", ");
                            return (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => handleToggleReaction(msg.id, emoji)}
                                title={userNames}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs transition-all active:scale-95 border ${
                                  hasUserReacted
                                    ? "bg-primary/15 border-primary/40 text-primary font-medium"
                                    : "bg-muted/70 hover:bg-muted border-border/40 text-muted-foreground"
                                }`}
                              >
                                <span>{emoji}</span>
                                <span className="text-[10px] font-semibold">{data.count}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Timestamp & Ticks */}
                      <div className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                        <span>
                          {new Date(msg.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {isOwn && <MessageTicks msg={msg} />}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Typing indicator */}
            {isFriendTyping && (
              <div className="px-4 pb-1 text-xs text-muted-foreground italic">
                {selectedFriend.full_name || selectedFriend.username} {t("isTyping")}
              </div>
            )}

            {/* Message Input */}
            <div className="shrink-0 border-t bg-background px-3 pt-2 pb-2.5 sm:pb-3 flex items-center gap-2">
              {groupExamEnabled && !selectedFriend.is_admin_friend && (
              <button
                onClick={openInviteModal}
                title={t("inviteToGroupExam")}
                className="rounded-xl p-2.5 text-muted-foreground hover:text-primary hover:bg-muted transition-colors shrink-0"
              >
                <Trophy className="h-5 w-5" />
              </button>
              )}
              <input
                type="text"
                value={newMessage}
                onChange={handleMessageInputChange}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSendMessage();
                  else if (e.key === "Backspace" && !newMessage) broadcastStopTyping();
                }}
                placeholder={t("typeMessage")}
                className="flex-1 rounded-xl border bg-background px-4 py-2.5 text-sm outline-none focus:border-primary"
              />
              <button
                onClick={() => {
                  broadcastStopTyping();
                  handleSendMessage();
                }}
                disabled={sendingMessage || !newMessage.trim()}
                className="rounded-xl bg-primary p-2.5 text-primary-foreground disabled:opacity-50"
              >
                {sendingMessage ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Invite / Room Group Exam Modal */}
      {groupExamEnabled && (
      <Dialog open={showInviteModal} onOpenChange={setShowInviteModal}>
        <DialogContent className="max-w-md">
          {(() => {
            const isRw = language === "Kinyarwanda" || language === "rw";
            const isFr = language === "French" || language === "fr";
            const friendsLabel = isRw ? "Inshuti" : isFr ? "Amis" : t("friends") || "Friends";
            const roomLabel = isRw ? "Icyumba" : isFr ? "Salle" : "Room";

            return (
              <>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-base">
                    <Trophy className="h-4 w-4 text-primary shrink-0" />
                    <span>{t("inviteToGroupExam")}</span>
                  </DialogTitle>
                </DialogHeader>

                <div className="space-y-4 py-1 max-h-[65vh] overflow-y-auto">
                  {/* Category */}
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                      {t("selectExamCategory")}
                    </label>
                    {examCategories.length === 1 ? (
                      <div className="px-3 py-2 rounded-lg border border-border bg-muted/30 text-sm font-medium">
                        {examCategories[0].name}
                      </div>
                    ) : (
                      <select
                        value={selectedCategory}
                        onChange={(e) => setSelectedCategory(e.target.value)}
                        className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                      >
                        <option value="">—</option>
                        {examCategories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Exam Language */}
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1.5">
                      <Globe className="h-3.5 w-3.5 text-primary" />
                      <span>
                        {isRw ? "Ururimi" : isFr ? "Langue" : "Language"}
                      </span>
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        { value: "Kinyarwanda", label: "Kinyarwanda", flag: "🇷🇼" },
                        { value: "English", label: "English", flag: "🇬🇧" },
                        { value: "French", label: "Français", flag: "🇫🇷" },
                      ] as const).map((opt) => {
                        const isSelected = selectedExamLanguage === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setSelectedExamLanguage(opt.value)}
                            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                              isSelected
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-background text-foreground border-border hover:bg-muted/50"
                            }`}
                          >
                            <span aria-hidden="true">{opt.flag}</span>
                            <span className="truncate">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Segmented Tabs: Friends | Room */}
                  <div className="flex items-center gap-1 p-1 rounded-xl border border-border/70 bg-muted/40">
                    <button
                      type="button"
                      onClick={() => {
                        setInviteTab("friends");
                        if (friends.length === 0) {
                          toast.warning(
                            isRw
                              ? "Nta nshuti uragira — kora kode y'icyumba cyangwa ushake inshuti."
                              : isFr
                              ? "Aucun ami — créez un code de salle ou ajoutez des amis."
                              : "No friends yet — create a room code or add classmates."
                          );
                        }
                      }}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        inviteTab === "friends"
                          ? "bg-background text-foreground shadow-xs border border-border/60"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Users className="h-3.5 w-3.5" />
                      <span>{friendsLabel}</span>
                      {friends.length > 0 && (
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          ({friends.length})
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInviteTab("room");
                        void fetchPublicRooms();
                      }}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        inviteTab === "room"
                          ? "bg-background text-foreground shadow-xs border border-border/60"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>{roomLabel}</span>
                    </button>
                  </div>

                  {inviteTab === "room" ? (
                    <div className="space-y-3">
                      {createdRoomModal ? (
                        <div className="space-y-2">
                          <RoomCodeShare
                            roomCode={createdRoomModal.roomCode}
                            shareUrl={`${getPublicShareOrigin()}/dashboard#exam?challenge_id=${encodeURIComponent(
                              createdRoomModal.id
                            )}&category_id=${encodeURIComponent(
                              createdRoomModal.categoryId
                            )}&language=${encodeURIComponent(createdRoomModal.language)}`}
                            categoryName={createdRoomModal.categoryName}
                            examLanguage={createdRoomModal.language}
                            isPublic={createdRoomModal.isPublic}
                            togglingPublic={togglingModalPublic}
                            onTogglePublic={(next) => void handleToggleModalPublic(next)}
                            onEnterRoom={() => {
                              setShowInviteModal(false);
                              navigate("exam", {
                                challenge_id: createdRoomModal.id,
                                category_id: createdRoomModal.categoryId,
                                language: createdRoomModal.language,
                                from: "classmates",
                              });
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => void handleCreateRoomInModal()}
                            disabled={creatingRoomModal}
                            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>{isRw ? "Kora indi kode" : isFr ? "Nouveau code" : "New code"}</span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/50 px-3 py-2">
                            <div className="flex items-center gap-2 text-xs font-medium text-foreground min-w-0">
                              {modalMakePublic ? (
                                <Globe className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                              ) : (
                                <Lock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              )}
                              <span className="truncate">
                                {modalMakePublic
                                  ? isRw
                                    ? "Rusange · Buri wese yinjira"
                                    : isFr
                                    ? "Public · Ouvert à tous"
                                    : "Public · Open to all"
                                  : isRw
                                  ? "Ibanga · Bisaba kode"
                                  : isFr
                                  ? "Privé · Code requis"
                                  : "Private · Code only"}
                              </span>
                            </div>
                            <Switch
                              checked={modalMakePublic}
                              onCheckedChange={setModalMakePublic}
                              aria-label="Make room public"
                            />
                          </div>
                          <Button
                            type="button"
                            onClick={() => void handleCreateRoomInModal()}
                            disabled={creatingRoomModal || examCategories.length === 0}
                            className="w-full h-10 rounded-xl text-xs font-semibold"
                          >
                            {creatingRoomModal ? (
                              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                            ) : (
                              <KeyRound className="h-4 w-4 mr-2" />
                            )}
                            <span>
                              {isRw ? "Kora Kode y'Icyumba" : isFr ? "Créer un code" : "Create Room Code"}
                            </span>
                          </Button>
                        </div>
                      )}

                      <div className="pt-2 border-t border-border/50 space-y-2">
                        <label className="text-xs font-medium text-muted-foreground block">
                          {isRw ? "Injira ukoresheje Kode" : isFr ? "Rejoindre par code" : "Join Room"}
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={modalJoinCode}
                            onChange={(e) => setModalJoinCode(e.target.value.toUpperCase())}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void handleJoinRoomInModal();
                              }
                            }}
                            placeholder="NAVO-A1B2C3D4"
                            className="flex-1 rounded-lg border bg-background px-3 py-2 text-xs font-mono uppercase outline-none focus:border-primary"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={joiningModalRoom || !modalJoinCode.trim()}
                            onClick={() => void handleJoinRoomInModal()}
                            className="h-9 px-3 text-xs font-semibold shrink-0"
                          >
                            {joiningModalRoom ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : isRw ? (
                              "Injira"
                            ) : isFr ? (
                              "Rejoindre"
                            ) : (
                              "Join"
                            )}
                          </Button>
                        </div>
                      </div>

                      <PublicRoomsList
                        rooms={publicRooms}
                        joiningRoomId={joiningPublicId}
                        onJoin={(room) => void handleJoinPublicRoom(room)}
                        className="pt-2 border-t border-border/50"
                      />
                    </div>
                  ) : friends.length === 0 ? (
                    <div className="py-6 text-center space-y-3 rounded-xl border border-border/60 bg-muted/20">
                      <p className="text-xs font-medium text-muted-foreground">
                        {isRw ? "Nta nshuti uragira" : isFr ? "Aucun ami" : "No friends yet"}
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setShowInviteModal(false);
                          setActiveTab("classmates");
                          setSelectedFriend(null);
                          setShowRequestsPanel(false);
                        }}
                        className="rounded-xl h-9 px-4 text-xs font-semibold"
                      >
                        <Users className="h-3.5 w-3.5 mr-1.5" />
                        {t("findFriends") !== "findFriends" ? t("findFriends") : "Find Friends"}
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <input
                          type="text"
                          value={inviteSearchQuery}
                          onChange={(e) => setInviteSearchQuery(e.target.value)}
                          placeholder={t("searchFriends") || "Search friends..."}
                          className="w-full rounded-lg border bg-background pl-9 pr-3 py-2 text-sm outline-none focus:border-primary"
                        />
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-xs font-semibold text-foreground">
                            {friendsLabel} ({friends.length})
                          </span>
                          {(() => {
                            const filtered = friends.filter((item) => {
                              if (!inviteSearchQuery) return true;
                              const q = inviteSearchQuery.toLowerCase();
                              return (
                                item.full_name?.toLowerCase().includes(q) ||
                                item.username?.toLowerCase().includes(q)
                              );
                            });
                            if (filtered.length === 0) return null;
                            const allSelected = filtered.every((i) => selectedInvitees.has(i.id));

                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedInvitees((prev) => {
                                    const next = new Set(prev);
                                    if (allSelected) filtered.forEach((i) => next.delete(i.id));
                                    else filtered.forEach((i) => next.add(i.id));
                                    return next;
                                  });
                                }}
                                className="text-xs font-semibold text-primary hover:underline"
                              >
                                {allSelected
                                  ? t("deselectAll") || "Deselect All"
                                  : t("selectAll") || "Select All"}
                              </button>
                            );
                          })()}
                        </div>

                        <div className="max-h-48 overflow-y-auto rounded-xl border divide-y divide-border/60">
                          {friends
                            .filter((f) => {
                              if (!inviteSearchQuery) return true;
                              const q = inviteSearchQuery.toLowerCase();
                              return (
                                f.full_name?.toLowerCase().includes(q) ||
                                f.username?.toLowerCase().includes(q)
                              );
                            })
                            .map((friend) => {
                              const isSelected = selectedInvitees.has(friend.id);
                              return (
                                <div
                                  key={friend.id}
                                  onClick={() => {
                                    setSelectedInvitees((prev) => {
                                      const next = new Set(prev);
                                      if (isSelected) next.delete(friend.id);
                                      else next.add(friend.id);
                                      return next;
                                    });
                                  }}
                                  className={`flex items-center gap-3 p-2.5 hover:bg-muted/50 cursor-pointer select-none transition-colors ${
                                    isSelected ? "bg-primary/5" : ""
                                  }`}
                                >
                                  <Checkbox
                                    checked={isSelected}
                                    onCheckedChange={(checked) => {
                                      setSelectedInvitees((prev) => {
                                        const next = new Set(prev);
                                        if (checked) next.add(friend.id);
                                        else next.delete(friend.id);
                                        return next;
                                      });
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                  />
                                  <ProfileAvatar profile={friend} size="h-8 w-8" />
                                  <div className="min-w-0 flex-1">
                                    <span className="text-xs sm:text-sm font-medium block leading-snug truncate">
                                      {friend.full_name || friend.username}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground truncate block">
                                      @{friend.username || "student"}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {inviteTab === "friends" && friends.length > 0 && (
                  <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t">
                    <Button
                      variant="outline"
                      onClick={() => setShowInviteModal(false)}
                      className="rounded-xl h-10 text-xs sm:text-sm"
                    >
                      {t("cancel") || "Cancel"}
                    </Button>
                    <Button
                      onClick={handleCreateChallenge}
                      disabled={creatingChallenge || !selectedCategory || selectedInvitees.size === 0}
                      className="rounded-xl h-10 text-xs sm:text-sm font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-sm gap-2"
                    >
                      {creatingChallenge ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trophy className="h-4 w-4" />
                      )}
                      <span>
                        {selectedInvitees.size > 0
                          ? `${t("createChallenge") || "Create Challenge"} (${selectedInvitees.size})`
                          : t("createChallenge") || "Create Challenge"}
                      </span>
                    </Button>
                  </DialogFooter>
                )}
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
      )}

      {/* Profile Picture Viewer */}
      <Dialog open={!!pictureViewer} onOpenChange={(open) => !open && setPictureViewer(null)}>
        <DialogContent className="max-w-[95vw] max-h-[95vh] w-[95vw] h-[95vh] p-4 sm:p-8 border-0 bg-black/90 shadow-none flex flex-col items-center justify-center gap-3 rounded-2xl overflow-hidden">
          <div className="w-full max-w-[88vw] h-[80vh] flex items-center justify-center">
            <img
              src={pictureViewer?.url}
              alt={pictureViewer?.name || ""}
              className="w-full h-full object-contain rounded-xl cursor-pointer"
              onClick={() => setPictureViewer(null)}
            />
          </div>
          {pictureViewer?.name && (
            <p className="text-white text-sm font-medium drop-shadow-lg absolute bottom-4">{pictureViewer.name}</p>
          )}
        </DialogContent>
      </Dialog>

      {/* New message notifications */}
      {unreadNotifications.length > 0 && (
        <div className="fixed bottom-20 right-4 z-50 flex flex-col gap-2 max-w-xs">
          {unreadNotifications.map((notif, idx) => {
            const friend =
              adminFriend?.id === notif.senderId
                ? adminFriend
                : friends.find((f) => f.id === notif.senderId);
            return (
              <button
                key={idx}
                onClick={() => {
                  if (friend) openChat(friend);
                  setUnreadNotifications([]);
                }}
                className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-lg transition-all hover:shadow-xl text-left animate-in slide-in-from-bottom-2"
              >
                <div className="relative shrink-0">
                  <ProfileAvatar profile={friend} size="h-10 w-10" />
                  <div className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-green-500 border-2 border-card" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{notif.senderName}</p>
                  <p className="text-xs text-muted-foreground truncate">{notif.message}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
