"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowUpDown,
  Award,
  BookOpen,
  Clock,
  Download,
  ExternalLink,
  FileWarning,
  Loader2,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  Swords,
  Trophy,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { authFetch } from "@/lib/e2e-crypto";
import { UserFullActionReport } from "@/components/admin/user-full-action-report";
import type {
  AllUserPerformanceRow,
  AllUserPerformanceSummary,
} from "@/app/api/admin/all-user-performance/route";

type SortKey =
  | "name"
  | "examsTaken"
  | "passRate"
  | "avgScore"
  | "bestScore"
  | "lessonsCompleted"
  | "studyDaysCount"
  | "studyTimeSeconds"
  | "totalActionsCount"
  | "lastActivityAt";

function formatDurationCompact(seconds: number): string {
  if (!seconds || seconds <= 0) return "0m";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

function csvEscape(value: string | number | null | undefined): string {
  const str = String(value ?? "");
  return `"${str.replace(/"/g, '""')}"`;
}

export function AllUserPerformanceView() {
  const [users, setUsers] = useState<AllUserPerformanceRow[]>([]);
  const [summary, setSummary] = useState<AllUserPerformanceSummary>({
    totalUsers: 0,
    activeLearners: 0,
    totalExamsTaken: 0,
    overallPassRate: 0,
    platformAvgScore: 0,
    totalLessonsCompleted: 0,
    totalStudyTimeSeconds: 0,
    totalActivitiesLogged: 0,
    qualifiedForLeagueCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "Student" | "Admin">("all");
  const [tierFilter, setTierFilter] = useState<"all" | "high" | "moderate" | "at_risk" | "no_exams">("all");
  const [activityFilter, setActivityFilter] = useState<"all" | "active" | "issues_or_retakes">("all");
  const [leagueFilter, setLeagueFilter] = useState<"all" | "qualified" | "in_progress">("all");
  const [sortKey, setSortKey] = useState<SortKey>("totalActionsCount");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const [selectedUser, setSelectedUser] = useState<AllUserPerformanceRow | null>(null);

  const fetchPerformance = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const res = await authFetch("/api/admin/all-user-performance", {
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to load user performance data");
      }
      setUsers(Array.isArray(json?.users) ? json.users : []);
      if (json?.summary) {
        setSummary(json.summary);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load user performance";
      setError(msg);
      if (isManual) toast.error(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchPerformance(false);
  }, [fetchPerformance]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  };

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = users.filter((u) => {
      if (roleFilter !== "all") {
        const normalizedRole = (u.role || "Student").toLowerCase();
        if (roleFilter === "Admin" && normalizedRole !== "admin") return false;
        if (roleFilter === "Student" && normalizedRole === "admin") return false;
      }

      if (tierFilter !== "all") {
        if (tierFilter === "no_exams" && u.examsTaken > 0) return false;
        if (tierFilter === "high" && (u.examsTaken === 0 || u.avgScore < 70)) return false;
        if (tierFilter === "moderate" && (u.examsTaken === 0 || u.avgScore < 50 || u.avgScore >= 70)) return false;
        if (tierFilter === "at_risk" && (u.examsTaken === 0 || u.avgScore >= 50)) return false;
      }

      if (activityFilter === "active" && u.totalActionsCount === 0) return false;
      if (
        activityFilter === "issues_or_retakes" &&
        u.reportsCount === 0 &&
        u.retakeRequestsCount === 0
      ) {
        return false;
      }

      if (leagueFilter === "qualified" && !u.navoLeagueQualified) return false;
      if (leagueFilter === "in_progress" && u.navoLeagueQualified) return false;

      if (!q) return true;
      return (
        (u.full_name || "").toLowerCase().includes(q) ||
        (u.username || "").toLowerCase().includes(q) ||
        (u.email || "").toLowerCase().includes(q) ||
        (u.phone_number || "").toLowerCase().includes(q)
      );
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === "name") {
        const nameA = (a.full_name || a.username || a.email || "").toLowerCase();
        const nameB = (b.full_name || b.username || b.email || "").toLowerCase();
        cmp = nameA.localeCompare(nameB);
      } else if (sortKey === "lastActivityAt") {
        const msA = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0;
        const msB = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0;
        cmp = msA - msB;
      } else {
        cmp = Number(a[sortKey] || 0) - Number(b[sortKey] || 0);
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return sorted;
  }, [users, searchQuery, roleFilter, tierFilter, activityFilter, leagueFilter, sortKey, sortDir]);

  const handleExportCsv = () => {
    const headers = [
      "Full Name",
      "Username",
      "Email",
      "Phone Number",
      "Role",
      "Exams Taken",
      "Exams Passed",
      "Pass Rate (%)",
      "Average Score (%)",
      "Best Score (%)",
      "Modules Completed",
      "Courses Passed",
      "Lessons Completed",
      "Study Days",
      "Navo League Status",
      "Study Time (min)",
      "Challenges Joined",
      "Challenges Won",
      "Reports",
      "Retake Requests",
      "Logins",
      "Total Activities",
      "Last Active",
    ];
    const rows = filteredAndSorted.map((u) => [
      csvEscape(u.full_name || ""),
      csvEscape(u.username || ""),
      csvEscape(u.email || ""),
      csvEscape(u.phone_number || ""),
      csvEscape(u.role),
      csvEscape(u.examsTaken),
      csvEscape(u.examsPassed),
      csvEscape(u.passRate),
      csvEscape(u.avgScore),
      csvEscape(u.bestScore),
      csvEscape(u.modulesCompleted),
      csvEscape(u.coursesPassedCount),
      csvEscape(u.lessonsCompleted),
      csvEscape(u.studyDaysCount),
      csvEscape(
        u.navoLeagueUnlocked
          ? "Unlocked"
          : u.navoLeagueQualified
          ? "Qualified"
          : "In Progress"
      ),
      csvEscape(Math.round(u.studyTimeSeconds / 60)),
      csvEscape(u.challengesJoined),
      csvEscape(u.challengesWon),
      csvEscape(u.reportsCount),
      csvEscape(u.retakeRequestsCount),
      csvEscape(u.loginsCount),
      csvEscape(u.totalActionsCount),
      csvEscape(u.lastActivityAt || ""),
    ]);

    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `navo_all_user_performance_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Exported user performance report to CSV");
  };

  const renderTierBadge = (u: AllUserPerformanceRow) => {
    if (u.examsTaken === 0) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-muted text-[var(--admin-muted)] border border-[var(--admin-border)]">
          No exams
        </span>
      );
    }
    if (u.avgScore >= 70) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
          {u.avgScore}% avg
        </span>
      );
    }
    if (u.avgScore >= 50) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums bg-amber-500/10 text-amber-500 border border-amber-500/20">
          {u.avgScore}% avg
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums bg-rose-500/10 text-rose-500 border border-rose-500/20">
        {u.avgScore}% avg
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="admin-card p-5 border border-[var(--admin-border)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-indigo-400" />
            <h2 className="text-lg font-bold tracking-tight text-[var(--admin-text)]">
              All User Performance & Activity
            </h2>
          </div>
          <p className="text-xs text-[var(--admin-muted)] mt-1">
            Platform-wide summary of every user&apos;s exam scores, course progress, study hours, challenges, reports, and logins.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchPerformance(true)}
            disabled={refreshing}
            className="rounded-xl bg-[var(--admin-input-bg)] border-[var(--admin-border)] text-[var(--admin-text)]"
          >
            <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={filteredAndSorted.length === 0}
            className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white border-indigo-500 font-semibold"
          >
            <Download className="h-4 w-4 mr-2" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Platform KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          {
            label: "Active Learners",
            value: `${summary.activeLearners} / ${summary.totalUsers}`,
            icon: Users,
            tone: "text-sky-400",
          },
          {
            label: "Total Exams",
            value: summary.totalExamsTaken.toLocaleString(),
            icon: Trophy,
            tone: "text-indigo-400",
          },
          {
            label: "Overall Pass Rate",
            value: `${summary.overallPassRate}%`,
            icon: Award,
            tone: "text-emerald-400",
          },
          {
            label: "Platform Avg Score",
            value: `${summary.platformAvgScore}%`,
            icon: Activity,
            tone: "text-amber-400",
          },
          {
            label: "Lessons Completed",
            value: summary.totalLessonsCompleted.toLocaleString(),
            icon: BookOpen,
            tone: "text-cyan-400",
          },
          {
            label: "Total Study Time",
            value: formatDurationCompact(summary.totalStudyTimeSeconds),
            icon: Clock,
            tone: "text-purple-400",
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="admin-card p-3.5 border border-[var(--admin-border)] flex flex-col justify-between gap-1.5"
            >
              <div className="flex items-center justify-between text-[var(--admin-muted)]">
                <span className="text-[11px] font-semibold uppercase tracking-wider truncate">
                  {kpi.label}
                </span>
                <Icon className={`h-3.5 w-3.5 shrink-0 ${kpi.tone}`} />
              </div>
              <div className="text-xl font-bold tabular-nums text-[var(--admin-text)]">
                {kpi.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter Toolbar */}
      <div className="admin-card p-4 border border-[var(--admin-border)] flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--admin-muted)]" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, username, email, or phone number..."
            className="pl-10 rounded-xl bg-[var(--admin-input-bg)] border-[var(--admin-border)] text-[var(--admin-text)]"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as any)}
            className="h-9 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] text-[var(--admin-text)] px-3 text-xs font-semibold cursor-pointer"
          >
            <option value="all">All Roles</option>
            <option value="Student">Students</option>
            <option value="Admin">Administrators</option>
          </select>

          <select
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value as any)}
            className="h-9 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] text-[var(--admin-text)] px-3 text-xs font-semibold cursor-pointer"
          >
            <option value="all">All Performance Tiers</option>
            <option value="high">High Performers (70%+)</option>
            <option value="moderate">Moderate (50% - 69%)</option>
            <option value="at_risk">Needs Support (&lt; 50%)</option>
            <option value="no_exams">No Exams Taken</option>
          </select>

          <select
            value={activityFilter}
            onChange={(e) => setActivityFilter(e.target.value as any)}
            className="h-9 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] text-[var(--admin-text)] px-3 text-xs font-semibold cursor-pointer"
          >
            <option value="all">All Activity Levels</option>
            <option value="active">With Recorded Activity</option>
            <option value="issues_or_retakes">Reports / Retake Requests</option>
          </select>

          <select
            value={leagueFilter}
            onChange={(e) => setLeagueFilter(e.target.value as any)}
            className="h-9 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] text-[var(--admin-text)] px-3 text-xs font-semibold cursor-pointer"
          >
            <option value="all">All Navo League Status</option>
            <option value="qualified">Navo League Qualified</option>
            <option value="in_progress">Navo League In Progress</option>
          </select>
        </div>
      </div>

      {/* Main Performance Table */}
      <div className="admin-card border border-[var(--admin-border)] overflow-hidden">
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-[var(--admin-muted)]">
            <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
            <p className="text-xs font-medium">Aggregating performance and activity records...</p>
          </div>
        ) : error ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-rose-500">{error}</p>
            <Button variant="outline" size="sm" onClick={() => fetchPerformance(true)}>
              Retry
            </Button>
          </div>
        ) : filteredAndSorted.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-semibold text-[var(--admin-text)]">
              No users match the current filters
            </p>
            <p className="text-xs text-[var(--admin-muted)]">
              Try clearing your search query or switching performance filters.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--admin-border)] bg-[var(--admin-input-bg)]/60 text-[11px] font-bold uppercase tracking-wider text-[var(--admin-muted)]">
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => handleSort("name")}
                      className="inline-flex items-center gap-1 hover:text-[var(--admin-text)] cursor-pointer"
                    >
                      User <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("examsTaken")}
                      className="inline-flex items-center gap-1 hover:text-[var(--admin-text)] cursor-pointer"
                    >
                      Exams <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("passRate")}
                      className="inline-flex items-center gap-1 hover:text-[var(--admin-text)] cursor-pointer"
                    >
                      Pass Rate <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("avgScore")}
                      className="inline-flex items-center gap-1 hover:text-[var(--admin-text)] cursor-pointer"
                    >
                      Avg / Best <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("lessonsCompleted")}
                      className="inline-flex items-center gap-1 hover:text-[var(--admin-text)] cursor-pointer"
                    >
                      Course Progress <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("studyDaysCount")}
                      className="inline-flex items-center gap-1 hover:text-[var(--admin-text)] cursor-pointer"
                    >
                      Navo League <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("studyTimeSeconds")}
                      className="inline-flex items-center gap-1 hover:text-[var(--admin-text)] cursor-pointer"
                    >
                      Study Time <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("totalActionsCount")}
                      className="inline-flex items-center gap-1 hover:text-[var(--admin-text)] cursor-pointer"
                    >
                      Other Activities <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort("lastActivityAt")}
                      className="inline-flex items-center gap-1 hover:text-[var(--admin-text)] cursor-pointer"
                    >
                      Last Active <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--admin-border)] text-xs">
                {filteredAndSorted.map((u) => {
                  const displayName =
                    u.full_name || u.username || u.email?.split("@")[0] || "User";
                  const initials = displayName
                    .split(" ")
                    .map((n) => n[0])
                    .join("")
                    .toUpperCase()
                    .slice(0, 2);

                  return (
                    <tr
                      key={u.id}
                      onClick={() => setSelectedUser(u)}
                      className="hover:bg-[var(--admin-hover-bg)]/60 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <Avatar className="h-8 w-8 border border-[var(--admin-border)] shrink-0">
                            {u.avatar_url && <AvatarImage src={u.avatar_url} alt={displayName} />}
                            <AvatarFallback className="text-[11px] font-bold">
                              {initials}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--admin-text)] truncate flex items-center gap-1.5">
                              <span className="truncate">{displayName}</span>
                              {u.role.toLowerCase() === "admin" && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-purple-500/10 text-purple-400 border border-purple-500/20">
                                  Admin
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--admin-muted)] truncate">
                              {u.email || (u.username ? `@${u.username}` : "No email")}
                            </div>
                            {u.phone_number && (
                              <div className="text-[11px] text-emerald-500 font-mono tabular-nums flex items-center gap-1 mt-0.5">
                                <Phone className="h-2.5 w-2.5" />
                                {u.phone_number}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 tabular-nums">
                        <div className="font-semibold text-[var(--admin-text)]">
                          {u.examsTaken}
                        </div>
                        <div className="text-[11px] text-[var(--admin-muted)]">
                          {u.examsPassed} pass · {u.examsFailed} fail
                        </div>
                      </td>

                      <td className="py-3 px-3 tabular-nums">
                        <span
                          className={`font-bold ${
                            u.examsTaken === 0
                              ? "text-[var(--admin-muted)]"
                              : u.passRate >= 60
                              ? "text-emerald-500"
                              : u.passRate >= 40
                              ? "text-amber-500"
                              : "text-rose-500"
                          }`}
                        >
                          {u.examsTaken > 0 ? `${u.passRate}%` : "—"}
                        </span>
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex flex-col gap-1 items-start">
                          {renderTierBadge(u)}
                          {u.examsTaken > 0 && (
                            <span className="text-[11px] text-[var(--admin-muted)] tabular-nums">
                              Best: {u.bestScore}%
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 tabular-nums">
                        <div className="font-semibold text-[var(--admin-text)]">
                          {u.lessonsCompleted} lessons
                        </div>
                        <div className="text-[11px] text-[var(--admin-muted)]">
                          {u.coursesPassedCount} courses passed
                        </div>
                      </td>

                      <td className="py-3 px-3 tabular-nums">
                        <div className="flex flex-col gap-1 items-start">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                              u.navoLeagueUnlocked
                                ? "bg-indigo-500/10 text-indigo-400 border-indigo-500/20"
                                : u.navoLeagueQualified
                                ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20"
                                : "bg-muted text-[var(--admin-muted)] border-[var(--admin-border)]"
                            }`}
                          >
                            {u.navoLeagueUnlocked
                              ? "Unlocked"
                              : u.navoLeagueQualified
                              ? "Qualified"
                              : "In Progress"}
                          </span>
                          <span className="text-[11px] text-[var(--admin-muted)]">
                            {u.studyDaysCount} study {u.studyDaysCount === 1 ? "day" : "days"}
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-3 tabular-nums font-medium text-[var(--admin-text)]">
                        {formatDurationCompact(u.studyTimeSeconds)}
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--admin-muted)] tabular-nums">
                          <span title="Group Challenges Joined" className="inline-flex items-center gap-1">
                            <Swords className="h-3 w-3 text-indigo-400" />
                            {u.challengesJoined}
                          </span>
                          <span title="Reports Submitted" className="inline-flex items-center gap-1">
                            <FileWarning className="h-3 w-3 text-amber-400" />
                            {u.reportsCount}
                          </span>
                          <span title="Retake Requests" className="inline-flex items-center gap-1">
                            <RotateCcw className="h-3 w-3 text-sky-400" />
                            {u.retakeRequestsCount}
                          </span>
                          <span title="Logins Recorded" className="inline-flex items-center gap-1">
                            <Activity className="h-3 w-3 text-emerald-400" />
                            {u.loginsCount}
                          </span>
                        </div>
                        <div className="text-[10px] text-[var(--admin-muted)] mt-0.5 tabular-nums">
                          {u.totalActionsCount} total logged
                        </div>
                      </td>

                      <td className="py-3 px-3 text-[11px] text-[var(--admin-muted)] whitespace-nowrap">
                        {u.lastActivityAt
                          ? formatDistanceToNow(new Date(u.lastActivityAt), { addSuffix: true })
                          : "Never"}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedUser(u);
                          }}
                          className="h-7 px-2.5 text-[11px] rounded-lg bg-[var(--admin-input-bg)] border-[var(--admin-border)]"
                        >
                          Full Report
                          <ExternalLink className="h-3 w-3 ml-1" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Full Action & Performance Drill-Down Modal */}
      <Dialog open={!!selectedUser} onOpenChange={(open) => !open && setSelectedUser(null)}>
        <DialogContent className="max-w-5xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Award className="h-5 w-5 text-indigo-500" />
              {selectedUser?.full_name || selectedUser?.username || selectedUser?.email || "User"} — Performance & Activity Report
            </DialogTitle>
            <DialogDescription>
              Complete chronological audit of exams, course lessons, group challenges, reports, devices, and login sessions.
            </DialogDescription>
          </DialogHeader>
          {selectedUser && (
            <UserFullActionReport
              userId={selectedUser.id}
              userFallback={selectedUser}
              onRefreshParent={() => fetchPerformance(true)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
