"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  Power,
  Send,
  ShieldAlert,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { authFetch } from "@/lib/e2e-crypto";
import { formatKigaliDateTime } from "@/lib/navo-league";
import type {
  HardAlertAdminItem,
  HardAlertSeverity,
  HardAlertTarget,
} from "@/lib/hard-notifications";

interface AdminHardAlertsOverview {
  alerts: HardAlertAdminItem[];
  pushConfigured: boolean;
  totalSubscribedUsers: number;
  totalSubscribedDevices: number;
}

export function AdminHardAlertsPanel({ readOnly = false }: { readOnly?: boolean }) {
  const [overview, setOverview] = useState<AdminHardAlertsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedAcksId, setExpandedAcksId] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [severity, setSeverity] = useState<HardAlertSeverity>("warning");
  const [target, setTarget] = useState<HardAlertTarget>("student");
  const [actionUrl, setActionUrl] = useState("/dashboard");
  const [actionLabel, setActionLabel] = useState("");
  const [playSound, setPlaySound] = useState(true);
  const [sendPush, setSendPush] = useState(true);

  const loadOverview = useCallback(async () => {
    try {
      const res = await authFetch("/api/admin/notifications/hard-alerts", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as AdminHardAlertsOverview | null;
      if (data) setOverview(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || sending || !title.trim() || !message.trim()) return;
    setSending(true);
    try {
      const res = await authFetch("/api/admin/notifications/hard-alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          message: message.trim(),
          severity,
          target,
          actionUrl: actionUrl.trim() || null,
          actionLabel: actionLabel.trim() || null,
          playSound,
          sendPush,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to publish hard alert");
      }
      if (json?.overview) setOverview(json.overview);
      setTitle("");
      setMessage("");
      setActionLabel("");
      const pushRes = json?.pushResult;
      if (sendPush && pushRes?.configured) {
        toast.success(
          `Hard alert published! Web Push sent to ${pushRes.sent} device(s)${
            pushRes.failed ? ` (${pushRes.failed} failed)` : ""
          }.`
        );
      } else if (sendPush && pushRes && !pushRes.configured) {
        toast.success(
          "Hard alert published in-app! Add VAPID keys in environment variables to also deliver background Web Push."
        );
      } else {
        toast.success("Hard alert published!");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to publish hard alert");
    } finally {
      setSending(false);
    }
  };

  const handleToggleActive = async (alert: HardAlertAdminItem) => {
    if (readOnly || busyId) return;
    setBusyId(alert.id);
    try {
      const res = await authFetch("/api/admin/notifications/hard-alerts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alertId: alert.id, active: !alert.active }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || "Failed to update alert");
      if (json?.overview) setOverview(json.overview);
      toast.success(!alert.active ? "Alert reactivated." : "Alert paused.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update alert");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (alertId: string) => {
    if (readOnly || busyId) return;
    setBusyId(alertId);
    try {
      const res = await authFetch(
        `/api/admin/notifications/hard-alerts?id=${encodeURIComponent(alertId)}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error || "Failed to delete alert");
      if (json?.overview) setOverview(json.overview);
      toast.success("Hard alert deleted.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete alert");
    } finally {
      setBusyId(null);
    }
  };

  const alerts = overview?.alerts || [];

  return (
    <div className="admin-card overflow-hidden">
      <div className="p-4 sm:p-6 border-b border-[var(--admin-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--admin-text)]">
              Hard Alerts &amp; Web Push
            </h2>
            <p className="text-xs text-[var(--admin-muted)]">
              Publish blocking in-app alerts that require &ldquo;I Understand&rdquo; read receipts, paired with background device push notifications.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] px-3 py-1.5 font-medium tabular-nums text-[var(--admin-text)]">
            <Users className="h-3.5 w-3.5 text-emerald-500" />
            {overview?.totalSubscribedUsers ?? 0} user(s) · {overview?.totalSubscribedDevices ?? 0} device(s)
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-semibold ${
              overview?.pushConfigured
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                : "border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400"
            }`}
          >
            <BellRing className="h-3.5 w-3.5" />
            {overview?.pushConfigured ? "Web Push Ready" : "Push Keys Missing"}
          </span>
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-6">
        <form onSubmit={handleSend} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="hard-alert-input-title" className="text-xs font-semibold">
                Alert Title *
              </Label>
              <Input
                id="hard-alert-input-title"
                value={title}
                maxLength={140}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Exam Schedule Change — Read Immediately"
                disabled={sending || readOnly}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="hard-alert-severity" className="text-xs font-semibold">
                  Severity
                </Label>
                <select
                  id="hard-alert-severity"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as HardAlertSeverity)}
                  disabled={sending || readOnly}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="warning">Warning (Amber)</option>
                  <option value="critical">Critical (Red)</option>
                  <option value="info">Notice (Green)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="hard-alert-target" className="text-xs font-semibold">
                  Audience
                </Label>
                <select
                  id="hard-alert-target"
                  value={target}
                  onChange={(e) => setTarget(e.target.value as HardAlertTarget)}
                  disabled={sending || readOnly}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="student">Students Only</option>
                  <option value="all">Everyone</option>
                  <option value="admin">Admins Only</option>
                </select>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="hard-alert-input-msg" className="text-xs font-semibold">
              Alert Message *
            </Label>
            <Textarea
              id="hard-alert-input-msg"
              rows={3}
              maxLength={1000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write the exact details students must read and acknowledge..."
              disabled={sending || readOnly}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="hard-alert-url" className="text-xs font-semibold">
                Action Link (Optional)
              </Label>
              <Input
                id="hard-alert-url"
                value={actionUrl}
                onChange={(e) => setActionUrl(e.target.value)}
                placeholder="/dashboard"
                disabled={sending || readOnly}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hard-alert-label" className="text-xs font-semibold">
                Button Label (Optional)
              </Label>
              <Input
                id="hard-alert-label"
                value={actionLabel}
                maxLength={48}
                onChange={(e) => setActionLabel(e.target.value)}
                placeholder="e.g. Open Navo League"
                disabled={sending || readOnly}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--admin-border)]">
            <div className="flex flex-wrap items-center gap-5">
              <div className="flex items-center gap-2">
                <Switch
                  id="hard-alert-sound"
                  checked={playSound}
                  onCheckedChange={setPlaySound}
                  disabled={sending || readOnly}
                />
                <Label htmlFor="hard-alert-sound" className="text-xs cursor-pointer">
                  Chime &amp; vibrate
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="hard-alert-push"
                  checked={sendPush}
                  onCheckedChange={setSendPush}
                  disabled={sending || readOnly}
                />
                <Label htmlFor="hard-alert-push" className="text-xs cursor-pointer">
                  Also send Web Push
                </Label>
              </div>
            </div>

            <Button
              type="submit"
              disabled={sending || readOnly || !title.trim() || !message.trim()}
              className={`gap-2 rounded-xl text-white ${
                severity === "critical"
                  ? "bg-rose-600 hover:bg-rose-700"
                  : severity === "warning"
                  ? "bg-amber-600 hover:bg-amber-700"
                  : "bg-emerald-600 hover:bg-emerald-700"
              }`}
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span>Publish Hard Alert</span>
            </Button>
          </div>
        </form>

        {/* Active & Recent Hard Alerts + Read Receipts */}
        <div className="space-y-3 pt-4 border-t border-[var(--admin-border)]">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--admin-muted)]">
            Published Alerts &amp; Read Receipts ({alerts.length})
          </h3>

          {loading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-[var(--admin-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading alerts...
            </div>
          ) : alerts.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--admin-muted)] border border-dashed border-[var(--admin-border)] rounded-xl">
              No hard alerts published yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {alerts.map((alert) => {
                const isExpanded = expandedAcksId === alert.id;
                const SevIcon =
                  alert.severity === "critical"
                    ? ShieldAlert
                    : alert.severity === "warning"
                    ? AlertTriangle
                    : Info;
                return (
                  <div
                    key={alert.id}
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      alert.active
                        ? alert.severity === "critical"
                          ? "border-rose-500/40 bg-rose-500/[0.04]"
                          : alert.severity === "warning"
                          ? "border-amber-500/40 bg-amber-500/[0.04]"
                          : "border-emerald-500/35 bg-emerald-500/[0.04]"
                        : "border-[var(--admin-border)] bg-[var(--admin-input-bg)]/50 opacity-75"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <SevIcon
                            className={`h-4 w-4 shrink-0 ${
                              alert.severity === "critical"
                                ? "text-rose-500"
                                : alert.severity === "warning"
                                ? "text-amber-500"
                                : "text-emerald-500"
                            }`}
                          />
                          <span className="text-sm font-bold text-[var(--admin-text)] break-words">
                            {alert.title}
                          </span>
                          <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 text-[var(--admin-muted)]">
                            {alert.target}
                          </span>
                          {!alert.active && (
                            <span className="text-[10px] font-semibold uppercase text-[var(--admin-muted)]">
                              · Paused
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--admin-muted)] whitespace-pre-line break-words">
                          {alert.message}
                        </p>
                        <p className="text-[11px] font-mono text-[var(--admin-muted)] tabular-nums">
                          {formatKigaliDateTime(alert.createdAt, true)} ·{" "}
                          {alert.sendPush ? "Push enabled" : "In-app only"}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setExpandedAcksId(isExpanded ? null : alert.id)}
                          className="min-h-[34px] px-2.5 rounded-lg border border-[var(--admin-border)] bg-background hover:bg-muted text-xs font-semibold inline-flex items-center gap-1.5 tabular-nums cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                          <span>{alert.ackCount}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={readOnly || busyId === alert.id}
                          onClick={() => void handleToggleActive(alert)}
                          title={alert.active ? "Pause alert" : "Reactivate alert"}
                          className="h-[34px] px-2.5"
                        >
                          <Power className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={readOnly || busyId === alert.id}
                          onClick={() => void handleDelete(alert.id)}
                          title="Delete alert"
                          className="h-[34px] px-2.5 text-rose-500 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pt-2 border-t border-[var(--admin-border)] space-y-1.5">
                        {alert.recentAcks.length === 0 ? (
                          <p className="text-[11px] text-[var(--admin-muted)]">
                            No acknowledgments recorded yet.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                            {alert.recentAcks.map((ack) => (
                              <div
                                key={ack.userId}
                                className="flex items-center justify-between gap-2 rounded-lg bg-background/70 border border-[var(--admin-border)] px-2.5 py-1.5 text-[11px]"
                              >
                                <span className="font-medium truncate text-[var(--admin-text)]">
                                  {ack.userName}
                                </span>
                                <span className="text-[var(--admin-muted)] font-mono tabular-nums shrink-0">
                                  {formatKigaliDateTime(ack.acknowledgedAt, true)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
