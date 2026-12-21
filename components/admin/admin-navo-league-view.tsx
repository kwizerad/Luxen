"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  Award,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Crown,
  Download,
  FileCheck2,
  History,
  Loader2,
  Lock,
  Medal,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Trophy,
  Unlock,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { authFetch } from "@/lib/e2e-crypto";
import {
  addKigaliMonthsMs,
  formatKigaliDate,
  formatKigaliDateTime,
  getCurrentKigaliMonthStartIso,
  getDefaultNavoLeagueInviteMessage,
  getDeletionWarningState,
  getJoinDeadlineState,
  getParticipationPeriodState,
  KIGALI_TZ_LABEL,
  type NavoLeagueAdminStudentRow,
  type NavoLeagueArchive,
  type NavoLeagueConfig,
  type NavoLeagueCountingMode,
  type NavoLeagueDeletionState,
  type NavoLeagueJoinDeadlineState,
  type NavoLeagueLeaderboardEntry,
  type NavoLeagueNotice,
  type NavoLeaguePeriodState,
} from "@/lib/navo-league";
import {
  DELETION_NOTICE_TEMPLATES,
  UPDATE_NOTICE_TEMPLATES,
  buildStudentsCsv,
  formatTabDeleteCountdown,
} from "./navo-league/navo-league-admin-utils";

type StudentFilter = "all" | "qualified" | "in_progress" | "not_joined" | "winners";

const ADMIN_PAGE_SIZE = 20;

interface AdminLeagueListItem {
  seasonId: string;
  seasonName: string;
  enabled: boolean;
  requiredCourses: number;
  requiredDays: number;
  requiredExams: number;
  qualificationMonths: number;
  periodStartAt: string | null;
  periodEndAt: string | null;
  joinDeadlineAt: string | null;
  countingMode: NavoLeagueCountingMode;
  scheduledAt: string | null;
  joinedCount: number;
  pendingDeletion: boolean;
  scheduledDeleteAt: string | null;
  deleteDelayLabel: string | null;
  lastNotice: NavoLeagueNotice | null;
  periodEnded: boolean;
  joinExpired: boolean;
}

interface AdminWorkspaceResponse {
  config: NavoLeagueConfig;
  hasAnyLeagues?: boolean;
  leagues?: AdminLeagueListItem[];
  period?: NavoLeaguePeriodState;
  joinDeadline?: NavoLeagueJoinDeadlineState;
  deletion?: NavoLeagueDeletionState;
  serverNow: string;
  students: NavoLeagueAdminStudentRow[];
  studentPagination?: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  leaderboard: NavoLeagueLeaderboardEntry[];
  archives?: NavoLeagueArchive[];
  counts: {
    total: number;
    joined?: number;
    notJoined?: number;
    qualified: number;
    inProgress: number;
    winners: number;
    adminUnlocked: number;
  };
}

function isoToLocalDatetimeInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function localDatetimeInputToIso(localVal: string): string | null {
  const trimmed = localVal.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function formatRemainingShort(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function AdminNavoLeagueView() {
  const [workspace, setWorkspace] = useState<AdminWorkspaceResponse | null>(null);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Selected league edit form state
  const [enabled, setEnabled] = useState(true);
  const [seasonName, setSeasonName] = useState("Navo League Championship");
  const [requiredCourses, setRequiredCourses] = useState(6);
  const [requiredDays, setRequiredDays] = useState(6);
  const [requiredExams, setRequiredExams] = useState(0);
  const [qualificationMonths, setQualificationMonths] = useState(1);
  const [periodStartLocal, setPeriodStartLocal] = useState("");
  const [periodEndLocal, setPeriodEndLocal] = useState("");
  const [joinDeadlineLocal, setJoinDeadlineLocal] = useState("");
  const [countingMode, setCountingMode] = useState<NavoLeagueCountingMode>("window");
  const [customMessage, setCustomMessage] = useState("");
  const [scheduledLocal, setScheduledLocal] = useState("");
  const [questionCount, setQuestionCount] = useState(20);
  const [durationMinutes, setDurationMinutes] = useState(20);
  const [passingPercentage, setPassingPercentage] = useState(70);

  // Update notice modal state (required whenever modifying an existing league)
  const [updateNoticeOpen, setUpdateNoticeOpen] = useState(false);
  const [pendingUpdatePatch, setPendingUpdatePatch] = useState<Record<string, unknown> | null>(
    null
  );
  const [changeNoticeText, setChangeNoticeText] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

  // Create New League modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [creatingLeague, setCreatingLeague] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCourses, setNewCourses] = useState(6);
  const [newDays, setNewDays] = useState(6);
  const [newExams, setNewExams] = useState(2);
  const [newMonths, setNewMonths] = useState(1);
  const [newStartLocal, setNewStartLocal] = useState(() =>
    isoToLocalDatetimeInput(getCurrentKigaliMonthStartIso())
  );
  const [newEndLocal, setNewEndLocal] = useState(() =>
    isoToLocalDatetimeInput(
      new Date(addKigaliMonthsMs(new Date(getCurrentKigaliMonthStartIso()).getTime(), 1)).toISOString()
    )
  );
  const [newJoinDeadlineLocal, setNewJoinDeadlineLocal] = useState("");
  const [newCountingMode, setNewCountingMode] = useState<NavoLeagueCountingMode>("window");
  const [newScheduledLocal, setNewScheduledLocal] = useState("");
  const [newQCount, setNewQCount] = useState(20);
  const [newDuration, setNewDuration] = useState(20);
  const [newPassPct, setNewPassPct] = useState(70);
  const [newCustomMsg, setNewCustomMsg] = useState("");

  // Schedule Deletion & Archive Now modal state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletionMessage, setDeletionMessage] = useState("");
  const [deleteDelayValue, setDeleteDelayValue] = useState(24);
  const [deleteDelayUnit, setDeleteDelayUnit] = useState<"hours" | "days">("hours");
  const [schedulingDelete, setSchedulingDelete] = useState(false);
  const [cancelingDelete, setCancelingDelete] = useState(false);
  const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
  const [archiveNote, setArchiveNote] = useState("");
  const [archivingLeague, setArchivingLeague] = useState(false);

  // Notice History & Archived Leagues panel state
  const [showNoticeHistory, setShowNoticeHistory] = useState(false);
  const [showArchives, setShowArchives] = useState(false);
  const [expandedArchiveId, setExpandedArchiveId] = useState<string | null>(null);

  // Student filters, pagination & unlock modal
  const [filter, setFilter] = useState<StudentFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [studentPage, setStudentPage] = useState(1);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [unlockTarget, setUnlockTarget] = useState<NavoLeagueAdminStudentRow | null>(null);
  const [unlockNote, setUnlockNote] = useState("");
  const [togglingUnlockId, setTogglingUnlockId] = useState<string | null>(null);
  const [removingEntryId, setRemovingEntryId] = useState<string | null>(null);
  const hasMountedRef = useRef(false);
  const prevSeasonIdRef = useRef("");

  const applyWorkspace = useCallback((data: AdminWorkspaceResponse) => {
    setWorkspace(data);
    if (data?.config) {
      setSelectedSeasonId(data.config.seasonId);
      setEnabled(Boolean(data.config.enabled));
      setSeasonName(data.config.seasonName || "Navo League Championship");
      setRequiredCourses(Number(data.config.requiredCourses || 6));
      setRequiredDays(Number(data.config.requiredDays || 6));
      setRequiredExams(Number(data.config.requiredExams ?? 0));
      setQualificationMonths(Math.max(1, Number(data.config.qualificationMonths || 1)));
      const startIso = data.config.periodStartAt || data.period?.periodStartAt;
      const endIso = data.config.periodEndAt || data.period?.periodEndAt;
      setPeriodStartLocal(isoToLocalDatetimeInput(startIso));
      setPeriodEndLocal(isoToLocalDatetimeInput(endIso));
      setJoinDeadlineLocal(isoToLocalDatetimeInput(data.config.joinDeadlineAt));
      setCountingMode(data.config.countingMode === "after_join" ? "after_join" : "window");
      setCustomMessage(data.config.customMessage || "");
      setScheduledLocal(isoToLocalDatetimeInput(data.config.scheduledAt));
      setQuestionCount(Number(data.config.questionCount || 20));
      setDurationMinutes(Number(data.config.durationMinutes || 20));
      setPassingPercentage(Number(data.config.passingPercentage || 70));
    }
  }, []);

  const loadWorkspace = useCallback(
    async (
      isManual = false,
      seasonIdOverride?: string,
      opts?: { page?: number; filter?: StudentFilter; search?: string }
    ) => {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      try {
        const targetSid = seasonIdOverride ?? selectedSeasonId;
        const page = opts?.page ?? studentPage;
        const activeFilter = opts?.filter ?? filter;
        const activeSearch = opts?.search ?? searchQuery;
        const params = new URLSearchParams();
        if (targetSid) params.set("seasonId", targetSid);
        params.set("studentPage", String(Math.max(1, page)));
        params.set("studentPageSize", String(ADMIN_PAGE_SIZE));
        if (activeFilter !== "all") params.set("studentFilter", activeFilter);
        if (activeSearch.trim()) params.set("studentSearch", activeSearch.trim());
        const res = await authFetch(`/api/admin/navo-league?${params.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || "Failed to load Navo League workspace");
        }
        applyWorkspace(json);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to load Navo League workspace"
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [applyWorkspace, filter, searchQuery, selectedSeasonId, studentPage]
  );

  useEffect(() => {
    void loadWorkspace(false, undefined, { page: 1, filter: "all", search: "" });
    hasMountedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyPeriodDurationPreset = (daysOrMonths: { months?: number; days?: number }) => {
    const startIso =
      localDatetimeInputToIso(periodStartLocal) || getCurrentKigaliMonthStartIso();
    const startMs = new Date(startIso).getTime();
    if (!periodStartLocal) {
      setPeriodStartLocal(isoToLocalDatetimeInput(startIso));
    }
    if (daysOrMonths.months) {
      setQualificationMonths(daysOrMonths.months);
      const endMs = addKigaliMonthsMs(startMs, daysOrMonths.months);
      setPeriodEndLocal(isoToLocalDatetimeInput(new Date(endMs).toISOString()));
    } else if (daysOrMonths.days) {
      setQualificationMonths(1);
      const endMs = startMs + daysOrMonths.days * 24 * 60 * 60 * 1000;
      setPeriodEndLocal(isoToLocalDatetimeInput(new Date(endMs).toISOString()));
    }
  };

  const applyNewLeagueDurationPreset = (daysOrMonths: { months?: number; days?: number }) => {
    const startIso = localDatetimeInputToIso(newStartLocal) || getCurrentKigaliMonthStartIso();
    const startMs = new Date(startIso).getTime();
    if (!newStartLocal) {
      setNewStartLocal(isoToLocalDatetimeInput(startIso));
    }
    if (daysOrMonths.months) {
      setNewMonths(daysOrMonths.months);
      const endMs = addKigaliMonthsMs(startMs, daysOrMonths.months);
      setNewEndLocal(isoToLocalDatetimeInput(new Date(endMs).toISOString()));
    } else if (daysOrMonths.days) {
      setNewMonths(1);
      const endMs = startMs + daysOrMonths.days * 24 * 60 * 60 * 1000;
      setNewEndLocal(isoToLocalDatetimeInput(new Date(endMs).toISOString()));
    }
  };

  // Validate form and prompt Admin for mandatory update notice message
  const handleRequestSaveRules = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const scheduledAt = scheduledLocal.trim()
        ? localDatetimeInputToIso(scheduledLocal)
        : null;
      if (scheduledLocal.trim() && !scheduledAt) {
        throw new Error("Invalid competition exam date and time");
      }

      const periodStartAt = periodStartLocal.trim()
        ? localDatetimeInputToIso(periodStartLocal)
        : null;
      if (periodStartLocal.trim() && !periodStartAt) {
        throw new Error("Invalid period start date");
      }

      const periodEndAt = periodEndLocal.trim()
        ? localDatetimeInputToIso(periodEndLocal)
        : null;
      if (periodEndLocal.trim() && !periodEndAt) {
        throw new Error("Invalid period end date");
      }
      if (periodStartAt && periodEndAt && new Date(periodEndAt) <= new Date(periodStartAt)) {
        throw new Error("Period end date must be after the start date");
      }

      const joinDeadlineAt = joinDeadlineLocal.trim()
        ? localDatetimeInputToIso(joinDeadlineLocal)
        : null;
      if (joinDeadlineLocal.trim() && !joinDeadlineAt) {
        throw new Error("Invalid last date to join");
      }

      setPendingUpdatePatch({
        seasonId: selectedSeasonId || workspace?.config?.seasonId,
        enabled,
        seasonName: seasonName.trim() || "Navo League Championship",
        requiredCourses: Math.max(1, Math.min(50, Math.round(Number(requiredCourses) || 6))),
        requiredDays: Math.max(1, Math.min(365, Math.round(Number(requiredDays) || 6))),
        requiredExams: Math.max(0, Math.min(50, Math.round(Number(requiredExams) || 0))),
        qualificationMonths: Math.max(
          1,
          Math.min(24, Math.round(Number(qualificationMonths) || 1))
        ),
        ...(periodStartAt ? { periodStartAt } : {}),
        periodEndAt,
        joinDeadlineAt,
        countingMode,
        customMessage: customMessage.trim() || null,
        scheduledAt,
        questionCount: Math.max(5, Math.min(50, Math.round(Number(questionCount) || 20))),
        durationMinutes: Math.max(5, Math.min(180, Math.round(Number(durationMinutes) || 20))),
        passingPercentage: Math.max(40, Math.min(100, Math.round(Number(passingPercentage) || 70))),
      });
      setChangeNoticeText("");
      setUpdateNoticeOpen(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid configuration values");
    }
  };

  const handleRequestToggleEnabled = (nextEnabled: boolean) => {
    setPendingUpdatePatch({
      seasonId: selectedSeasonId || workspace?.config?.seasonId,
      enabled: nextEnabled,
    });
    setChangeNoticeText(
      nextEnabled
        ? `${seasonName || "This league"} is now open again for students.`
        : `${seasonName || "This league"} has been temporarily paused by Admin.`
    );
    setUpdateNoticeOpen(true);
  };

  const handleConfirmSaveWithNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingUpdatePatch) return;
    const notice = changeNoticeText.trim();
    if (!notice) {
      toast.error("Please write a message explaining to students what changed.");
      return;
    }
    setSavingConfig(true);
    try {
      const res = await authFetch("/api/admin/navo-league", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...pendingUpdatePatch,
          changeNotice: notice,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to update Navo League");
      }
      if (json?.workspace) {
        applyWorkspace(json.workspace);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
        window.dispatchEvent(new CustomEvent("system-config-updated"));
      }
      setUpdateNoticeOpen(false);
      setPendingUpdatePatch(null);
      setChangeNoticeText("");
      toast.success("League updated and student notice published!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save update");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCreateLeague = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingLeague(true);
    try {
      const periodStartAt = newStartLocal.trim()
        ? localDatetimeInputToIso(newStartLocal)
        : getCurrentKigaliMonthStartIso();
      const periodEndAt = newEndLocal.trim() ? localDatetimeInputToIso(newEndLocal) : null;
      const joinDeadlineAt = newJoinDeadlineLocal.trim()
        ? localDatetimeInputToIso(newJoinDeadlineLocal)
        : null;
      const scheduledAt = newScheduledLocal.trim()
        ? localDatetimeInputToIso(newScheduledLocal)
        : null;

      if (periodStartAt && periodEndAt && new Date(periodEndAt) <= new Date(periodStartAt)) {
        throw new Error("End date must be after start date");
      }

      const res = await authFetch("/api/admin/navo-league", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: true,
          seasonName:
            newName.trim() || `Navo League Season ${(workspace?.leagues?.length || 0) + 1}`,
          requiredCourses: Math.max(1, Math.min(50, Math.round(Number(newCourses) || 6))),
          requiredDays: Math.max(1, Math.min(365, Math.round(Number(newDays) || 6))),
          requiredExams: Math.max(0, Math.min(50, Math.round(Number(newExams) || 0))),
          qualificationMonths: Math.max(1, Math.min(24, Math.round(Number(newMonths) || 1))),
          periodStartAt,
          periodEndAt,
          joinDeadlineAt,
          countingMode: newCountingMode,
          scheduledAt,
          questionCount: Math.max(5, Math.min(50, Math.round(Number(newQCount) || 20))),
          durationMinutes: Math.max(5, Math.min(180, Math.round(Number(newDuration) || 20))),
          passingPercentage: Math.max(40, Math.min(100, Math.round(Number(newPassPct) || 70))),
          customMessage: newCustomMsg.trim() || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to create league");
      }
      if (json?.workspace) {
        applyWorkspace(json.workspace);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
      }
      setCreateOpen(false);
      setNewName("");
      setNewCustomMsg("");
      toast.success("New Navo League created!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create league");
    } finally {
      setCreatingLeague(false);
    }
  };

  const handleConfirmScheduleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSeasonId) return;
    const msg = deletionMessage.trim();
    if (!msg) {
      toast.error("Please enter a removal notice message for students.");
      return;
    }
    setSchedulingDelete(true);
    try {
      const res = await authFetch("/api/admin/navo-league", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seasonId: selectedSeasonId,
          deletionMessage: msg,
          delayValue: Math.max(1, Math.round(Number(deleteDelayValue) || 1)),
          delayUnit: deleteDelayUnit,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to schedule league removal");
      }
      if (json?.workspace) {
        applyWorkspace(json.workspace);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
      }
      setDeleteDialogOpen(false);
      setDeletionMessage("");
      toast.warning("League scheduled for removal — students now see the warning notice.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to schedule removal");
    } finally {
      setSchedulingDelete(false);
    }
  };

  const handleCancelDeletion = async () => {
    if (!selectedSeasonId) return;
    setCancelingDelete(true);
    try {
      const res = await authFetch("/api/admin/navo-league", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel_deletion",
          seasonId: selectedSeasonId,
          changeNotice: `Scheduled removal for ${seasonName} was cancelled by Admin. Competition continues.`,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to cancel removal");
      }
      if (json?.workspace) {
        applyWorkspace(json.workspace);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
      }
      toast.success("Scheduled league removal cancelled.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel removal");
    } finally {
      setCancelingDelete(false);
    }
  };

  const handleConfirmUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockTarget) return;
    setTogglingUnlockId(unlockTarget.userId);
    try {
      const res = await authFetch("/api/admin/navo-league", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seasonId: selectedSeasonId || workspace?.config?.seasonId,
          userId: unlockTarget.userId,
          unlocked: true,
          note: unlockNote.trim() || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to unlock student");
      }
      if (json?.workspace) {
        applyWorkspace(json.workspace);
      }
      toast.success(`Unlocked Navo League for ${unlockTarget.displayName}`);
      setUnlockTarget(null);
      setUnlockNote("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to unlock student");
    } finally {
      setTogglingUnlockId(null);
    }
  };

  const handleRevokeUnlock = async (student: NavoLeagueAdminStudentRow) => {
    setTogglingUnlockId(student.userId);
    try {
      const res = await authFetch("/api/admin/navo-league", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seasonId: selectedSeasonId || workspace?.config?.seasonId,
          userId: student.userId,
          unlocked: false,
          note: null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to revoke manual unlock");
      }
      if (json?.workspace) {
        applyWorkspace(json.workspace);
      }
      toast.success(`Revoked manual unlock for ${student.displayName}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to revoke unlock");
    } finally {
      setTogglingUnlockId(null);
    }
  };

  const handleRemoveEntry = async (entryId: string) => {
    setRemovingEntryId(entryId);
    try {
      const qp = new URLSearchParams({ entryId });
      if (selectedSeasonId) qp.set("seasonId", selectedSeasonId);
      const res = await authFetch(`/api/admin/navo-league?${qp.toString()}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to remove entry");
      }
      if (json?.workspace) {
        applyWorkspace(json.workspace);
      }
      toast.success("Leaderboard entry removed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove entry");
    } finally {
      setRemovingEntryId(null);
    }
  };

  const handleConfirmArchiveNow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSeasonId) return;
    setArchivingLeague(true);
    try {
      const res = await authFetch("/api/admin/navo-league", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "archive_now",
          seasonId: selectedSeasonId,
          note: archiveNote.trim() || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to archive league");
      }
      if (json?.workspace) {
        applyWorkspace(json.workspace);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
      }
      setArchiveDialogOpen(false);
      setArchiveNote("");
      setShowArchives(true);
      toast.success("League archived with standings and notice history preserved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to archive league");
    } finally {
      setArchivingLeague(false);
    }
  };

  useEffect(() => {
    if (!hasMountedRef.current) return;
    if (prevSeasonIdRef.current !== selectedSeasonId) {
      prevSeasonIdRef.current = selectedSeasonId;
      return;
    }
    const timer = setTimeout(() => {
      void loadWorkspace(true, selectedSeasonId, {
        page: studentPage,
        filter,
        search: searchQuery,
      });
    }, searchQuery ? 260 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, searchQuery, studentPage]);

  useEffect(() => {
    if (hasMountedRef.current && studentPage !== 1) {
      setStudentPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, searchQuery, selectedSeasonId]);

  const paginatedStudents = workspace?.students || [];
  const totalFilteredStudents = workspace?.studentPagination?.total ?? paginatedStudents.length;
  const totalStudentPages =
    workspace?.studentPagination?.totalPages ??
    Math.max(1, Math.ceil(totalFilteredStudents / ADMIN_PAGE_SIZE));
  const safeStudentPage = Math.min(
    workspace?.studentPagination?.page ?? studentPage,
    totalStudentPages
  );

  const handleExportCsv = async () => {
    if (totalFilteredStudents === 0 || exportingCsv) {
      if (totalFilteredStudents === 0) toast.error("No student rows to export.");
      return;
    }
    setExportingCsv(true);
    try {
      const params = new URLSearchParams();
      if (selectedSeasonId) params.set("seasonId", selectedSeasonId);
      if (filter !== "all") params.set("studentFilter", filter);
      if (searchQuery.trim()) params.set("studentSearch", searchQuery.trim());
      params.set("exportAll", "true");
      const res = await authFetch(`/api/admin/navo-league?${params.toString()}`, {
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as AdminWorkspaceResponse | null;
      if (!res.ok || !json) {
        throw new Error("Failed to fetch students for export");
      }
      const rowsToExport = json.students || [];
      if (rowsToExport.length === 0) {
        toast.error("No student rows to export.");
        return;
      }
      const csv = buildStudentsCsv(rowsToExport);
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const slug = (seasonName || "navo-league")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      const dateTag = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `${slug || "navo-league"}-students-${dateTag}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(`Exported ${rowsToExport.length} student row(s) to CSV.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export CSV.");
    } finally {
      setExportingCsv(false);
    }
  };

  if (loading && !workspace) {
    return (
      <div className="admin-card p-10 flex flex-col items-center justify-center gap-3 min-h-[380px]">
        <Loader2 className="h-7 w-7 animate-spin text-amber-500" />
        <p className="text-sm font-medium text-[var(--admin-muted)]">
          Loading Navo League Workspace...
        </p>
      </div>
    );
  }

  const leaguesList = workspace?.leagues || [];
  const hasLeagues = workspace?.hasAnyLeagues !== false && leaguesList.length > 0;
  const counts = workspace?.counts || {
    total: 0,
    joined: 0,
    notJoined: 0,
    qualified: 0,
    inProgress: 0,
    winners: 0,
    adminUnlocked: 0,
  };
  const leaderboard = workspace?.leaderboard || [];
  const archives = workspace?.archives || [];
  const leagueNotices =
    workspace?.config?.notices && workspace.config.notices.length > 0
      ? workspace.config.notices
      : workspace?.config?.lastNotice
      ? [workspace.config.lastNotice]
      : [];
  const draftPeriodStartIso =
    localDatetimeInputToIso(periodStartLocal) ||
    workspace?.config?.periodStartAt ||
    workspace?.period?.periodStartAt ||
    getCurrentKigaliMonthStartIso();
  const draftPeriodEndIso = localDatetimeInputToIso(periodEndLocal);
  const previewPeriod = getParticipationPeriodState({
    qualificationMonths,
    periodStartAt: draftPeriodStartIso,
    periodEndAt: draftPeriodEndIso,
  });
  const previewJoinDeadline = getJoinDeadlineState(
    localDatetimeInputToIso(joinDeadlineLocal)
  );
  const deletionState = getDeletionWarningState(workspace?.config);
  const defaultInvitePreview = getDefaultNavoLeagueInviteMessage("English", {
    seasonName: seasonName.trim() || "Navo League Championship",
    requiredCourses,
    requiredDays,
    requiredExams,
    qualificationMonths,
    countingMode,
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div
            className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${
              deletionState.pendingDeletion
                ? "bg-rose-500/15 border-rose-500/40 text-rose-500"
                : "bg-amber-500/15 border-amber-500/30 text-amber-500"
            }`}
          >
            {deletionState.pendingDeletion ? (
              <AlertTriangle className="h-5 w-5" />
            ) : (
              <Trophy className="h-5 w-5" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-[var(--admin-text)] tracking-tight">
                Navo League Workspace
              </h1>
              {hasLeagues && (
                <span
                  className={`text-xs font-semibold ${
                    deletionState.pendingDeletion || previewPeriod.isEnded
                      ? "text-rose-500"
                      : "text-emerald-500"
                  }`}
                >
                  ·{" "}
                  {deletionState.pendingDeletion
                    ? `Removing in ${formatRemainingShort(deletionState.msRemaining)}`
                    : previewPeriod.isEnded
                    ? `Ended ${formatKigaliDate(previewPeriod.periodEndAt, true)}`
                    : `Active until ${formatKigaliDate(previewPeriod.periodEndAt, true)}`}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[var(--admin-muted)]">
              Create and manage multiple leagues, passed practice exam rules, join deadlines, and update or removal notices. All dates use {KIGALI_TZ_LABEL}.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-center">
          {hasLeagues && (
            <div
              className={`flex items-center gap-2.5 px-3 py-1.5 rounded-xl border transition-colors ${
                enabled
                  ? "border-emerald-500/30 bg-emerald-500/10"
                  : "border-rose-500/30 bg-rose-500/10"
              }`}
            >
              <Switch
                id="navo-league-header-toggle"
                checked={enabled}
                onCheckedChange={(checked) => handleRequestToggleEnabled(checked)}
              />
              <Label
                htmlFor="navo-league-header-toggle"
                className="text-xs font-semibold cursor-pointer select-none whitespace-nowrap"
              >
                {enabled ? "Student Panel: ON" : "Student Panel: OFF"}
              </Label>
            </div>
          )}
          {hasLeagues && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowNoticeHistory((v) => !v)}
              className="gap-1.5 min-h-[36px]"
            >
              <Bell className="h-3.5 w-3.5" />
              <span className="tabular-nums">Notices ({leagueNotices.length})</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowArchives((v) => !v)}
            className="gap-1.5 min-h-[36px]"
          >
            <History className="h-3.5 w-3.5" />
            <span className="tabular-nums">Archives ({archives.length})</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadWorkspace(true)}
            disabled={refreshing}
            className="gap-1.5 min-h-[36px]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => setCreateOpen(true)}
            className="gap-1.5 min-h-[36px] bg-amber-600 hover:bg-amber-700 text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Create League</span>
          </Button>
        </div>
      </div>

      {/* Multi-League Selector Strip */}
      {leaguesList.length > 0 && (
        <div className="admin-card p-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--admin-muted)] px-2">
            Leagues ({leaguesList.length}):
          </span>
          {leaguesList.map((lg) => {
            const active = lg.seasonId === selectedSeasonId;
            return (
              <button
                key={lg.seasonId}
                type="button"
                onClick={() => void loadWorkspace(true, lg.seasonId)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center gap-2 ${
                  active
                    ? lg.pendingDeletion
                      ? "bg-rose-500/15 border-rose-500/50 text-rose-500 shadow-xs"
                      : "bg-[var(--admin-accent)] text-white border-[var(--admin-accent)] shadow-xs"
                    : lg.pendingDeletion
                    ? "border-rose-500/35 bg-rose-500/5 text-rose-500 hover:bg-rose-500/10"
                    : "border-[var(--admin-border)] bg-[var(--admin-input-bg)] text-[var(--admin-text)] hover:bg-[var(--admin-hover-bg)]"
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    lg.pendingDeletion
                      ? "bg-rose-500"
                      : lg.enabled
                      ? "bg-emerald-400"
                      : "bg-zinc-400"
                  }`}
                />
                <span className="truncate max-w-[180px]">{lg.seasonName}</span>
                <span className="text-[10px] font-mono opacity-80 tabular-nums">
                  ({lg.joinedCount})
                </span>
                {lg.pendingDeletion && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-rose-500 text-white px-1.5 py-0.5 text-[10px] font-mono font-bold tabular-nums leading-none">
                    <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                    {formatTabDeleteCountdown(lg.scheduledDeleteAt) || "Pending"}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Expandable Notice History Panel */}
      {showNoticeHistory && hasLeagues && (
        <div className="admin-card overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--admin-border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-bold text-[var(--admin-text)]">
                Notice History — {seasonName}
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-[var(--admin-muted)]">
              {leagueNotices.length} notice(s)
            </span>
          </div>
          {leagueNotices.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--admin-muted)]">
              No update or removal notices have been published for this league yet.
            </div>
          ) : (
            <div className="divide-y divide-[var(--admin-border)] max-h-[320px] overflow-y-auto">
              {leagueNotices.map((notice) => {
                const isRemoval = notice.type === "deletion";
                return (
                  <div key={notice.id} className="px-4 sm:px-5 py-3 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--admin-muted)] tabular-nums">
                      <span
                        className={`font-bold uppercase tracking-wider ${
                          isRemoval ? "text-rose-500" : "text-amber-500"
                        }`}
                      >
                        {isRemoval ? "Removal Warning" : "Update Notice"}
                      </span>
                      <span>·</span>
                      <span>{formatKigaliDateTime(notice.createdAt, true)}</span>
                    </div>
                    <p className="text-xs sm:text-sm text-[var(--admin-text)]">
                      {notice.message}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Expandable Archived Leagues Panel */}
      {showArchives && (
        <div className="admin-card overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-[var(--admin-border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Archive className="h-4 w-4 text-amber-500" />
              <h2 className="text-sm font-bold text-[var(--admin-text)]">
                Archived Seasons
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-[var(--admin-muted)]">
              {archives.length} archived
            </span>
          </div>
          {archives.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--admin-muted)]">
              No leagues have been archived yet. Expired or manually archived leagues appear here with full standings and notice history.
            </div>
          ) : (
            <div className="divide-y divide-[var(--admin-border)]">
              {archives.map((arc) => {
                const isExpanded = expandedArchiveId === arc.archiveId;
                return (
                  <div key={arc.archiveId} className="px-4 sm:px-5 py-3.5 space-y-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedArchiveId(isExpanded ? null : arc.archiveId)
                      }
                      className="w-full flex items-center justify-between gap-3 text-left cursor-pointer min-h-[36px]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[var(--admin-text)] truncate">
                            {arc.seasonName}
                          </span>
                          <span className="text-[11px] text-[var(--admin-muted)] tabular-nums">
                            · Archived {formatKigaliDateTime(arc.archivedAt, true)}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--admin-muted)] tabular-nums">
                          {arc.totalParticipants} participants · {arc.totalWinners} winner(s) ·{" "}
                          {arc.requiredCourses} courses · {arc.requiredDays} days ·{" "}
                          {arc.requiredExams} exams ·{" "}
                          {arc.reason === "manual_archive"
                            ? "Archived manually"
                            : "Scheduled removal"}
                        </p>
                      </div>
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-[var(--admin-muted)]" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--admin-muted)]" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="pt-2 border-t border-[var(--admin-border)] space-y-3">
                        {arc.removalMessage && (
                          <p className="text-xs text-rose-500">
                            Closing note: {arc.removalMessage}
                          </p>
                        )}
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--admin-muted)]">
                            Final Standings ({arc.leaderboard.length})
                          </p>
                          {arc.leaderboard.length === 0 ? (
                            <p className="text-xs text-[var(--admin-muted)]">
                              No exam scores were recorded in this season.
                            </p>
                          ) : (
                            <div className="divide-y divide-[var(--admin-border)] border border-[var(--admin-border)] rounded-lg overflow-hidden">
                              {arc.leaderboard.slice(0, 15).map((entry, idx) => (
                                <div
                                  key={entry.id}
                                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="font-mono font-bold tabular-nums text-[var(--admin-muted)] w-6">
                                      #{idx + 1}
                                    </span>
                                    <span className="font-semibold text-[var(--admin-text)] truncate">
                                      {entry.displayName}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0 tabular-nums text-[var(--admin-muted)]">
                                    <span className="font-bold text-[var(--admin-text)]">
                                      {entry.bestScore}%
                                    </span>
                                    <span>·</span>
                                    <span>{formatDuration(entry.bestDurationSeconds)}</span>
                                    {entry.passed && (
                                      <>
                                        <span>·</span>
                                        <span className="font-semibold text-emerald-500">
                                          Winner
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {!hasLeagues ? (
        <div className="admin-card p-10 text-center space-y-4">
          <Trophy className="h-10 w-10 text-amber-500 mx-auto" />
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[var(--admin-text)]">
              No Active Navo Leagues Yet
            </h2>
            <p className="text-xs text-[var(--admin-muted)] max-w-md mx-auto">
              Create your first Navo League season to configure qualification criteria (courses, study days, passed practice exams), dates, and join deadlines.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Create First League</span>
          </Button>
        </div>
      ) : (
        <>
          {/* Pending Deletion Warning Banner */}
          {deletionState.pendingDeletion && (
            <div className="rounded-2xl border-2 border-rose-500/50 bg-gradient-to-r from-rose-500/15 via-amber-500/10 to-transparent p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-rose-500 text-white flex items-center justify-center shrink-0">
                  <AlertTriangle className="h-5 w-5" />
                </span>
                <div className="space-y-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-rose-500">
                    Scheduled Removal Warning · Removes in{" "}
                    {formatRemainingShort(deletionState.msRemaining)} (
                    {formatKigaliDateTime(deletionState.scheduledDeleteAt!, true)})
                  </p>
                  <p className="text-sm font-medium text-[var(--admin-text)]">
                    {workspace?.config?.lastNotice?.message ||
                      "This league is scheduled for removal."}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={cancelingDelete}
                onClick={() => void handleCancelDeletion()}
                className="shrink-0 border-rose-500/40 text-rose-500 hover:bg-rose-500/10"
              >
                {cancelingDelete ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                ) : null}
                <span>Cancel Removal</span>
              </Button>
            </div>
          )}

          {/* 6-KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
            {[
              {
                label: "Total Students",
                val: counts.total,
                icon: Users,
                accent: "text-blue-400 bg-blue-500/10",
              },
              {
                label: "Joined",
                val: counts.joined ?? 0,
                icon: Trophy,
                accent: "text-orange-400 bg-orange-500/10",
              },
              {
                label: "Qualified",
                val: counts.qualified,
                icon: ShieldCheck,
                accent: "text-emerald-400 bg-emerald-500/10",
              },
              {
                label: "In Progress",
                val: counts.inProgress,
                icon: Clock,
                accent: "text-amber-400 bg-amber-500/10",
              },
              {
                label: "Winners",
                val: counts.winners,
                icon: Crown,
                accent: "text-purple-400 bg-purple-500/10",
              },
              {
                label: "Admin Unlocked",
                val: counts.adminUnlocked,
                icon: Unlock,
                accent: "text-cyan-400 bg-cyan-500/10",
              },
            ].map((kpi) => {
              const KpiIcon = kpi.icon;
              return (
                <div
                  key={kpi.label}
                  className="admin-card p-4 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--admin-muted)]">
                      {kpi.label}
                    </p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-[var(--admin-text)] mt-1">
                      {kpi.val}
                    </p>
                  </div>
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${kpi.accent}`}
                  >
                    <KpiIcon className="h-4 w-4" />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Rules, Qualification Thresholds & Schedule Form */}
          <form onSubmit={handleRequestSaveRules} className="admin-card p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--admin-border)]">
              <div>
                <h2 className="text-base font-bold text-[var(--admin-text)]">
                  Qualification Rules, Dates &amp; Schedule — {seasonName}
                </h2>
                <p className="text-xs text-[var(--admin-muted)]">
                  Saving changes requires an update message so enrolled students are notified what changed.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setArchiveNote("");
                    setArchiveDialogOpen(true);
                  }}
                  className="gap-1.5 min-h-[36px] text-amber-600 dark:text-amber-400 border-amber-500/35 hover:bg-amber-500/10"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>Archive Now</span>
                </Button>
                {!deletionState.pendingDeletion && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setDeletionMessage("");
                      setDeleteDelayValue(24);
                      setDeleteDelayUnit("hours");
                      setDeleteDialogOpen(true);
                    }}
                    className="gap-1.5 min-h-[36px] text-rose-500 border-rose-500/35 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove League</span>
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="nl-season-name" className="text-xs font-semibold">
                  League / Season Name
                </Label>
                <Input
                  id="nl-season-name"
                  value={seasonName}
                  onChange={(e) => setSeasonName(e.target.value)}
                  placeholder="Navo League Championship"
                  maxLength={120}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="nl-req-courses" className="text-xs font-semibold">
                  Required Courses Passed
                </Label>
                <Input
                  id="nl-req-courses"
                  type="number"
                  min={1}
                  max={50}
                  value={requiredCourses}
                  onChange={(e) => setRequiredCourses(Number(e.target.value))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="nl-req-days" className="text-xs font-semibold">
                  Required Study Days
                </Label>
                <Input
                  id="nl-req-days"
                  type="number"
                  min={1}
                  max={365}
                  value={requiredDays}
                  onChange={(e) => setRequiredDays(Number(e.target.value))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="nl-req-exams" className="text-xs font-semibold flex items-center gap-1.5">
                  <FileCheck2 className="h-3.5 w-3.5 text-cyan-500" />
                  <span>Required Passed Exams</span>
                </Label>
                <Input
                  id="nl-req-exams"
                  type="number"
                  min={0}
                  max={50}
                  value={requiredExams}
                  onChange={(e) => setRequiredExams(Number(e.target.value))}
                  required
                />
                <p className="text-[11px] text-[var(--admin-muted)]">
                  Counts passed practice exams (0 = optional).
                </p>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label className="text-xs font-semibold">
                  Progress Counting Mode
                </Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCountingMode("window")}
                    className={`px-3 py-2 rounded-lg border text-left text-xs transition-all cursor-pointer ${
                      countingMode === "window"
                        ? "border-[var(--admin-accent)] bg-[var(--admin-accent)]/10 text-[var(--admin-text)] font-semibold"
                        : "border-[var(--admin-border)] bg-[var(--admin-input-bg)] text-[var(--admin-muted)]"
                    }`}
                  >
                    <div>Monthly / Window (Default)</div>
                    <div className="text-[10px] font-normal opacity-80">
                      Counts actions within From → End dates
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCountingMode("after_join")}
                    className={`px-3 py-2 rounded-lg border text-left text-xs transition-all cursor-pointer ${
                      countingMode === "after_join"
                        ? "border-amber-500 bg-amber-500/10 text-[var(--admin-text)] font-semibold"
                        : "border-[var(--admin-border)] bg-[var(--admin-input-bg)] text-[var(--admin-muted)]"
                    }`}
                  >
                    <div>After Student Joins</div>
                    <div className="text-[10px] font-normal opacity-80">
                      Counts only actions after student joins
                    </div>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="nl-join-deadline" className="text-xs font-semibold">
                    Last Date to Join (Optional)
                  </Label>
                  {joinDeadlineLocal && (
                    <button
                      type="button"
                      onClick={() => setJoinDeadlineLocal("")}
                      className="text-[11px] font-semibold text-[var(--admin-accent)] hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <Input
                  id="nl-join-deadline"
                  type="datetime-local"
                  value={joinDeadlineLocal}
                  onChange={(e) => setJoinDeadlineLocal(e.target.value)}
                />
                <p className="text-[11px] text-[var(--admin-muted)] tabular-nums">
                  {previewJoinDeadline.hasDeadline
                    ? previewJoinDeadline.isExpired
                      ? `Join window expired (${formatKigaliDateTime(previewJoinDeadline.joinDeadlineAt!, true)}).`
                      : `Closes ${formatKigaliDateTime(previewJoinDeadline.joinDeadlineAt!, true)}`
                    : `Leave blank to keep joining open until End Date (${KIGALI_TZ_LABEL}).`}
                </p>
              </div>

              {/* Date From + Date To + Months Presets */}
              <div className="space-y-1.5 md:col-span-2 lg:col-span-4 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)]/40 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <Label className="text-xs font-semibold flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Qualification Period (From Date → End Date)</span>
                  </Label>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                    {[
                      { label: "7 Days", days: 7 },
                      { label: "14 Days", days: 14 },
                      { label: "1 Month", months: 1 },
                      { label: "2 Months", months: 2 },
                      { label: "3 Months", months: 3 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => applyPeriodDurationPreset(preset)}
                        className="px-2 py-0.5 rounded-md border border-[var(--admin-border)] bg-[var(--admin-input-bg)] hover:border-[var(--admin-accent)] text-[var(--admin-text)] cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                  <div className="space-y-1">
                    <Label htmlFor="nl-period-start" className="text-[11px] text-[var(--admin-muted)]">
                      Start Date (From)
                    </Label>
                    <Input
                      id="nl-period-start"
                      type="datetime-local"
                      value={periodStartLocal}
                      onChange={(e) => setPeriodStartLocal(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="nl-period-end" className="text-[11px] text-[var(--admin-muted)]">
                      End Date (Shrink or Extend)
                    </Label>
                    <Input
                      id="nl-period-end"
                      type="datetime-local"
                      value={periodEndLocal}
                      onChange={(e) => setPeriodEndLocal(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="nl-months" className="text-[11px] text-[var(--admin-muted)]">
                      Months Label (1–24)
                    </Label>
                    <Input
                      id="nl-months"
                      type="number"
                      min={1}
                      max={24}
                      value={qualificationMonths}
                      onChange={(e) => {
                        const m = Math.max(1, Math.min(24, Number(e.target.value) || 1));
                        setQualificationMonths(m);
                        const startIso =
                          localDatetimeInputToIso(periodStartLocal) ||
                          getCurrentKigaliMonthStartIso();
                        const endMs = addKigaliMonthsMs(new Date(startIso).getTime(), m);
                        setPeriodEndLocal(isoToLocalDatetimeInput(new Date(endMs).toISOString()));
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="nl-schedule" className="text-xs font-semibold flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-amber-500" />
                    <span>Competition Exam Day &amp; Time</span>
                  </Label>
                  {scheduledLocal && (
                    <button
                      type="button"
                      onClick={() => setScheduledLocal("")}
                      className="text-[11px] font-semibold text-[var(--admin-accent)] hover:underline cursor-pointer"
                    >
                      Clear (Open Immediately)
                    </button>
                  )}
                </div>
                <Input
                  id="nl-schedule"
                  type="datetime-local"
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                />
                <p className="text-[11px] text-[var(--admin-muted)]">
                  Students see a large countdown timer until this exam day ({KIGALI_TZ_LABEL}).
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="nl-q-count" className="text-xs font-semibold">
                  Exam Questions
                </Label>
                <Input
                  id="nl-q-count"
                  type="number"
                  min={5}
                  max={50}
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Number(e.target.value))}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="nl-duration" className="text-xs font-semibold">
                    Time (min)
                  </Label>
                  <Input
                    id="nl-duration"
                    type="number"
                    min={5}
                    max={180}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="nl-pass" className="text-xs font-semibold">
                    Pass (%)
                  </Label>
                  <Input
                    id="nl-pass"
                    type="number"
                    min={40}
                    max={100}
                    value={passingPercentage}
                    onChange={(e) => setPassingPercentage(Number(e.target.value))}
                    required
                  />
                </div>
              </div>

              <div className="space-y-1.5 md:col-span-2 lg:col-span-4">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="nl-custom-msg" className="text-xs font-semibold">
                    Dashboard Invitation Message (Optional)
                  </Label>
                  {customMessage.trim() && (
                    <button
                      type="button"
                      onClick={() => setCustomMessage("")}
                      className="text-[11px] font-semibold text-[var(--admin-accent)] hover:underline cursor-pointer"
                    >
                      Reset to Default
                    </button>
                  )}
                </div>
                <textarea
                  id="nl-custom-msg"
                  rows={2}
                  maxLength={320}
                  value={customMessage}
                  onChange={(e) => setCustomMessage(e.target.value)}
                  placeholder={defaultInvitePreview}
                  className="flex min-h-[64px] w-full rounded-md border border-[var(--admin-border)] bg-[var(--admin-input-bg)] px-3 py-2 text-xs text-[var(--admin-text)] placeholder:text-[var(--admin-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-[var(--admin-border)]">
              <Button type="submit" disabled={savingConfig} className="gap-1.5">
                <Save className="h-4 w-4" />
                <span>Update League &amp; Notify Students</span>
              </Button>
            </div>
          </form>

          {/* Main Split: Student Progress Review Table + Winners Standings */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <section className="xl:col-span-8 admin-card overflow-hidden flex flex-col">
              <div className="p-4 sm:p-5 border-b border-[var(--admin-border)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-[var(--admin-text)]">
                      Student Progress &amp; Qualification Review
                    </h2>
                    <p className="text-xs text-[var(--admin-muted)]">
                      Mode:{" "}
                      {countingMode === "after_join"
                        ? "Counting from student's join date"
                        : "Counting within season period"}
                    </p>
                  </div>

                  <div className="inline-flex flex-wrap rounded-xl bg-[var(--admin-input-bg)] border border-[var(--admin-border)] p-1 text-xs font-semibold gap-0.5">
                    {(
                      [
                        { id: "all", label: `All (${counts.total})` },
                        { id: "qualified", label: `Qualified (${counts.qualified})` },
                        { id: "in_progress", label: `In Progress (${counts.inProgress})` },
                        { id: "not_joined", label: `Not Joined (${counts.notJoined ?? 0})` },
                        { id: "winners", label: `Winners (${counts.winners})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilter(tab.id)}
                        className={`px-3 py-1 rounded-lg transition-colors cursor-pointer tabular-nums ${
                          filter === tab.id
                            ? "bg-[var(--admin-accent)] text-white shadow-xs"
                            : "text-[var(--admin-muted)] hover:text-[var(--admin-text)]"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="h-4 w-4 text-[var(--admin-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search student by name, username, email, or phone..."
                      className="pl-9 h-9 text-xs"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleExportCsv()}
                    disabled={totalFilteredStudents === 0 || exportingCsv}
                    className="gap-1.5 min-h-[36px] shrink-0"
                  >
                    {exportingCsv ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    <span className="tabular-nums">Export CSV ({totalFilteredStudents})</span>
                  </Button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--admin-border)] text-[11px] uppercase tracking-wider text-[var(--admin-muted)] bg-[var(--admin-input-bg)]/60">
                      <th className="py-3 px-4 font-semibold">Student</th>
                      <th className="py-3 px-3 font-semibold">Courses</th>
                      <th className="py-3 px-3 font-semibold">Days</th>
                      <th className="py-3 px-3 font-semibold">Exams</th>
                      <th className="py-3 px-3 font-semibold min-w-[130px]">Readiness</th>
                      <th className="py-3 px-3 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Access</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--admin-border)]">
                    {paginatedStudents.length > 0 ? (
                      paginatedStudents.map((st) => {
                        const isBusy = togglingUnlockId === st.userId;
                        return (
                          <tr
                            key={st.userId}
                            className="hover:bg-[var(--admin-hover-bg)]/50 transition-colors"
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5 min-w-[160px]">
                                <Avatar className="h-8 w-8 shrink-0">
                                  {st.avatarUrl && (
                                    <AvatarImage src={st.avatarUrl} alt={st.displayName} />
                                  )}
                                  <AvatarFallback className="text-[11px] font-bold">
                                    {st.initials}
                                  </AvatarFallback>
                                </Avatar>
                                <div className="min-w-0">
                                  <p className="font-semibold text-[var(--admin-text)] truncate">
                                    {st.displayName}
                                  </p>
                                  <p className="text-[11px] text-[var(--admin-muted)] truncate">
                                    {st.email || st.username || st.phoneNumber || "—"}
                                  </p>
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-3 font-mono tabular-nums font-semibold text-[var(--admin-text)]">
                              <span className="inline-flex items-center gap-1">
                                <BookOpen className="h-3.5 w-3.5 text-emerald-500" />
                                {st.coursesPassed}/{st.requiredCourses}
                              </span>
                            </td>

                            <td className="py-3 px-3 font-mono tabular-nums font-semibold text-[var(--admin-text)]">
                              {st.studyDays}/{st.requiredDays}
                            </td>

                            <td className="py-3 px-3 font-mono tabular-nums font-semibold text-[var(--admin-text)]">
                              {st.examsPassed}/{st.requiredExams}
                            </td>

                            <td className="py-3 px-3">
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                                  <span>{st.readinessPercent}%</span>
                                  {st.bestScore !== null && (
                                    <span className="text-amber-500 font-bold">
                                      Best: {st.bestScore}%
                                    </span>
                                  )}
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-[var(--admin-input-bg)] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      st.isQualified ? "bg-emerald-500" : "bg-amber-500"
                                    }`}
                                    style={{ width: `${st.readinessPercent}%` }}
                                  />
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-3">
                              {st.isWinner ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-amber-500">
                                  <Crown className="h-3.5 w-3.5" />
                                  Winner
                                </span>
                              ) : !st.hasJoined ? (
                                <div className="space-y-0.5">
                                  <span className="inline-flex items-center gap-1 font-medium text-[var(--admin-muted)]">
                                    <Lock className="h-3.5 w-3.5" />
                                    Not Joined
                                  </span>
                                  {st.requirementsMet && (
                                    <p className="text-[10px] text-amber-500 font-medium">
                                      Needs opt-in
                                    </p>
                                  )}
                                </div>
                              ) : st.adminUnlocked && !st.autoQualified ? (
                                <div className="space-y-0.5">
                                  <span className="inline-flex items-center gap-1 font-semibold text-cyan-500">
                                    <Unlock className="h-3.5 w-3.5" />
                                    Unlocked
                                  </span>
                                  {st.unlockNote && (
                                    <p className="text-[10px] text-[var(--admin-muted)] max-w-[140px] truncate">
                                      {st.unlockNote}
                                    </p>
                                  )}
                                </div>
                              ) : st.isQualified ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-500">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Qualified
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-medium text-amber-500">
                                  <Clock className="h-3.5 w-3.5" />
                                  In Progress
                                </span>
                              )}
                            </td>

                            <td className="py-3 px-4 text-right">
                              {st.adminUnlocked ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusy}
                                  onClick={() => void handleRevokeUnlock(st)}
                                  className="h-7 px-2.5 text-[11px] text-rose-500 border-rose-500/30 hover:bg-rose-500/10"
                                >
                                  {isBusy ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    "Revoke"
                                  )}
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setUnlockTarget(st);
                                    setUnlockNote(st.unlockNote || "");
                                  }}
                                  className="h-7 px-2.5 text-[11px] gap-1"
                                >
                                  <Unlock className="h-3 w-3" />
                                  <span>Unlock</span>
                                </Button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-10 text-center text-xs text-[var(--admin-muted)]"
                        >
                          No students match this filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {totalFilteredStudents > ADMIN_PAGE_SIZE && (
                <div className="px-4 py-3 border-t border-[var(--admin-border)] flex items-center justify-between gap-3 text-xs">
                  <span className="text-[var(--admin-muted)] tabular-nums">
                    Showing {(safeStudentPage - 1) * ADMIN_PAGE_SIZE + 1}–
                    {Math.min(safeStudentPage * ADMIN_PAGE_SIZE, totalFilteredStudents)} of{" "}
                    {totalFilteredStudents}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={safeStudentPage <= 1}
                      onClick={() => setStudentPage((p) => Math.max(1, p - 1))}
                      className="min-h-[36px] px-2.5 gap-1"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>Prev</span>
                    </Button>
                    <span className="font-mono tabular-nums text-[var(--admin-text)] px-1">
                      {safeStudentPage} / {totalStudentPages}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={safeStudentPage >= totalStudentPages}
                      onClick={() =>
                        setStudentPage((p) => Math.min(totalStudentPages, p + 1))
                      }
                      className="min-h-[36px] px-2.5 gap-1"
                    >
                      <span>Next</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </section>

            {/* Right: Season Winners & Standings Moderation */}
            <section className="xl:col-span-4 admin-card overflow-hidden flex flex-col">
              <div className="p-4 sm:p-5 border-b border-[var(--admin-border)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-amber-500" />
                  <h2 className="text-base font-bold text-[var(--admin-text)]">
                    Winners &amp; Standings
                  </h2>
                </div>
                <span className="text-xs font-mono tabular-nums text-[var(--admin-muted)]">
                  {leaderboard.length} entries
                </span>
              </div>

              <div className="divide-y divide-[var(--admin-border)] max-h-[540px] overflow-y-auto">
                {leaderboard.length > 0 ? (
                  leaderboard.map((entry, idx) => {
                    const rank = idx + 1;
                    const isRemoving = removingEntryId === entry.id;
                    return (
                      <div
                        key={entry.id}
                        className="p-3.5 sm:px-4 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                              rank === 1
                                ? "bg-amber-500 text-white"
                                : rank === 2
                                ? "bg-slate-400 text-white"
                                : rank === 3
                                ? "bg-orange-700 text-white"
                                : "bg-[var(--admin-input-bg)] text-[var(--admin-muted)]"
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
                            <p className="text-xs font-bold text-[var(--admin-text)] truncate">
                              {entry.displayName}
                            </p>
                            <p className="text-[11px] text-[var(--admin-muted)] tabular-nums">
                              {entry.bestScore}% · {formatDuration(entry.bestDurationSeconds)} ·{" "}
                              {entry.attemptsCount} run(s)
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[10px] font-bold uppercase ${
                              entry.passed ? "text-emerald-500" : "text-[var(--admin-muted)]"
                            }`}
                          >
                            {entry.passed ? "Winner" : "Ranked"}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isRemoving}
                            onClick={() => void handleRemoveEntry(entry.id)}
                            className="h-7 w-7 p-0 text-[var(--admin-muted)] hover:text-rose-500"
                            title="Remove entry"
                          >
                            {isRemoving ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="p-8 text-center space-y-2 text-xs text-[var(--admin-muted)]">
                    <Trophy className="h-7 w-7 mx-auto text-amber-500/50" />
                    <p>No competition scores recorded yet for this league.</p>
                  </div>
                )}
              </div>
            </section>
          </div>
        </>
      )}

      {/* Mandatory Update Notice Modal */}
      <Dialog
        open={updateNoticeOpen}
        onOpenChange={(open) => {
          if (!open && !savingConfig) {
            setUpdateNoticeOpen(false);
            setPendingUpdatePatch(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              Notify Students About This Update
            </DialogTitle>
            <DialogDescription>
              Whenever you update a Navo League, you must write a clear message explaining to students what changed.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmSaveWithNotice} className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-1.5 pb-1">
                {UPDATE_NOTICE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => setChangeNoticeText(tpl.message)}
                    className="rounded-lg border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 px-2 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300 transition-colors cursor-pointer"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
              <Label htmlFor="change-notice-msg" className="text-xs font-semibold">
                Update Message for Students *
              </Label>
              <textarea
                id="change-notice-msg"
                rows={3}
                maxLength={400}
                required
                value={changeNoticeText}
                onChange={(e) => setChangeNoticeText(e.target.value)}
                placeholder="e.g. Exam date moved to Dec 28 and 2 passed practice exams are now required."
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={savingConfig}
                onClick={() => {
                  setUpdateNoticeOpen(false);
                  setPendingUpdatePatch(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={savingConfig || !changeNoticeText.trim()}
                className="gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
              >
                {savingConfig ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                <span>Publish Update</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Scheduled League Removal Modal */}
      <Dialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          if (!open && !schedulingDelete) setDeleteDialogOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-md border-rose-500/40">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-500">
              <AlertTriangle className="h-4 w-4" />
              Schedule League Removal
            </DialogTitle>
            <DialogDescription>
              Before removing <strong>{seasonName}</strong>, write a warning message for students and set how many hours or days remain before it disappears. Students&apos; dashboards will display warning colors until removal.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmScheduleDelete} className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap gap-1.5 pb-1">
                {DELETION_NOTICE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => setDeletionMessage(tpl.message)}
                    className="rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-2 py-1 text-[11px] font-medium text-rose-600 dark:text-rose-300 transition-colors cursor-pointer"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
              <Label htmlFor="del-warning-msg" className="text-xs font-semibold">
                Student Warning Message *
              </Label>
              <textarea
                id="del-warning-msg"
                rows={3}
                maxLength={400}
                required
                value={deletionMessage}
                onChange={(e) => setDeletionMessage(e.target.value)}
                placeholder="e.g. This league season is closing early; please join the new Championship league instead."
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="del-delay-val" className="text-xs font-semibold">
                  Remove After *
                </Label>
                <Input
                  id="del-delay-val"
                  type="number"
                  min={1}
                  max={deleteDelayUnit === "days" ? 30 : 720}
                  value={deleteDelayValue}
                  onChange={(e) => setDeleteDelayValue(Number(e.target.value))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="del-delay-unit" className="text-xs font-semibold">
                  Unit
                </Label>
                <select
                  id="del-delay-unit"
                  value={deleteDelayUnit}
                  onChange={(e) =>
                    setDeleteDelayUnit(e.target.value === "days" ? "days" : "hours")
                  }
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-xs ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                </select>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={schedulingDelete}
                onClick={() => setDeleteDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={schedulingDelete || !deletionMessage.trim()}
                className="gap-1.5 bg-rose-600 hover:bg-rose-700 text-white"
              >
                {schedulingDelete ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                <span>Schedule Removal &amp; Warn Students</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Archive Now Confirmation Dialog */}
      <Dialog
        open={archiveDialogOpen}
        onOpenChange={(open) => {
          if (!open && !archivingLeague) setArchiveDialogOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-md border-amber-500/40">
          <DialogHeader className="pr-8">
            <DialogTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <Archive className="h-4 w-4" />
              Archive League Now
            </DialogTitle>
            <DialogDescription>
              Archive <strong>{seasonName}</strong> immediately. Final standings, winners, and all notice history are preserved in Archived Seasons while the league is removed from the active list.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmArchiveNow} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="archive-note-msg" className="text-xs font-semibold">
                Closing Note (Optional)
              </Label>
              <textarea
                id="archive-note-msg"
                rows={3}
                maxLength={400}
                value={archiveNote}
                onChange={(e) => setArchiveNote(e.target.value)}
                placeholder="e.g. Season concluded successfully — congratulations to all winners!"
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={archivingLeague}
                onClick={() => setArchiveDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={archivingLeague}
                className="gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
              >
                {archivingLeague ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Archive className="h-4 w-4" />
                )}
                <span>Archive Season</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create New League Dialog */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!open && !creatingLeague) setCreateOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-500" />
              Create New Navo League
            </DialogTitle>
            <DialogDescription>
              Run multiple Navo Leagues at the same time. Students can join whichever league they want (one active league at a time).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateLeague} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="new-lg-name" className="text-xs font-semibold">
                  League Name *
                </Label>
                <Input
                  id="new-lg-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={`Navo League Season ${(leaguesList.length || 0) + 1}`}
                  maxLength={120}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-lg-courses" className="text-xs font-semibold">
                  Required Courses
                </Label>
                <Input
                  id="new-lg-courses"
                  type="number"
                  min={1}
                  max={50}
                  value={newCourses}
                  onChange={(e) => setNewCourses(Number(e.target.value))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-lg-days" className="text-xs font-semibold">
                  Required Study Days
                </Label>
                <Input
                  id="new-lg-days"
                  type="number"
                  min={1}
                  max={365}
                  value={newDays}
                  onChange={(e) => setNewDays(Number(e.target.value))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-lg-exams" className="text-xs font-semibold">
                  Required Passed Practice Exams
                </Label>
                <Input
                  id="new-lg-exams"
                  type="number"
                  min={0}
                  max={50}
                  value={newExams}
                  onChange={(e) => setNewExams(Number(e.target.value))}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Counting Mode</Label>
                <select
                  value={newCountingMode}
                  onChange={(e) =>
                    setNewCountingMode(
                      e.target.value === "after_join" ? "after_join" : "window"
                    )
                  }
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-xs ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="window">Monthly / Period Window (Default)</option>
                  <option value="after_join">After Student Joins</option>
                </select>
              </div>

              <div className="sm:col-span-2 flex flex-wrap items-center gap-2 text-[11px]">
                <span className="font-semibold text-muted-foreground">Quick Range:</span>
                {[
                  { label: "7 Days", days: 7 },
                  { label: "14 Days", days: 14 },
                  { label: "1 Month", months: 1 },
                  { label: "2 Months", months: 2 },
                  { label: "3 Months", months: 3 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyNewLeagueDurationPreset(preset)}
                    className="px-2 py-0.5 rounded border border-border hover:border-amber-500 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-lg-start" className="text-xs font-semibold">
                  Start Date (From)
                </Label>
                <Input
                  id="new-lg-start"
                  type="datetime-local"
                  value={newStartLocal}
                  onChange={(e) => setNewStartLocal(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-lg-end" className="text-xs font-semibold">
                  End Date (To)
                </Label>
                <Input
                  id="new-lg-end"
                  type="datetime-local"
                  value={newEndLocal}
                  onChange={(e) => setNewEndLocal(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-lg-join-dl" className="text-xs font-semibold">
                  Last Date to Join (Optional)
                </Label>
                <Input
                  id="new-lg-join-dl"
                  type="datetime-local"
                  value={newJoinDeadlineLocal}
                  onChange={(e) => setNewJoinDeadlineLocal(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-lg-exam-dt" className="text-xs font-semibold">
                  Competition Exam Day &amp; Time
                </Label>
                <Input
                  id="new-lg-exam-dt"
                  type="datetime-local"
                  value={newScheduledLocal}
                  onChange={(e) => setNewScheduledLocal(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold">Questions</Label>
                  <Input
                    type="number"
                    min={5}
                    max={50}
                    value={newQCount}
                    onChange={(e) => setNewQCount(Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold">Time (min)</Label>
                  <Input
                    type="number"
                    min={5}
                    max={180}
                    value={newDuration}
                    onChange={(e) => setNewDuration(Number(e.target.value))}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold">Pass (%)</Label>
                  <Input
                    type="number"
                    min={40}
                    max={100}
                    value={newPassPct}
                    onChange={(e) => setNewPassPct(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="new-lg-msg" className="text-xs font-semibold">
                  Invitation Message (Optional)
                </Label>
                <textarea
                  id="new-lg-msg"
                  rows={2}
                  maxLength={320}
                  value={newCustomMsg}
                  onChange={(e) => setNewCustomMsg(e.target.value)}
                  placeholder="Optional custom invite shown to students"
                  className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={creatingLeague}
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={creatingLeague}
                className="gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
              >
                {creatingLeague ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                <span>Create League</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Manual Unlock Dialog */}
      <Dialog
        open={Boolean(unlockTarget)}
        onOpenChange={(open) => {
          if (!open) setUnlockTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Unlock className="h-4 w-4 text-emerald-500" />
              Unlock Navo League Access
            </DialogTitle>
            <DialogDescription>
              Grant immediate competition access to{" "}
              <strong>{unlockTarget?.displayName}</strong> ({unlockTarget?.coursesPassed}/
              {unlockTarget?.requiredCourses} courses, {unlockTarget?.studyDays}/
              {unlockTarget?.requiredDays} days, {unlockTarget?.examsPassed}/
              {unlockTarget?.requiredExams} exams).
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmUnlock} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="unlock-note" className="text-xs font-semibold">
                Optional Admin Note
              </Label>
              <Input
                id="unlock-note"
                value={unlockNote}
                onChange={(e) => setUnlockNote(e.target.value)}
                placeholder="e.g. Approved transfer student"
                maxLength={140}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setUnlockTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={Boolean(togglingUnlockId)}
                className="gap-1.5"
              >
                {togglingUnlockId ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Unlock className="h-4 w-4" />
                )}
                <span>Confirm Unlock</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
