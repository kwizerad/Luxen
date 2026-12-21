"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { ArrowLeft, Trophy, Plus, Loader2, Users, ShieldAlert, Search, Globe, KeyRound, DoorOpen, RotateCcw, Lock } from "lucide-react";
import { RoomCodeShare, getPublicShareOrigin } from "@/components/room-code-share";
import { PublicRoomsList, type PublicRoomSummary } from "@/components/public-rooms-list";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { authFetch } from "@/lib/e2e-crypto";
import { useLanguage } from "@/lib/language-context";
import { useAuth } from "@/lib/auth-context";
import { createClient } from "@/lib/supabase/client";
import { isGroupExamEnabled } from "@/lib/feature-flags";
import { ChallengeCard } from "@/components/challenge-card";
import { GroupExamViewSkeleton } from "@/components/skeletons";
import type { ExamChallenge, ExamChallengeParticipant } from "@/lib/database.types";
import { toast } from "sonner";

interface ClassmateProfile {
  id: string;
  full_name?: string;
  username?: string;
  avatar_url?: string;
  last_seen?: string;
  is_friend?: boolean;
}

interface ChallengeWithParticipants extends ExamChallenge {
  participants?: (ExamChallengeParticipant & { profile?: ClassmateProfile })[];
  creator_profile?: ClassmateProfile;
}

export interface GroupExamViewProps {
  navigate: (view: string, params?: Record<string, string>) => void;
}

const EXAM_LANGUAGES = [
  { value: "Kinyarwanda", label: "Kinyarwanda", flag: "🇷🇼" },
  { value: "English", label: "English", flag: "🇬🇧" },
  { value: "French", label: "Français", flag: "🇫🇷" },
] as const;

function resolveDefaultExamLang(lang?: string): "Kinyarwanda" | "English" | "French" {
  const l = (lang || "").toLowerCase();
  if (l === "en" || l === "english") return "English";
  if (l === "fr" || l === "french") return "French";
  return "Kinyarwanda";
}

export function GroupExamView({ navigate }: GroupExamViewProps) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const supabaseRef = useRef(createClient());
  const supabase = supabaseRef.current;

  const [loading, setLoading] = useState(true);
  const [groupExamOn, setGroupExamOn] = useState<boolean>(true);
  const [challenges, setChallenges] = useState<ChallengeWithParticipants[]>([]);
  const [classmates, setClassmates] = useState<ClassmateProfile[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [examCategories, setExamCategories] = useState<{ id: string; name: string }[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>("");
  const [selectedExamLanguage, setSelectedExamLanguage] = useState<"Kinyarwanda" | "English" | "French">(
    () => resolveDefaultExamLang(language)
  );
  const [selectedInvitees, setSelectedInvitees] = useState<Set<string>>(new Set());
  const [creatingChallenge, setCreatingChallenge] = useState(false);
  const [modalSearch, setModalSearch] = useState("");
  const [createMode, setCreateMode] = useState<"friends" | "playroom">("friends");
  const [createdPlayroom, setCreatedPlayroom] = useState<{
    id: string;
    roomCode: string;
    categoryId: string;
    categoryName: string;
    language: string;
    isPublic: boolean;
  } | null>(null);
  const [makeRoomPublic, setMakeRoomPublic] = useState(false);
  const [togglingPlayroomPublic, setTogglingPlayroomPublic] = useState(false);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [joiningPublicId, setJoiningPublicId] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [joiningByCode, setJoiningByCode] = useState(false);
  const [hasPendingPlayrooms, setHasPendingPlayrooms] = useState(false);
  const challengesSigRef = useRef<string>("");

  const fetchChallenges = useCallback(async () => {
    try {
      const res = await fetch("/api/exam-challenges");
      const data = await res.json();
      const next: ChallengeWithParticipants[] = data.challenges || [];
      const sig = next
        .map(
          (c) =>
            `${c.id}:${c.status}:${(c.participants || [])
              .map((p) => `${p.user_id}:${p.status}:${p.exam_attempt_id || ""}`)
              .join(",")}`
        )
        .join("|");
      if (sig !== challengesSigRef.current || next.length === 0) {
        challengesSigRef.current = sig;
        setChallenges(next);
      }
    } catch {
      // ignore
    }
    try {
      const checkRes = await authFetch("/api/exam-challenges/join-code", { cache: "no-store" });
      if (checkRes.ok) {
        const checkData = await checkRes.json();
        setHasPendingPlayrooms(Boolean(checkData?.hasPendingRooms));
        if (Array.isArray(checkData?.publicRooms)) {
          setPublicRooms(checkData.publicRooms);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const userId = user?.id;

  const fetchClassmates = useCallback(async () => {
    if (!userId) return;
    try {
      const requestsRes = await fetch("/api/classmate-requests")
        .then((r) => r.json())
        .catch(() => ({ requests: [] }));

      const requestsData = requestsRes as { requests?: any[] };
      const allRequests: any[] = requestsData.requests || [];
      const combinedMap = new Map<string, ClassmateProfile>();

      for (const r of allRequests) {
        if (r.status === "accepted" && r.other_user && r.other_user.id !== userId) {
          const u = r.other_user;
          if (!combinedMap.has(u.id)) {
            combinedMap.set(u.id, {
              id: u.id,
              full_name: u.full_name || u.username || "Friend",
              username: u.username,
              avatar_url: u.avatar_url,
              last_seen: u.last_seen,
              is_friend: true,
            });
          }
        }
      }

      const mergedList = Array.from(combinedMap.values()).sort((a, b) =>
        (a.full_name || "").localeCompare(b.full_name || "")
      );

      setClassmates(mergedList);
    } catch {
      // ignore
    }
  }, [userId]);

  useEffect(() => {
    let active = true;
    isGroupExamEnabled()
      .then((enabled) => {
        if (!active) return;
        setGroupExamOn(enabled);
        if (enabled) {
          return Promise.all([fetchChallenges(), fetchClassmates()]);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchChallenges, fetchClassmates]);

  // Realtime subscription for challenge updates
  useEffect(() => {
    if (!userId) return;
    const channelName = `group-exam-changes-${userId || "anon"}_${Math.random().toString(36).slice(2, 7)}`;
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
  }, [userId, supabase, fetchChallenges]);

  const openCreateModal = useCallback(async (initialMode: "friends" | "playroom" = "friends") => {
    const isRw = language === "Kinyarwanda" || language === "rw";
    const isFr = language === "French" || language === "fr";
    const resolvedMode = initialMode === "friends" && classmates.length === 0 ? "playroom" : initialMode;
    if (initialMode === "friends" && classmates.length === 0) {
      toast.warning(
        isRw
          ? "Nta nshuti uragira — kora kode y'icyumba cyangwa ushake inshuti."
          : isFr
          ? "Aucun ami — créez un code de salle ou ajoutez des amis."
          : "No friends yet — create a room code or add classmates."
      );
    }
    setCreatedPlayroom(null);
    setCreateMode(resolvedMode);
    setShowCreateModal(true);
    if (examCategories.length === 0) {
      try {
        const { data } = await supabase
          .from("exam_categories")
          .select("id, name")
          .eq("is_published", true)
          .order("name", { ascending: true });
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
  }, [classmates.length, examCategories, language, selectedCategory, supabase]);

  const handleJoinByCode = async () => {
    const cleaned = joinCodeInput.trim().toUpperCase();
    if (!cleaned) {
      toast.warning(
        language === "Kinyarwanda" || language === "rw"
          ? "Andika kode ya NAVO."
          : language === "French" || language === "fr"
          ? "Entrez un code NAVO."
          : "Enter a room code."
      );
      return;
    }
    setJoiningByCode(true);
    try {
      const res = await authFetch("/api/exam-challenges/join-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: cleaned }),
      });
      const data = await res.json();
      if (!res.ok || !data?.challenge?.id) {
        toast.error(data?.error || "Could not join room.");
        return;
      }
      setJoinCodeInput("");
      setShowCreateModal(false);
      navigate("exam", {
        challenge_id: data.challenge.id,
        category_id: data.challenge.category_id || "",
        language: data.challenge.language || selectedExamLanguage,
        from: "services",
      });
    } catch {
      toast.error("Could not join room.");
    } finally {
      setJoiningByCode(false);
    }
  };

  const handleJoinPublicRoom = async (room: PublicRoomSummary) => {
    setJoiningPublicId(room.id);
    try {
      const res = await authFetch("/api/exam-challenges/join-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challenge_id: room.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.challenge?.id) {
        toast.error(data?.error || "Could not join room.");
        void fetchChallenges();
        return;
      }
      setShowCreateModal(false);
      navigate("exam", {
        challenge_id: data.challenge.id,
        category_id: data.challenge.category_id || room.category_id || "",
        language: data.challenge.language || room.language || selectedExamLanguage,
        from: "services",
      });
    } catch {
      toast.error("Could not join room.");
    } finally {
      setJoiningPublicId(null);
    }
  };

  const handleTogglePlayroomPublic = async (nextPublic: boolean) => {
    if (!createdPlayroom || togglingPlayroomPublic) return;
    setTogglingPlayroomPublic(true);
    setCreatedPlayroom((prev) => (prev ? { ...prev, isPublic: nextPublic } : prev));
    try {
      const res = await authFetch(`/api/exam-challenges/${createdPlayroom.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_public: nextPublic }),
      });
      if (!res.ok) {
        setCreatedPlayroom((prev) => (prev ? { ...prev, isPublic: !nextPublic } : prev));
        toast.error("Could not update room visibility.");
        return;
      }
      void fetchChallenges();
    } catch {
      setCreatedPlayroom((prev) => (prev ? { ...prev, isPublic: !nextPublic } : prev));
      toast.error("Could not update room visibility.");
    } finally {
      setTogglingPlayroomPublic(false);
    }
  };

  const handleCreateChallenge = async (forcePlayroom = false) => {
    const catId = selectedCategory || examCategories[0]?.id;
    const category = examCategories.find((c) => c.id === catId) || examCategories[0];
    if (!catId) {
      toast.error(t("selectExamCategory"));
      return;
    }
    const isPlayroom = forcePlayroom || createMode === "playroom";
    if (!isPlayroom && selectedInvitees.size === 0) {
      toast.warning(t("selectAtLeastOneFriend"));
      return;
    }
    setCreatingChallenge(true);
    try {
      const res = await authFetch("/api/exam-challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category_id: catId,
          category_name: category?.name || "",
          invite_user_ids: isPlayroom ? [] : Array.from(selectedInvitees),
          language: selectedExamLanguage,
          mode: isPlayroom ? "playroom" : "friends",
          is_public: isPlayroom ? makeRoomPublic : false,
        }),
      });
      const data = await res.json();
      if (res.ok && data.challenge?.id) {
        const roomCode =
          data.room_code ||
          data.challenge?.room_code ||
          `NAVO-${String(data.challenge.id).replace(/-/g, "").slice(0, 8).toUpperCase()}`;
        const examLang = data.challenge?.language || selectedExamLanguage;

        if (isPlayroom) {
          setCreatedPlayroom({
            id: data.challenge.id,
            roomCode,
            categoryId: catId,
            categoryName: category?.name || "",
            language: examLang,
            isPublic: Boolean(data.challenge?.is_public ?? makeRoomPublic),
          });
          toast.success(roomCode);
          if (makeRoomPublic) void fetchChallenges();
          return;
        }

        toast.success(t("challengeCreated") || "Group exam created!");
        setShowCreateModal(false);
        setSelectedCategory("");
        setSelectedInvitees(new Set());
        navigate("exam", {
          challenge_id: data.challenge.id,
          category_id: catId,
          language: examLang,
          from: "services",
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

  const [now, setNow] = useState<number>(() => Date.now());

  const hasLiveChallenges = useMemo(
    () => !loading && challenges.some((c) => c.status === "pending" || c.status === "active"),
    [loading, challenges]
  );

  useEffect(() => {
    if (!hasLiveChallenges) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasLiveChallenges]);

  const isChallengeOngoing = useCallback(
    (c: ChallengeWithParticipants) => {
      if (!c.created_at) return false;
      if (c.status === "completed" || c.status === "cancelled" || c.status === "expired") return false;

      const myP = c.participants?.find((p) => p.user_id === userId);
      const hasCompleted =
        myP?.status === "completed" ||
        myP?.status === "abandoned" ||
        myP?.status === "rejected" ||
        myP?.status === "declined" ||
        myP?.status === "expired" ||
        Boolean(myP?.exam_attempt_id);
      if (hasCompleted) return false;

      const isCreator = c.creator_id === userId;
      const age = now - new Date(c.created_at).getTime();

      if (c.status === "pending") {
        if (isCreator) return age <= 60 * 1000;
        if (myP?.status === "pending") return age <= 30 * 1000;
        if (myP?.status === "joined" || myP?.status === "ready") return age <= 60 * 1000;
        return false;
      }

      if (c.status === "active") {
        const isParticipantOrCreator =
          isCreator || myP?.status === "joined" || myP?.status === "ready" || myP?.status === "in_progress";
        return isParticipantOrCreator && age <= 30 * 60 * 1000;
      }

      return false;
    },
    [now, userId]
  );

  const { pendingChallenges, activeChallenges, completedChallenges } = useMemo(() => {
    if (loading) {
      return {
        pendingChallenges: [] as ChallengeWithParticipants[],
        activeChallenges: [] as ChallengeWithParticipants[],
        completedChallenges: [] as ChallengeWithParticipants[],
      };
    }
    const pending: ChallengeWithParticipants[] = [];
    const active: ChallengeWithParticipants[] = [];
    const completed: ChallengeWithParticipants[] = [];
    for (const c of challenges) {
      if (isChallengeOngoing(c)) {
        if (c.status === "pending") pending.push(c);
        else if (c.status === "active") active.push(c);
      } else {
        completed.push(c);
      }
    }
    return { pendingChallenges: pending, activeChallenges: active, completedChallenges: completed };
  }, [loading, challenges, isChallengeOngoing]);

  const filteredModalClassmates = useMemo(() => {
    if (!modalSearch) return classmates;
    const q = modalSearch.toLowerCase();
    return classmates.filter(
      (item) => item.full_name?.toLowerCase().includes(q) || item.username?.toLowerCase().includes(q)
    );
  }, [classmates, modalSearch]);

  if (loading) return <GroupExamViewSkeleton />;

  if (!groupExamOn) {
    return (
      <div className="min-h-[calc(100vh-80px)] pb-24">
        <div className="w-full max-w-6xl mx-auto px-4 py-12 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-bold tracking-tight">{t("groupExamService") || "Group Exam"}</h2>
          <p className="mt-2 text-sm text-muted-foreground max-w-md mx-auto">
            {t("groupExamDisabledMessage") || "Group exams are currently disabled by administration."}
          </p>
          <div className="mt-6">
            <Button onClick={() => navigate("back", { fallback: "services" })} variant="default">
              <ArrowLeft className="h-4 w-4 mr-2" />
              {t("back") || t("backToHome") || "Back"}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-80px)] pb-24">
      <div className="w-full max-w-6xl mx-auto px-4 py-8">
        {/* Back link */}
        <button
          onClick={() => navigate("back", { fallback: "services" })}
          className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          {t("back") || t("services") || "Back"}
        </button>

        {/* Header */}
        <div className="mb-6 flex items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Trophy className="h-6 w-6 text-primary" />
              {t("groupExamService")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{t("groupExamServiceDesc")}</p>
          </div>
          <Button onClick={() => void openCreateModal(classmates.length > 0 ? "friends" : "playroom")} size="sm" className="shrink-0 whitespace-nowrap">
            <Plus className="h-4 w-4 mr-1" />
            {t("createGroupExam")}
          </Button>
        </div>

        {/* Join Playroom by NAVO Code (shown only when an existing or pending room is open) */}
        {(hasPendingPlayrooms || pendingChallenges.length > 0 || activeChallenges.length > 0) && (
          <div className="mb-6 flex flex-col sm:flex-row sm:items-center gap-2.5 rounded-xl border border-border bg-card p-3.5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground sm:min-w-fit">
              <KeyRound className="h-4 w-4 text-primary shrink-0" />
              <span>
                {language === "Kinyarwanda" || language === "rw"
                  ? "Ufite kode ya NAVO Playroom?"
                  : language === "French" || language === "fr"
                  ? "Vous avez un code NAVO ?"
                  : "Have a NAVO Playroom code?"}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-1 sm:justify-end">
              <Input
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleJoinByCode();
                }}
                placeholder="NAVO-A1B2C3D4"
                className="h-9 max-w-[220px] font-mono tracking-wider text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleJoinByCode()}
                disabled={joiningByCode}
                className="h-9 whitespace-nowrap shrink-0"
              >
                {joiningByCode ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : language === "Kinyarwanda" || language === "rw" ? (
                  "Injira"
                ) : language === "French" || language === "fr" ? (
                  "Rejoindre"
                ) : (
                  "Join"
                )}
              </Button>
            </div>
          </div>
        )}

        {/* Open Public Rooms (no code required) */}
        {publicRooms.length > 0 && (
          <PublicRoomsList
            rooms={publicRooms}
            joiningRoomId={joiningPublicId}
            onJoin={(room) => void handleJoinPublicRoom(room)}
            className="mb-6"
          />
        )}

        {/* Pending invitations */}
        {pendingChallenges.length > 0 && (
          <div className="mb-6">
            <h2 className="text-sm font-semibold text-muted-foreground mb-3 flex items-center gap-2">
              <Users className="h-4 w-4" />
              {t("pendingInvitations")} ({pendingChallenges.length})
            </h2>
            <div className="space-y-3">
              {pendingChallenges.map((ch) => (
                <ChallengeCard
                  key={ch.id}
                  challenge={ch}
                  currentUserId={user?.id || ""}
                  onActionComplete={fetchChallenges}
                  navigate={navigate}
                />
              ))}
            </div>
          </div>
        )}

        {/* Active challenges */}
        {activeChallenges.length > 0 && (
          <div className="mb-6">
            <h2 className="text-sm font-semibold text-muted-foreground mb-3 flex items-center gap-2">
              <Trophy className="h-4 w-4" />
              {t("activeChallenges")} ({activeChallenges.length})
            </h2>
            <div className="space-y-3">
              {activeChallenges.map((ch) => (
                <ChallengeCard
                  key={ch.id}
                  challenge={ch}
                  currentUserId={user?.id || ""}
                  onActionComplete={fetchChallenges}
                  navigate={navigate}
                />
              ))}
            </div>
          </div>
        )}

        {/* Completed challenges */}
        {completedChallenges.length > 0 && (
          <div className="mb-6">
            <h2 className="text-sm font-semibold text-muted-foreground mb-3">
              {t("completedChallenges")} ({completedChallenges.length})
            </h2>
            <div className="space-y-3">
              {completedChallenges.map((ch) => (
                <ChallengeCard
                  key={ch.id}
                  challenge={ch}
                  currentUserId={user?.id || ""}
                  onActionComplete={fetchChallenges}
                  navigate={navigate}
                />
              ))}
            </div>
          </div>
        )}

        {/* Empty state */}
        {challenges.length === 0 && (
          <div className="text-center py-12">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-muted">
              <Trophy className="h-7 w-7 text-primary" />
            </div>
            <h3 className="font-semibold text-lg mb-4">
              {t("noGroupExamsYet")}
            </h3>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <Button onClick={() => void openCreateModal("playroom")} className="whitespace-nowrap">
                <DoorOpen className="h-4 w-4 mr-1.5" />
                {language === "Kinyarwanda" || language === "rw"
                  ? "Fungura Icyumba"
                  : language === "French" || language === "fr"
                  ? "Ouvrir une salle"
                  : "Host Room"}
              </Button>
              <Button variant="outline" onClick={() => void openCreateModal("friends")} className="whitespace-nowrap">
                <Users className="h-4 w-4 mr-1.5" />
                {language === "Kinyarwanda" || language === "rw"
                  ? "Inshuti"
                  : language === "French" || language === "fr"
                  ? "Amis"
                  : t("friends") || "Friends"}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Create Group Exam Modal */}
      <Dialog open={showCreateModal} onOpenChange={setShowCreateModal}>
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
                    <span>{t("createGroupExam")}</span>
                  </DialogTitle>
                </DialogHeader>

                <div className="space-y-4 py-1 max-h-[65vh] overflow-y-auto">
                  {/* Category Select */}
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                      {t("selectExamCategory")}
                    </label>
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
                  </div>

                  {/* Exam Language Select */}
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1.5">
                      <Globe className="h-3.5 w-3.5 text-primary" />
                      <span>{isRw ? "Ururimi" : isFr ? "Langue" : "Language"}</span>
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {EXAM_LANGUAGES.map((opt) => {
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
                        setCreateMode("friends");
                        if (classmates.length === 0) {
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
                        createMode === "friends"
                          ? "bg-background text-foreground shadow-xs border border-border/60"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Users className="h-3.5 w-3.5" />
                      <span>{friendsLabel}</span>
                      {classmates.length > 0 && (
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          ({classmates.length})
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCreateMode("playroom");
                        void fetchChallenges();
                      }}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        createMode === "playroom"
                          ? "bg-background text-foreground shadow-xs border border-border/60"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>{roomLabel}</span>
                    </button>
                  </div>

                  {createMode === "playroom" ? (
                    <div className="space-y-3">
                      {createdPlayroom ? (
                        <div className="space-y-2">
                          <RoomCodeShare
                            roomCode={createdPlayroom.roomCode}
                            shareUrl={`${getPublicShareOrigin()}/dashboard#exam?challenge_id=${encodeURIComponent(
                              createdPlayroom.id
                            )}&category_id=${encodeURIComponent(
                              createdPlayroom.categoryId
                            )}&language=${encodeURIComponent(createdPlayroom.language)}`}
                            categoryName={createdPlayroom.categoryName}
                            examLanguage={createdPlayroom.language}
                            isPublic={createdPlayroom.isPublic}
                            togglingPublic={togglingPlayroomPublic}
                            onTogglePublic={(next) => void handleTogglePlayroomPublic(next)}
                            onEnterRoom={() => {
                              setShowCreateModal(false);
                              navigate("exam", {
                                challenge_id: createdPlayroom.id,
                                category_id: createdPlayroom.categoryId,
                                language: createdPlayroom.language,
                                from: "services",
                              });
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => void handleCreateChallenge(true)}
                            disabled={creatingChallenge}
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
                              {makeRoomPublic ? (
                                <Globe className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                              ) : (
                                <Lock className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              )}
                              <span className="truncate">
                                {makeRoomPublic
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
                              checked={makeRoomPublic}
                              onCheckedChange={setMakeRoomPublic}
                              aria-label="Make room public"
                            />
                          </div>
                          <Button
                            type="button"
                            onClick={() => void handleCreateChallenge(true)}
                            disabled={creatingChallenge}
                            className="w-full h-10 rounded-xl text-xs font-semibold"
                          >
                            {creatingChallenge ? (
                              <Loader2 className="h-4 w-4 animate-spin mr-2" />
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
                          <Input
                            value={joinCodeInput}
                            onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void handleJoinByCode();
                              }
                            }}
                            placeholder="NAVO-A1B2C3D4"
                            className="h-9 font-mono text-xs flex-1"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => void handleJoinByCode()}
                            disabled={joiningByCode || !joinCodeInput.trim()}
                            className="h-9 px-3 text-xs shrink-0"
                          >
                            {joiningByCode ? (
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
                  ) : classmates.length === 0 ? (
                    <div className="py-6 text-center space-y-3 rounded-xl border border-border/60 bg-muted/20">
                      <p className="text-xs font-medium text-muted-foreground">
                        {isRw ? "Nta nshuti uragira" : isFr ? "Aucun ami" : "No friends yet"}
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setShowCreateModal(false);
                          navigate("classmates", { tab: "classmates" });
                        }}
                        className="rounded-xl h-9 px-4 text-xs font-semibold"
                      >
                        <Users className="h-3.5 w-3.5 mr-1.5" />
                        {t("findFriends") !== "findFriends" ? t("findFriends") : "Find Friends"}
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold">{friendsLabel}</label>
                        {selectedInvitees.size > 0 && (
                          <Badge variant="secondary" className="text-[10px] font-bold">
                            {selectedInvitees.size} {t("selected") || "selected"}
                          </Badge>
                        )}
                      </div>

                      <div className="relative">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                        <Input
                          placeholder={t("searchFriends") || "Search friends..."}
                          value={modalSearch}
                          onChange={(e) => setModalSearch(e.target.value)}
                          className="pl-8 h-8 text-xs rounded-lg"
                        />
                      </div>

                      <div className="max-h-48 overflow-y-auto rounded-lg border divide-y">
                        {filteredModalClassmates.length === 0 ? (
                          <p className="text-xs text-muted-foreground p-4 text-center">
                            {t("noResults") || "No match"}
                          </p>
                        ) : (
                          filteredModalClassmates.map((item) => {
                            const isSelected = selectedInvitees.has(item.id);
                            return (
                              <label
                                key={item.id}
                                className="flex items-center gap-2.5 p-2 hover:bg-muted/50 cursor-pointer text-xs"
                              >
                                <Checkbox
                                  checked={isSelected}
                                  onCheckedChange={(checked) => {
                                    setSelectedInvitees((prev) => {
                                      const next = new Set(prev);
                                      if (checked) next.add(item.id);
                                      else next.delete(item.id);
                                      return next;
                                    });
                                  }}
                                />
                                <Avatar className="h-7 w-7 ring-1 ring-border/40 shrink-0">
                                  {item.avatar_url ? (
                                    <AvatarImage src={item.avatar_url} alt="" />
                                  ) : (
                                    <AvatarFallback className="bg-primary/10 text-primary text-[10px] font-bold">
                                      {(item.full_name || item.username || "?")[0]?.toUpperCase()}
                                    </AvatarFallback>
                                  )}
                                </Avatar>
                                <div className="flex-1 min-w-0">
                                  <span className="font-semibold text-foreground truncate block">
                                    {item.full_name || item.username}
                                  </span>
                                  <span className="text-[11px] text-muted-foreground truncate block">
                                    @{item.username || "student"}
                                  </span>
                                </div>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {createMode === "friends" && classmates.length > 0 && (
                  <DialogFooter className="gap-2 sm:gap-2">
                    <Button variant="outline" onClick={() => setShowCreateModal(false)}>
                      {t("cancel") || "Cancel"}
                    </Button>
                    <Button onClick={() => void handleCreateChallenge(false)} disabled={creatingChallenge}>
                      {creatingChallenge ? (
                        <Loader2 className="h-4 w-4 animate-spin mr-2 text-primary-foreground dark:text-zinc-950" />
                      ) : (
                        <Trophy className="h-4 w-4 mr-2" />
                      )}
                      {t("createChallenge")}
                    </Button>
                  </DialogFooter>
                )}
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
