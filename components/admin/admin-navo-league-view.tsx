"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  Lock,
  Medal,
  RefreshCw,
  RotateCcw,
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { authFetch } from "@/lib/e2e-crypto";
import {
  getCurrentKigaliMonthStartIso,
  getDefaultNavoLeagueInviteMessage,
  getParticipationPeriodState,
  type NavoLeagueAdminStudentRow,
  type NavoLeagueConfig,
  type NavoLeagueLeaderboardEntry,
  type NavoLeaguePeriodState,
} from "@/lib/navo-league";

type StudentFilter = "all" | "qualified" | "in_progress" | "not_joined" | "winners";

interface AdminWorkspaceResponse {
  config: NavoLeagueConfig;
  period?: NavoLeaguePeriodState;
  serverNow: string;
  students: NavoLeagueAdminStudentRow[];
  leaderboard: NavoLeagueLeaderboardEntry[];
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

export function AdminNavoLeagueView() {
  const [workspace, setWorkspace] = useState<AdminWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Rules & schedule form state
  const [enabled, setEnabled] = useState(true);
  const [seasonName, setSeasonName] = useState("Navo League Championship");
  const [requiredCourses, setRequiredCourses] = useState(6);
  const [requiredDays, setRequiredDays] = useState(6);
  const [qualificationMonths, setQualificationMonths] = useState(1);
  const [periodStartLocal, setPeriodStartLocal] = useState("");
  const [customMessage, setCustomMessage] = useState("");
  const [scheduledLocal, setScheduledLocal] = useState("");
  const [questionCount, setQuestionCount] = useState(20);
  const [durationMinutes, setDurationMinutes] = useState(20);
  const [passingPercentage, setPassingPercentage] = useState(70);
  const [savingConfig, setSavingConfig] = useState(false);
  const [togglingVisibility, setTogglingVisibility] = useState(false);

  // Student filters
  const [filter, setFilter] = useState<StudentFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Unlock modal state
  const [unlockTarget, setUnlockTarget] = useState<NavoLeagueAdminStudentRow | null>(null);
  const [unlockNote, setUnlockNote] = useState("");
  const [togglingUnlockId, setTogglingUnlockId] = useState<string | null>(null);

  // Season reset & leaderboard moderation state
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [newSeasonName, setNewSeasonName] = useState("");
  const [resettingSeason, setResettingSeason] = useState(false);
  const [removingEntryId, setRemovingEntryId] = useState<string | null>(null);

  const applyWorkspace = useCallback((data: AdminWorkspaceResponse) => {
    setWorkspace(data);
    if (data?.config) {
      setEnabled(Boolean(data.config.enabled));
      setSeasonName(data.config.seasonName || "Navo League Championship");
      setRequiredCourses(Number(data.config.requiredCourses || 6));
      setRequiredDays(Number(data.config.requiredDays || 6));
      setQualificationMonths(Math.max(1, Number(data.config.qualificationMonths || 1)));
      setPeriodStartLocal(
        isoToLocalDatetimeInput(data.config.periodStartAt || data.period?.periodStartAt)
      );
      setCustomMessage(data.config.customMessage || "");
      setScheduledLocal(isoToLocalDatetimeInput(data.config.scheduledAt));
      setQuestionCount(Number(data.config.questionCount || 20));
      setDurationMinutes(Number(data.config.durationMinutes || 20));
      setPassingPercentage(Number(data.config.passingPercentage || 70));
    }
  }, []);

  const loadWorkspace = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await authFetch("/api/admin/navo-league", { cache: "no-store" });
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
    [applyWorkspace]
  );

  useEffect(() => {
    void loadWorkspace(false);
  }, [loadWorkspace]);

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const scheduledAt = scheduledLocal.trim()
        ? localDatetimeInputToIso(scheduledLocal)
        : null;
      if (scheduledLocal.trim() && !scheduledAt) {
        throw new Error("Invalid scheduled date and time");
      }

      const periodStartAt = periodStartLocal.trim()
        ? localDatetimeInputToIso(periodStartLocal)
        : null;
      if (periodStartLocal.trim() && !periodStartAt) {
        throw new Error("Invalid qualification period start date");
      }

      const res = await authFetch("/api/admin/navo-league", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled,
          seasonName: seasonName.trim() || "Navo League Championship",
          requiredCourses: Math.max(1, Math.min(50, Math.round(Number(requiredCourses) || 6))),
          requiredDays: Math.max(1, Math.min(365, Math.round(Number(requiredDays) || 6))),
          qualificationMonths: Math.max(
            1,
            Math.min(24, Math.round(Number(qualificationMonths) || 1))
          ),
          ...(periodStartAt ? { periodStartAt } : {}),
          customMessage: customMessage.trim() || null,
          scheduledAt,
          questionCount: Math.max(5, Math.min(50, Math.round(Number(questionCount) || 20))),
          durationMinutes: Math.max(5, Math.min(180, Math.round(Number(durationMinutes) || 20))),
          passingPercentage: Math.max(40, Math.min(100, Math.round(Number(passingPercentage) || 70))),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to save Navo League rules");
      }
      if (json?.workspace) {
        applyWorkspace(json.workspace);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
        window.dispatchEvent(new CustomEvent("system-config-updated"));
      }
      toast.success("Navo League rules and schedule saved!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save configuration");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleEnabled = async (nextEnabled: boolean) => {
    const previous = enabled;
    setEnabled(nextEnabled);
    setTogglingVisibility(true);
    try {
      const res = await authFetch("/api/admin/navo-league", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to update Navo League visibility");
      }
      if (json?.workspace) {
        applyWorkspace(json.workspace);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-league-config-updated"));
        window.dispatchEvent(new CustomEvent("system-config-updated"));
      }
      toast.success(
        nextEnabled
          ? "Navo League is now ON and visible in the Student panel."
          : "Navo League is now OFF and hidden from the Student panel."
      );
    } catch (err) {
      setEnabled(previous);
      toast.error(err instanceof Error ? err.message : "Failed to toggle Navo League");
    } finally {
      setTogglingVisibility(false);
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
      const res = await authFetch(
        `/api/admin/navo-league?entryId=${encodeURIComponent(entryId)}`,
        { method: "DELETE" }
      );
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

  const handleResetSeason = async () => {
    setResettingSeason(true);
    try {
      const qp = new URLSearchParams({ resetSeason: "true" });
      if (newSeasonName.trim()) {
        qp.set("seasonName", newSeasonName.trim());
      }
      const res = await authFetch(`/api/admin/navo-league?${qp.toString()}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to reset season");
      }
      if (json?.workspace) {
        applyWorkspace(json.workspace);
      }
      setResetDialogOpen(false);
      setNewSeasonName("");
      toast.success("New Navo League season started!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to reset season");
    } finally {
      setResettingSeason(false);
    }
  };

  const filteredStudents = useMemo(() => {
    const list = workspace?.students || [];
    const byStatus = list.filter((s) => {
      if (filter === "qualified") return s.isQualified;
      if (filter === "in_progress") return s.hasJoined && !s.isQualified;
      if (filter === "not_joined") return !s.hasJoined;
      if (filter === "winners") return s.isWinner;
      return true;
    });
    const q = searchQuery.trim().toLowerCase();
    if (!q) return byStatus;
    return byStatus.filter(
      (s) =>
        s.displayName.toLowerCase().includes(q) ||
        (s.username && s.username.toLowerCase().includes(q)) ||
        (s.email && s.email.toLowerCase().includes(q)) ||
        (s.phoneNumber && s.phoneNumber.toLowerCase().includes(q))
    );
  }, [workspace?.students, filter, searchQuery]);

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
  const draftPeriodStartIso =
    localDatetimeInputToIso(periodStartLocal) ||
    workspace?.config?.periodStartAt ||
    workspace?.period?.periodStartAt ||
    getCurrentKigaliMonthStartIso();
  const previewPeriod = getParticipationPeriodState({
    qualificationMonths,
    periodStartAt: draftPeriodStartIso,
  });
  const defaultInvitePreview = getDefaultNavoLeagueInviteMessage("English", {
    seasonName: seasonName.trim() || "Navo League Championship",
    requiredCourses,
    requiredDays,
    qualificationMonths,
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-500 flex items-center justify-center shrink-0">
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-[var(--admin-text)] tracking-tight">
                Navo League Workspace
              </h1>
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                  previewPeriod.isEnded
                    ? "bg-rose-500/10 text-rose-500 border-rose-500/30"
                    : "bg-emerald-500/10 text-emerald-500 border-emerald-500/30"
                }`}
              >
                {previewPeriod.isEnded
                  ? `Participation Ended · ${new Date(previewPeriod.periodEndAt).toLocaleDateString()}`
                  : `${previewPeriod.qualificationMonths}-Month Window · Ends ${new Date(
                      previewPeriod.periodEndAt
                    ).toLocaleDateString()}`}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[var(--admin-muted)]">
              Configure qualification thresholds, month period cutoff, dashboard invitation message, and manage winners.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-center">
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
              disabled={togglingVisibility}
              onCheckedChange={(checked) => void handleToggleEnabled(checked)}
            />
            <Label
              htmlFor="navo-league-header-toggle"
              className="text-xs font-semibold cursor-pointer select-none whitespace-nowrap"
            >
              {togglingVisibility
                ? "Updating..."
                : enabled
                ? "Student Panel: ON"
                : "Student Panel: OFF (Hidden)"}
            </Label>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadWorkspace(true)}
            disabled={refreshing}
            className="gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setNewSeasonName("");
              setResetDialogOpen(true);
            }}
            className="gap-1.5 text-rose-500 border-rose-500/30 hover:bg-rose-500/10"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>New Season</span>
          </Button>
        </div>
      </div>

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
            <div key={kpi.label} className="admin-card p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--admin-muted)]">
                  {kpi.label}
                </p>
                <p className="text-2xl font-bold font-mono tabular-nums text-[var(--admin-text)] mt-1">
                  {kpi.val}
                </p>
              </div>
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${kpi.accent}`}>
                <KpiIcon className="h-4 w-4" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Rules, Qualification Thresholds & Schedule Form */}
      <form onSubmit={handleSaveRules} className="admin-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--admin-border)]">
          <div>
            <h2 className="text-base font-bold text-[var(--admin-text)]">
              Qualification Rules &amp; Competition Schedule
            </h2>
            <p className="text-xs text-[var(--admin-muted)]">
              Students must explicitly join Navo League before qualifying (and may quit anytime). Courses Passed and Learning Days count from the start of the month. Turn OFF to hide from all students.
            </p>
          </div>

          <div className="flex items-center gap-3 px-3.5 py-2 rounded-xl bg-[var(--admin-input-bg)] border border-[var(--admin-border)]">
            <Switch
              id="navo-league-enabled"
              checked={enabled}
              disabled={togglingVisibility}
              onCheckedChange={(checked) => void handleToggleEnabled(checked)}
            />
            <Label htmlFor="navo-league-enabled" className="text-xs font-semibold cursor-pointer">
              {enabled ? "Navo League ON (Visible)" : "Navo League OFF (Hidden from Students)"}
            </Label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="nl-season-name" className="text-xs font-semibold">
              Season Name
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

          <div className="space-y-1.5 md:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="nl-schedule" className="text-xs font-semibold flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-amber-500" />
                <span>Competition Date &amp; Time</span>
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
              {scheduledLocal
                ? "Students see a live countdown timer until this date & time."
                : "Leave blank to keep the competition exam open immediately for qualified students."}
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

          <div className="space-y-1.5">
            <Label htmlFor="nl-months" className="text-xs font-semibold">
              Qualification Period (Months)
            </Label>
            <Input
              id="nl-months"
              type="number"
              min={1}
              max={24}
              value={qualificationMonths}
              onChange={(e) => setQualificationMonths(Number(e.target.value))}
              required
            />
            <p className="text-[11px] text-[var(--admin-muted)]">
              Defaults to 1 month. Participation ends automatically when the month period ends.
            </p>
          </div>

          <div className="space-y-1.5 md:col-span-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="nl-period-start" className="text-xs font-semibold flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-emerald-500" />
                <span>Qualification Period Start</span>
              </Label>
              <div className="flex items-center gap-3 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setPeriodStartLocal(isoToLocalDatetimeInput(getCurrentKigaliMonthStartIso()))}
                  className="text-[var(--admin-accent)] hover:underline cursor-pointer"
                >
                  Start of This Month
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodStartLocal(isoToLocalDatetimeInput(new Date().toISOString()))}
                  className="text-emerald-500 hover:underline cursor-pointer"
                >
                  Restart From Now
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <Input
                id="nl-period-start"
                type="datetime-local"
                value={periodStartLocal}
                onChange={(e) => setPeriodStartLocal(e.target.value)}
              />
              <div
                className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                  previewPeriod.isEnded
                    ? "border-rose-500/30 bg-rose-500/10 text-rose-500"
                    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                }`}
              >
                <span className="font-semibold">
                  {previewPeriod.isEnded ? "Participation Ended" : "Period Ends"}:
                </span>
                <span className="font-mono tabular-nums">
                  {new Date(previewPeriod.periodEndAt).toLocaleString()}
                </span>
              </div>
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
                  Reset to Default Message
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
              className="flex min-h-[68px] w-full rounded-md border border-[var(--admin-border)] bg-[var(--admin-input-bg)] px-3 py-2 text-xs text-[var(--admin-text)] placeholder:text-[var(--admin-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent)]"
            />
            <p className="text-[11px] text-[var(--admin-muted)]">
              Displayed on the student Dashboard &amp; notification asking users to join Navo League when ON. Leave blank to show the localized default message above.
            </p>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-[var(--admin-border)]">
          <Button type="submit" disabled={savingConfig} className="gap-1.5">
            {savingConfig ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            <span>Save Navo League Settings</span>
          </Button>
        </div>
      </form>

      {/* Main Split: Student Progress Review Table + Winners Standings */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Student Progress & Manual Unlock Review */}
        <section className="xl:col-span-8 admin-card overflow-hidden flex flex-col">
          <div className="p-4 sm:p-5 border-b border-[var(--admin-border)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[var(--admin-text)]">
                  Student Progress &amp; Qualification Review
                </h2>
                <p className="text-xs text-[var(--admin-muted)]">
                  Filter Qualified, In Progress, Not Joined, or Winners and manually unlock or revoke access.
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

            <div className="relative">
              <Search className="h-4 w-4 text-[var(--admin-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student by name, username, email, or phone..."
                className="pl-9 h-9 text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--admin-border)] text-[11px] uppercase tracking-wider text-[var(--admin-muted)] bg-[var(--admin-input-bg)]/60">
                  <th className="py-3 px-4 font-semibold">Student</th>
                  <th className="py-3 px-3 font-semibold">Courses</th>
                  <th className="py-3 px-3 font-semibold">Study Days</th>
                  <th className="py-3 px-3 font-semibold min-w-[140px]">Readiness</th>
                  <th className="py-3 px-3 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--admin-border)]">
                {filteredStudents.length > 0 ? (
                  filteredStudents.map((st) => {
                    const isBusy = togglingUnlockId === st.userId;
                    return (
                      <tr
                        key={st.userId}
                        className="hover:bg-[var(--admin-hover-bg)]/50 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5 min-w-[170px]">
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
                      colSpan={6}
                      className="py-10 text-center text-xs text-[var(--admin-muted)]"
                    >
                      No students match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right: Season Winners & Standings Moderation */}
        <section className="xl:col-span-4 admin-card overflow-hidden flex flex-col">
          <div className="p-4 sm:p-5 border-b border-[var(--admin-border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-500" />
              <h2 className="text-base font-bold text-[var(--admin-text)]">
                Season Winners &amp; Standings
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
                <p>No competition scores recorded yet for this season.</p>
              </div>
            )}
          </div>
        </section>
      </div>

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
              Grant immediate Navo League competition access to{" "}
              <strong>{unlockTarget?.displayName}</strong> ({unlockTarget?.coursesPassed}/
              {unlockTarget?.requiredCourses} courses, {unlockTarget?.studyDays}/
              {unlockTarget?.requiredDays} study days).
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

      {/* New Season Reset Confirmation */}
      <AlertDialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start a New Navo League Season?</AlertDialogTitle>
            <AlertDialogDescription>
              This switches to a fresh season ID and clears the active season standings so students compete cleanly in the new round.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5 py-2">
            <Label htmlFor="new-season-name" className="text-xs font-semibold">
              New Season Title (Optional)
            </Label>
            <Input
              id="new-season-name"
              value={newSeasonName}
              onChange={(e) => setNewSeasonName(e.target.value)}
              placeholder={seasonName || "Navo League Championship"}
              maxLength={120}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resettingSeason}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleResetSeason();
              }}
              disabled={resettingSeason}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {resettingSeason ? "Starting..." : "Start New Season"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
