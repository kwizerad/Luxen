"use client";

import { useState } from "react";
import { Archive, ChevronDown, ChevronUp, Crown, Medal } from "lucide-react";
import { formatKigaliDateTime, type NavoLeagueArchive } from "@/lib/navo-league";
import { formatDuration, type LocFn } from "./league-utils";

interface LeagueArchivePanelProps {
  archives: NavoLeagueArchive[];
  loc: LocFn;
}

export function LeagueArchivePanel({ archives, loc }: LeagueArchivePanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(
    archives[0]?.archiveId || null
  );

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Archive className="h-4 w-4 text-amber-500 shrink-0" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
            {loc("Past Seasons Archive", "Amateka y'Ibihe Byashize", "Archives des saisons")}
          </h3>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {archives.length}
        </span>
      </div>

      {archives.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
          {loc(
            "No completed or archived seasons yet. Standings and winners are saved here automatically.",
            "Nta bihe by'amarushanwa byashize birabikwa. Amanota n'abatsinze bizajya bibikwa hano.",
            "Aucune saison archivée pour le moment. Les classements sont conservés ici automatiquement."
          )}
        </div>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {archives.map((arc) => {
            const open = expandedId === arc.archiveId;
            return (
              <div key={arc.archiveId} className="px-4 py-3.5 space-y-2.5">
                <button
                  type="button"
                  onClick={() => setExpandedId(open ? null : arc.archiveId)}
                  className="w-full min-h-[40px] flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {arc.seasonName}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        · {formatKigaliDateTime(arc.archivedAt, true)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {arc.totalParticipants}{" "}
                      {loc("participants", "abitabiriye", "participants")} ·{" "}
                      {arc.totalWinners}{" "}
                      {loc("winner(s)", "abatsinze", "gagnant(s)")} ·{" "}
                      {arc.requiredCourses} {loc("courses", "amasomo", "cours")} ·{" "}
                      {arc.requiredDays} {loc("days", "iminsi", "jours")}
                      {arc.requiredExams > 0
                        ? ` · ${arc.requiredExams} ${loc("exams", "ibizamini", "examens")}`
                        : ""}
                    </p>
                  </div>
                  {open ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                </button>

                {open && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    {arc.removalMessage && (
                      <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed break-words">
                        {loc("Closing note:", "Ubutumwa bwo gusoza:", "Note de clôture :")}{" "}
                        {arc.removalMessage}
                      </p>
                    )}

                    {arc.leaderboard.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {loc(
                          "No final exam scores were recorded in this season.",
                          "Nta manota y'ikizamini yanditswe muri iki gihe.",
                          "Aucun score final enregistré pour cette saison."
                        )}
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                        {arc.leaderboard.slice(0, 10).map((entry, idx) => {
                          const rank = idx + 1;
                          return (
                            <div
                              key={entry.id}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`w-6 h-6 rounded-md text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                                    rank === 1
                                      ? "bg-amber-500 text-white"
                                      : rank === 2
                                      ? "bg-slate-400 text-white"
                                      : rank === 3
                                      ? "bg-orange-700 text-white"
                                      : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                                  }`}
                                >
                                  {rank <= 3 ? (
                                    <Medal className="h-3 w-3" />
                                  ) : (
                                    `#${rank}`
                                  )}
                                </span>
                                <span className="font-semibold text-slate-900 dark:text-white truncate">
                                  {entry.displayName}
                                </span>
                                {entry.passed && (
                                  <Crown className="h-3 w-3 text-amber-500 shrink-0" />
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                                <span className="font-bold text-slate-900 dark:text-white">
                                  {entry.bestScore}%
                                </span>
                                <span>·</span>
                                <span>{formatDuration(entry.bestDurationSeconds)}</span>
                              </div>
                            </div>
                          );
                        })}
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
  );
}
