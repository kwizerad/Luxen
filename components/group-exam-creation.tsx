"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Search,
  Users,
  UserPlus,
  ArrowLeft,
  Check,
  X,
  CheckSquare,
  Square,
  Globe,
  KeyRound,
  Loader2,
  DoorOpen,
  RotateCcw,
  Lock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { RoomCodeShare, getPublicShareOrigin } from "@/components/room-code-share";
import { PublicRoomsList, type PublicRoomSummary } from "@/components/public-rooms-list";
import { useLanguage } from "@/lib/language-context";
import { useAuth } from "@/lib/auth-context";
import { authFetch } from "@/lib/e2e-crypto";
import { canViewUserAvatar } from "@/lib/avatar-helper";
import { getExamCategories } from "@/lib/supabase/queries";
import { pickDefaultExamCategory, prioritizeRwandaPvsCategories } from "@/lib/exam-settings";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface ClassmateProfile {
  id: string;
  full_name?: string;
  username?: string;
  avatar_url?: string;
  last_seen?: string;
  is_friend?: boolean;
}

interface CreatedRoomState {
  id: string;
  roomCode: string;
  categoryId: string;
  categoryName: string;
  language: string;
  isPublic: boolean;
}

interface GroupExamCreationProps {
  onBack: () => void;
  onStartExam: (categoryId: string, inviteeIds: string[], examLanguage: string) => void;
  onFindFriends?: () => void;
  onJoinByCode?: (challengeId: string, categoryId?: string, examLanguage?: string) => void;
  initialLanguage?: string;
  initialCategoryId?: string;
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

export function GroupExamCreation({
  onBack,
  onStartExam,
  onFindFriends,
  onJoinByCode,
  initialLanguage,
  initialCategoryId,
}: GroupExamCreationProps) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";

  const [allUsers, setAllUsers] = useState<ClassmateProfile[]>([]);
  const [categories, setCategories] = useState<
    {
      id: string;
      name: string;
      description?: string;
      duration_minutes?: number;
      question_count?: number;
    }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"friends" | "room">("friends");
  const [submitting, setSubmitting] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [makeRoomPublic, setMakeRoomPublic] = useState(false);
  const [togglingCreatedPublic, setTogglingCreatedPublic] = useState(false);
  const [createdRoom, setCreatedRoom] = useState<CreatedRoomState | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [joiningPublicId, setJoiningPublicId] = useState<string | null>(null);
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [joiningByCode, setJoiningByCode] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [categorySearchQuery, setCategorySearchQuery] = useState("");
  const [selectedInvitees, setSelectedInvitees] = useState<Set<string>>(new Set());
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategoryId || "");
  const [selectedExamLanguage, setSelectedExamLanguage] = useState<
    "Kinyarwanda" | "English" | "French"
  >(() => resolveDefaultExamLang(initialLanguage || language));

  const userId = user?.id;
  const hasFetchedRef = useRef(false);
  const hasWarnedNoFriendsRef = useRef(false);

  const noFriendsToastMsg = isRw
    ? "Nta nshuti uragira — kora kode y'icyumba cyangwa ushake inshuti."
    : isFr
    ? "Aucun ami pour l'instant — créez un code de salle ou ajoutez des amis."
    : "No friends yet — create a room code or add classmates.";

  const fetchPublicRooms = useCallback(async () => {
    try {
      const res = await authFetch("/api/exam-challenges/join-code", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.publicRooms)) {
        setPublicRooms(data.publicRooms);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    if (initialLanguage) {
      setSelectedExamLanguage(resolveDefaultExamLang(initialLanguage));
    }
  }, [initialLanguage]);

  useEffect(() => {
    if (initialCategoryId) {
      setSelectedCategory(initialCategoryId);
    }
  }, [initialCategoryId]);

  const fetchData = useCallback(async () => {
    if (!userId || hasFetchedRef.current) return;
    hasFetchedRef.current = true;
    setLoading(true);
    try {
      const [requestsRes, categoriesData] = await Promise.all([
        fetch("/api/classmate-requests")
          .then((r) => r.json())
          .catch(() => ({ requests: [] })),
        getExamCategories(),
        fetchPublicRooms(),
      ]);

      const requestsData = requestsRes as { requests?: any[] };
      const categoriesList = (categoriesData.categories || []).map((c: any) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        duration_minutes: c.duration_minutes,
        question_count: c.question_count,
      }));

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

      const prioritized = prioritizeRwandaPvsCategories(categoriesList);
      setAllUsers(mergedList);
      setCategories(prioritized);

      if (mergedList.length === 0) {
        setActiveTab("room");
        if (!hasWarnedNoFriendsRef.current) {
          hasWarnedNoFriendsRef.current = true;
          toast.warning(noFriendsToastMsg);
        }
      } else {
        setActiveTab("friends");
      }
    } catch (error) {
      hasFetchedRef.current = false;
      console.error("Failed to fetch data:", error);
      toast.error(t("failedToLoadData") || "Failed to load data");
    } finally {
      setLoading(false);
    }
  }, [userId, t, noFriendsToastMsg, fetchPublicRooms]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!userId) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchPublicRooms();
    }, 30_000);
    const onFocus = () => {
      if (document.visibilityState === "visible") void fetchPublicRooms();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [userId, fetchPublicRooms]);

  // Hide dock nav while in group exam creation flow
  useEffect(() => {
    sessionStorage.setItem("group-creation-active", "true");
    window.dispatchEvent(new CustomEvent("group-creation-state-change"));
    return () => {
      sessionStorage.removeItem("group-creation-active");
      window.dispatchEvent(new CustomEvent("group-creation-state-change"));
    };
  }, []);

  // Auto-select Rwanda PVS Exam by default when available
  useEffect(() => {
    if (!loading && categories.length >= 1 && !selectedCategory) {
      const def = pickDefaultExamCategory(categories);
      if (def?.id) {
        setSelectedCategory(def.id);
      }
    }
  }, [loading, categories, selectedCategory]);

  const filteredInvitees = useMemo(() => {
    if (!searchQuery) return allUsers;
    const q = searchQuery.toLowerCase();
    return allUsers.filter(
      (f) => f.full_name?.toLowerCase().includes(q) || f.username?.toLowerCase().includes(q)
    );
  }, [allUsers, searchQuery]);

  const filteredCategories = useMemo(() => {
    if (!categorySearchQuery) return categories;
    const q = categorySearchQuery.toLowerCase();
    return categories.filter(
      (c) => c.name.toLowerCase().includes(q) || c.description?.toLowerCase().includes(q)
    );
  }, [categories, categorySearchQuery]);

  const selectedCategoryObj = useMemo(
    () => categories.find((c) => c.id === selectedCategory),
    [categories, selectedCategory]
  );

  const toggleInvitee = useCallback((id: string) => {
    setSelectedInvitees((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleSelectAll = useCallback(() => {
    if (filteredInvitees.length === 0) return;
    const allSelected = filteredInvitees.every((f) => selectedInvitees.has(f.id));
    setSelectedInvitees((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        filteredInvitees.forEach((f) => next.delete(f.id));
      } else {
        filteredInvitees.forEach((f) => next.add(f.id));
      }
      return next;
    });
  }, [filteredInvitees, selectedInvitees]);

  const areAllFilteredSelected = useMemo(
    () => filteredInvitees.length > 0 && filteredInvitees.every((f) => selectedInvitees.has(f.id)),
    [filteredInvitees, selectedInvitees]
  );

  const getInitials = useCallback((name?: string) => {
    if (!name) return "?";
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  }, []);

  const handleStartExam = useCallback(async () => {
    if (!selectedCategory) {
      toast.error(t("selectCategory") || "Select category");
      return;
    }
    const cleanInvitees = Array.from(selectedInvitees).filter((id) => id && id !== userId);
    if (cleanInvitees.length === 0) {
      toast.warning(t("selectInvitees") || "Select friends");
      return;
    }
    setSubmitting(true);
    try {
      await onStartExam(selectedCategory, cleanInvitees, selectedExamLanguage);
    } finally {
      setSubmitting(false);
    }
  }, [selectedCategory, selectedInvitees, userId, onStartExam, selectedExamLanguage, t]);

  const handleCreateRoomCode = useCallback(async () => {
    const fallbackCat = selectedCategoryObj || categories[0];
    if (!fallbackCat?.id) {
      toast.error(t("selectCategory") || "Select category");
      return;
    }
    if (!selectedCategory) {
      setSelectedCategory(fallbackCat.id);
    }
    setCreatingRoom(true);
    try {
      const res = await authFetch("/api/exam-challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category_id: fallbackCat.id,
          category_name: fallbackCat.name,
          invite_user_ids: [],
          language: selectedExamLanguage,
          mode: "playroom",
          is_public: makeRoomPublic,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.challenge?.id) {
        toast.error(data?.error || (isRw ? "Gukora kode byanze." : "Could not create room."));
        return;
      }
      const code =
        data.room_code ||
        data.challenge?.room_code ||
        `NAVO-${String(data.challenge.id).replace(/-/g, "").slice(0, 8).toUpperCase()}`;
      setCreatedRoom({
        id: data.challenge.id,
        roomCode: code,
        categoryId: fallbackCat.id,
        categoryName: fallbackCat.name,
        language: data.challenge.language || selectedExamLanguage,
        isPublic: Boolean(data.challenge.is_public ?? makeRoomPublic),
      });
      toast.success(
        isRw ? `Icyumba cyafunguwe: ${code}` : isFr ? `Salle prête : ${code}` : `Room ready: ${code}`
      );
      if (makeRoomPublic) void fetchPublicRooms();
    } catch {
      toast.error(isRw ? "Gukora kode byanze." : "Could not create room.");
    } finally {
      setCreatingRoom(false);
    }
  }, [
    selectedCategoryObj,
    categories,
    selectedCategory,
    selectedExamLanguage,
    makeRoomPublic,
    isRw,
    isFr,
    t,
    fetchPublicRooms,
  ]);

  const handleToggleCreatedPublic = useCallback(
    async (nextPublic: boolean) => {
      if (!createdRoom || togglingCreatedPublic) return;
      setTogglingCreatedPublic(true);
      setCreatedRoom((prev) => (prev ? { ...prev, isPublic: nextPublic } : prev));
      try {
        const res = await authFetch(`/api/exam-challenges/${createdRoom.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ is_public: nextPublic }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err?.error || "Update failed");
        }
        setMakeRoomPublic(nextPublic);
        toast.success(
          nextPublic
            ? isRw
              ? "Icyumba cyagizwe rusange"
              : isFr
              ? "Salle publique"
              : "Room is now public"
            : isRw
            ? "Icyumba cyagizwe ibanga"
            : isFr
            ? "Salle privée"
            : "Room is now private"
        );
        void fetchPublicRooms();
      } catch (err) {
        setCreatedRoom((prev) => (prev ? { ...prev, isPublic: !nextPublic } : prev));
        toast.error(err instanceof Error ? err.message : "Failed to update");
      } finally {
        setTogglingCreatedPublic(false);
      }
    },
    [createdRoom, togglingCreatedPublic, isRw, isFr, fetchPublicRooms]
  );

  const handleEnterCreatedRoom = useCallback(() => {
    if (!createdRoom) return;
    if (onJoinByCode) {
      onJoinByCode(createdRoom.id, createdRoom.categoryId, createdRoom.language);
    } else if (typeof window !== "undefined") {
      window.location.hash = `#exam?challenge_id=${encodeURIComponent(
        createdRoom.id
      )}&category_id=${encodeURIComponent(createdRoom.categoryId)}&language=${encodeURIComponent(
        createdRoom.language
      )}`;
      window.dispatchEvent(new CustomEvent("navo-hash-route-change"));
    }
  }, [createdRoom, onJoinByCode]);

  const handleJoinRoomByCode = useCallback(async () => {
    const trimmed = roomCodeInput.trim().toUpperCase();
    if (!trimmed) {
      toast.warning(isRw ? "Andika kode y'icyumba." : isFr ? "Entrez un code." : "Enter a room code.");
      return;
    }
    setJoiningByCode(true);
    try {
      const res = await authFetch("/api/exam-challenges/join-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.challenge?.id) {
        toast.error(
          data?.error ||
            (isRw ? "Icyumba nticyabonetse." : isFr ? "Salle introuvable." : "Room not found.")
        );
        return;
      }
      toast.success(isRw ? "Winjiye mu cyumba!" : isFr ? "Salle rejointe !" : "Joined room!");
      if (onJoinByCode) {
        onJoinByCode(data.challenge.id, data.challenge.category_id, data.challenge.language);
      } else if (typeof window !== "undefined") {
        window.location.hash = `#exam?challenge_id=${encodeURIComponent(data.challenge.id)}`;
        window.dispatchEvent(new CustomEvent("navo-hash-route-change"));
      }
    } catch {
      toast.error(isRw ? "Kwinjira byanze." : "Failed to join room.");
    } finally {
      setJoiningByCode(false);
    }
  }, [roomCodeInput, isRw, isFr, onJoinByCode]);

  const handleJoinPublicRoom = useCallback(
    async (room: PublicRoomSummary) => {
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
          void fetchPublicRooms();
          return;
        }
        if (onJoinByCode) {
          onJoinByCode(data.challenge.id, data.challenge.category_id, data.challenge.language);
        } else if (typeof window !== "undefined") {
          window.location.hash = `#exam?challenge_id=${encodeURIComponent(data.challenge.id)}`;
          window.dispatchEvent(new CustomEvent("navo-hash-route-change"));
        }
      } catch {
        toast.error("Failed to join room.");
      } finally {
        setJoiningPublicId(null);
      }
    },
    [onJoinByCode, fetchPublicRooms]
  );

  const handleGoFindFriends = useCallback(() => {
    if (onFindFriends) {
      onFindFriends();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.hash = "#classmates?tab=classmates";
      window.dispatchEvent(new CustomEvent("navo-hash-route-change"));
    }
  }, [onFindFriends]);

  const handleTabSwitch = useCallback(
    (tab: "friends" | "room") => {
      setActiveTab(tab);
      if (tab === "friends" && allUsers.length === 0) {
        toast.warning(noFriendsToastMsg);
      } else if (tab === "room") {
        void fetchPublicRooms();
      }
    },
    [allUsers.length, noFriendsToastMsg, fetchPublicRooms]
  );

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 min-h-[320px] gap-4">
        <div
          role="status"
          aria-label="Loading"
          className="h-11 w-11 animate-spin rounded-full border-4 border-zinc-200 dark:border-zinc-700/80 border-t-emerald-600 dark:border-t-emerald-300 dark:border-r-emerald-300/70 dark:shadow-[0_0_16px_rgba(110,231,183,0.45)]"
        />
        <p className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {t("loading") || "Loading..."}
        </p>
      </div>
    );
  }

  const friendsTabLabel = isRw ? "Inshuti" : isFr ? "Amis" : t("friends") || "Friends";
  const roomTabLabel = isRw ? "Icyumba" : isFr ? "Salle" : "Room";

  const createdShareUrl = createdRoom
    ? `${getPublicShareOrigin()}/dashboard#exam?challenge_id=${encodeURIComponent(
        createdRoom.id
      )}&category_id=${encodeURIComponent(createdRoom.categoryId)}&language=${encodeURIComponent(
        createdRoom.language
      )}`
    : undefined;

  return (
    <div className="flex-1 flex flex-col min-h-0 w-full max-w-4xl mx-auto">
      <div className="flex-1 overflow-y-auto px-3.5 sm:px-6 pt-4 sm:pt-6 pb-6 space-y-5">
        {/* Clean Minimal Top Header */}
        <div className="border-b border-border/50 pb-4 space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors mb-1 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t("back") || "Back"}</span>
          </button>
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-foreground">
            {t("createGroupExam") || "Create Group Exam"}
          </h1>
        </div>

        {/* Category & Language Configuration */}
        <div className="space-y-4">
          {categories.length === 1 ? (
            <div className="flex items-center justify-between gap-2 text-xs sm:text-sm text-muted-foreground">
              <span className="truncate font-medium text-foreground">{categories[0].name}</span>
              <span className="tabular-nums shrink-0">
                {categories[0].question_count ?? 20} Q · {categories[0].duration_minutes ?? 20}m
              </span>
            </div>
          ) : categories.length > 1 ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {t("selectCategory") || "Category"}
                </span>
                {categories.length > 5 && (
                  <div className="relative w-44">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      placeholder={t("searchCategories") || "Filter..."}
                      value={categorySearchQuery}
                      onChange={(e) => setCategorySearchQuery(e.target.value)}
                      className="pl-8 pr-6 h-8 text-xs rounded-lg"
                    />
                    {categorySearchQuery && (
                      <button
                        type="button"
                        onClick={() => setCategorySearchQuery("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {filteredCategories.map((category) => {
                  const isSelected = selectedCategory === category.id;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => setSelectedCategory(category.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer",
                        isSelected
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-transparent text-muted-foreground border-border/60 hover:text-foreground hover:bg-muted/40"
                      )}
                    >
                      {isSelected && <Check className="h-3 w-3 shrink-0" />}
                      <span className="truncate max-w-[200px]">{category.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Globe className="h-3.5 w-3.5 text-primary" />
              <span>
                {isRw
                  ? "Ururimi"
                  : isFr
                  ? "Langue"
                  : t("selectExamLanguage") !== "selectExamLanguage"
                  ? t("selectExamLanguage")
                  : "Language"}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {EXAM_LANGUAGES.map((opt) => {
                const isSelected = selectedExamLanguage === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setSelectedExamLanguage(opt.value)}
                    className={cn(
                      "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-colors cursor-pointer whitespace-nowrap",
                      isSelected
                        ? "bg-primary text-primary-foreground border-primary shadow-xs"
                        : "bg-card/60 text-foreground border-border/70 hover:bg-muted/50"
                    )}
                  >
                    <span aria-hidden="true">{opt.flag}</span>
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Segmented Mode Tabs: Friends | Room */}
        <div className="flex items-center gap-1 p-1 rounded-xl border border-border/70 bg-muted/40 dark:bg-zinc-900/60">
          <button
            type="button"
            onClick={() => handleTabSwitch("friends")}
            className={cn(
              "flex-1 inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer",
              activeTab === "friends"
                ? "bg-background text-foreground shadow-xs border border-border/60"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Users className="h-4 w-4 shrink-0" />
            <span>{friendsTabLabel}</span>
            {allUsers.length > 0 && (
              <span className="text-xs text-muted-foreground tabular-nums">
                ({allUsers.length})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleTabSwitch("room")}
            className={cn(
              "flex-1 inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer",
              activeTab === "room"
                ? "bg-background text-foreground shadow-xs border border-border/60"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <KeyRound className="h-4 w-4 shrink-0" />
            <span>{roomTabLabel}</span>
            {publicRooms.length > 0 && (
              <span className="text-xs text-emerald-500 tabular-nums">
                ({publicRooms.length})
              </span>
            )}
          </button>
        </div>

        {/* TAB 1: FRIENDS */}
        {activeTab === "friends" ? (
          allUsers.length === 0 ? (
            <div className="rounded-xl border border-border/60 bg-card/40 dark:bg-zinc-900/30 p-8 flex flex-col items-center justify-center text-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <UserPlus className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-foreground">
                {isRw ? "Nta nshuti uragira" : isFr ? "Aucun ami" : "No friends yet"}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={handleGoFindFriends}
                  className="h-9 px-4 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <Users className="h-3.5 w-3.5 mr-1.5" />
                  {t("findFriends") !== "findFriends" ? t("findFriends") : "Find Friends"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveTab("room")}
                  className="h-9 px-4 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5 mr-1.5" />
                  {roomTabLabel}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs sm:text-sm text-muted-foreground tabular-nums">
                  <span className="font-semibold text-foreground">
                    {t("selectInvitees") || "Invite Friends"}
                  </span>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span>
                    {selectedInvitees.size}/{filteredInvitees.length}
                  </span>
                </div>

                {filteredInvitees.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border border-border/60 hover:bg-muted/50 text-foreground transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {areAllFilteredSelected ? (
                      <>
                        <CheckSquare className="h-3.5 w-3.5 text-primary" />
                        <span>{t("deselectAll") || "Deselect All"}</span>
                      </>
                    ) : (
                      <>
                        <Square className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>{t("selectAll") || "Select All"}</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder={t("searchFriends") || "Search friends..."}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 pr-8 h-9 sm:h-10 rounded-xl text-sm"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="border border-border/60 rounded-xl divide-y divide-border/50 overflow-hidden bg-card/40 dark:bg-zinc-900/30">
                {filteredInvitees.length === 0 ? (
                  <div className="text-center py-8 px-4 text-xs sm:text-sm text-muted-foreground">
                    {t("noResults") || "No match"}
                  </div>
                ) : (
                  <div className="max-h-[42vh] overflow-y-auto divide-y divide-border/50">
                    {filteredInvitees.map((invitee) => {
                      const isSelected = selectedInvitees.has(invitee.id);
                      return (
                        <div
                          key={invitee.id}
                          onClick={() => toggleInvitee(invitee.id)}
                          className={cn(
                            "flex items-center gap-3 px-3.5 py-2.5 sm:px-4 sm:py-3 transition-colors cursor-pointer select-none",
                            isSelected
                              ? "bg-primary/[0.08] dark:bg-primary/15"
                              : "hover:bg-muted/40"
                          )}
                        >
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleInvitee(invitee.id)}
                            onClick={(e) => e.stopPropagation()}
                            className="data-[state=checked]:bg-primary data-[state=checked]:border-primary shrink-0"
                          />
                          <Avatar className="h-8 w-8 sm:h-9 sm:w-9 ring-1 ring-border/50 shrink-0">
                            {canViewUserAvatar(
                              invitee.avatar_url,
                              invitee.id,
                              user?.id,
                              user?.user_metadata?.role
                            ) && invitee.avatar_url ? (
                              <AvatarImage src={invitee.avatar_url} />
                            ) : (
                              <AvatarFallback className="bg-primary/10 text-primary font-semibold text-xs">
                                {getInitials(invitee.full_name || invitee.username)}
                              </AvatarFallback>
                            )}
                          </Avatar>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">
                              {invitee.full_name || invitee.username}
                            </p>
                            <p className="text-xs text-muted-foreground truncate">
                              @{invitee.username || "student"}
                            </p>
                          </div>
                          {isSelected && <Check className="h-4 w-4 text-primary shrink-0" />}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )
        ) : (
          /* TAB 2: ROOM (Create Room Code + Public Toggle + Join Code + Public Rooms List) */
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
              {/* Create Room Code Card */}
              <div className="rounded-xl border border-border/70 bg-card/50 dark:bg-zinc-900/40 p-5 flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0">
                      <DoorOpen className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-foreground truncate">
                        {isRw
                          ? "Kora Kode y'Icyumba"
                          : isFr
                          ? "Créer un code"
                          : "Create Room Code"}
                      </h2>
                      <p className="text-xs text-muted-foreground truncate">
                        {selectedCategoryObj?.name || categories[0]?.name || "Exam"} ·{" "}
                        {selectedExamLanguage}
                      </p>
                    </div>
                  </div>
                  {createdRoom && (
                    <button
                      type="button"
                      onClick={() => void handleCreateRoomCode()}
                      disabled={creatingRoom}
                      className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>{isRw ? "Indi" : isFr ? "Nouveau" : "New"}</span>
                    </button>
                  )}
                </div>

                {createdRoom ? (
                  <RoomCodeShare
                    roomCode={createdRoom.roomCode}
                    shareUrl={createdShareUrl}
                    categoryName={createdRoom.categoryName}
                    examLanguage={createdRoom.language}
                    isPublic={createdRoom.isPublic}
                    togglingPublic={togglingCreatedPublic}
                    onTogglePublic={(next) => void handleToggleCreatedPublic(next)}
                    onEnterRoom={handleEnterCreatedRoom}
                  />
                ) : (
                  <div className="space-y-3">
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
                      disabled={creatingRoom || (!selectedCategory && categories.length === 0)}
                      onClick={() => void handleCreateRoomCode()}
                      className="w-full h-10 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer"
                    >
                      {creatingRoom ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          <span>{isRw ? "Birakorwa..." : isFr ? "Création..." : "Creating..."}</span>
                        </>
                      ) : (
                        <>
                          <KeyRound className="h-4 w-4 mr-2" />
                          <span>
                            {isRw ? "Kora Kode" : isFr ? "Générer le code" : "Create Room Code"}
                          </span>
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </div>

              {/* Enter Existing Room Code Card */}
              <div className="rounded-xl border border-border/70 bg-card/50 dark:bg-zinc-900/40 p-5 flex flex-col justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-foreground shrink-0">
                    <KeyRound className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-foreground truncate">
                      {isRw ? "Injira ukoresheje Kode" : isFr ? "Rejoindre par code" : "Join Room"}
                    </h2>
                    <p className="text-xs text-muted-foreground truncate">NAVO-XXXXXXXX</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Input
                    value={roomCodeInput}
                    onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleJoinRoomByCode();
                      }
                    }}
                    placeholder="NAVO-A1B2C3D4"
                    className="h-10 text-xs sm:text-sm font-mono tracking-wider uppercase rounded-xl flex-1"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={joiningByCode || !roomCodeInput.trim()}
                    onClick={() => void handleJoinRoomByCode()}
                    className="h-10 px-4 rounded-xl text-xs sm:text-sm font-semibold shrink-0 cursor-pointer"
                  >
                    {joiningByCode ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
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
            </div>

            {/* Open Public Rooms (no code required) */}
            <PublicRoomsList
              rooms={publicRooms}
              joiningRoomId={joiningPublicId}
              onJoin={(r) => void handleJoinPublicRoom(r)}
            />
          </div>
        )}
      </div>

      {/* Docked Action Bar (Friends tab only when friends exist) */}
      {activeTab === "friends" && allUsers.length > 0 && (
        <div className="sticky bottom-0 z-20 border-t border-border/60 bg-background/95 dark:bg-zinc-950/95 backdrop-blur-xl px-3.5 sm:px-6 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
            <span className="truncate min-w-0">
              {selectedCategoryObj?.name || t("noCategorySelected") || "Select category"} ·{" "}
              {selectedExamLanguage}
            </span>
            <span className="shrink-0 font-medium text-foreground">
              {selectedInvitees.size} {t("selected") || "selected"}
            </span>
          </div>

          <Button
            type="button"
            onClick={handleStartExam}
            disabled={!selectedCategory || selectedInvitees.size === 0 || submitting}
            className="w-full min-h-[42px] h-auto py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold whitespace-normal text-center leading-snug"
          >
            {submitting ? (
              <>
                <div className="h-4 w-4 rounded-full border-2 border-current/30 border-t-current animate-spin shrink-0" />
                <span>{t("creatingExam") || "Creating..."}</span>
              </>
            ) : (
              <>
                <UserPlus className="h-4 w-4 shrink-0" />
                <span>
                  {selectedInvitees.size > 0
                    ? `${t("createAndSendInvitations") || "Send Invitations"} (${
                        selectedInvitees.size
                      })`
                    : t("selectInvitees") || "Select friends"}
                </span>
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
