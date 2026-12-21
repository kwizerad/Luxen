"use client";

import { AlertTriangle, Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatKigaliDateTime, type NavoLeagueNotice } from "@/lib/navo-league";
import type { LocFn } from "./league-utils";

interface LeagueNoticesPanelProps {
  notices: NavoLeagueNotice[];
  seenIds: Set<string>;
  onMarkAllRead: () => void;
  loc: LocFn;
}

export function LeagueNoticesPanel({
  notices,
  seenIds,
  onMarkAllRead,
  loc,
}: LeagueNoticesPanelProps) {
  const unreadCount = notices.filter((n) => !seenIds.has(n.id)).length;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Bell className="h-4 w-4 text-amber-500 shrink-0" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
            {loc("Admin Notice History", "Amateka y'Amatangazo", "Historique des avis")}
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            · {notices.length}
          </span>
        </div>
        {unreadCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onMarkAllRead}
            className="min-h-[36px] text-xs gap-1.5 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            <span>
              {loc(
                `Mark ${unreadCount} read`,
                `Bona ${unreadCount}`,
                `Tout lire (${unreadCount})`
              )}
            </span>
          </Button>
        )}
      </div>

      {notices.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
          {loc(
            "No update or removal notices have been posted for this league yet.",
            "Nta tangazo rya vuba cyangwa ryo guhagarika iri rushanwa rirashyirwaho.",
            "Aucun avis de mise à jour ou de suppression pour cette ligue."
          )}
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[320px] overflow-y-auto">
          {notices.map((notice) => {
            const isRemoval = notice.type === "deletion";
            const isUnread = !seenIds.has(notice.id);
            return (
              <div
                key={notice.id}
                className={`px-4 py-3 space-y-1 transition-colors ${
                  isRemoval
                    ? "bg-rose-500/[0.04]"
                    : isUnread
                    ? "bg-amber-500/[0.05]"
                    : ""
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums">
                  {isRemoval ? (
                    <span className="inline-flex items-center gap-1 font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      {loc("Removal Warning", "Iburira ryo Gukuraho", "Avertissement")}
                    </span>
                  ) : (
                    <span className="font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      {loc("Update Notice", "Itangazo ry'Impinduka", "Mise à jour")}
                    </span>
                  )}
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {formatKigaliDateTime(notice.createdAt, true)}
                  </span>
                  {isUnread && (
                    <>
                      <span className="text-slate-400">·</span>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {loc("New", "Gishya", "Nouveau")}
                      </span>
                    </>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 leading-relaxed break-words">
                  {notice.message}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
