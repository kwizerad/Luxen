"use client";

import { ArrowRightLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatKigaliDate, type NavoLeagueSummary } from "@/lib/navo-league";
import type { LocFn } from "./league-utils";

interface LeagueSwitchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentLeague: NavoLeagueSummary | null;
  targetLeague: NavoLeagueSummary | null;
  busy: boolean;
  onConfirmSwitch: () => void;
  loc: LocFn;
}

export function LeagueSwitchDialog({
  open,
  onOpenChange,
  currentLeague,
  targetLeague,
  busy,
  onConfirmSwitch,
  loc,
}: LeagueSwitchDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="pr-10">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ArrowRightLeft className="h-4 w-4 text-amber-500 shrink-0" />
            <span>
              {loc(
                "Switch Active League?",
                "Guhindura Irushanwa?",
                "Changer de ligue active ?"
              )}
            </span>
          </DialogTitle>
          <DialogDescription>
            {loc(
              "You can participate in one Navo League at a time. Compare both leagues before switching.",
              "Ushobora kwitabira irushanwa rimwe gusa icyarimwe. Gereranya aya marushanwa yombi mbere yo guhindura.",
              "Vous ne pouvez rejoindre qu'une seule ligue à la fois. Comparez les deux avant de changer."
            )}
          </DialogDescription>
        </DialogHeader>

        {currentLeague && targetLeague && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {/* Current League Column */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {loc("Current League", "Irushanwa Urimo", "Ligue actuelle")}
              </div>
              <p className="text-sm font-bold text-slate-900 dark:text-white leading-snug break-words">
                {currentLeague.seasonName}
              </p>
              <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-slate-800 tabular-nums text-slate-600 dark:text-slate-300">
                <div className="flex items-center justify-between gap-2">
                  <span>{loc("Progress", "Iterambere", "Progrès")}</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {currentLeague.userReadinessPercent}%
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>{loc("Courses", "Amasomo", "Cours")}</span>
                  <span className="font-semibold">{currentLeague.requiredCourses}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>{loc("Study Days", "Iminsi", "Jours")}</span>
                  <span className="font-semibold">{currentLeague.requiredDays}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>{loc("Exams", "Ibizamini", "Examens")}</span>
                  <span className="font-semibold">{currentLeague.requiredExams}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>{loc("Ends", "Birangira", "Fin")}</span>
                  <span className="font-semibold text-right">
                    {formatKigaliDate(currentLeague.periodEndAt)}
                  </span>
                </div>
              </div>
            </div>

            {/* Target League Column */}
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/[0.06] p-3.5 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                {loc("Switch To", "Irushanwa Rishya", "Nouvelle ligue")}
              </div>
              <p className="text-sm font-bold text-slate-900 dark:text-white leading-snug break-words">
                {targetLeague.seasonName}
              </p>
              <div className="space-y-1 pt-1 border-t border-amber-500/25 tabular-nums text-slate-700 dark:text-slate-200">
                <div className="flex items-center justify-between gap-2">
                  <span>{loc("Counting", "Kubara", "Calcul")}</span>
                  <span className="font-semibold">
                    {targetLeague.countingMode === "after_join"
                      ? loc("After join", "Nyuma yo kwinjira", "Après inscription")
                      : loc("Period", "Igihe", "Période")}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>{loc("Courses", "Amasomo", "Cours")}</span>
                  <span className="font-semibold">{targetLeague.requiredCourses}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>{loc("Study Days", "Iminsi", "Jours")}</span>
                  <span className="font-semibold">{targetLeague.requiredDays}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>{loc("Exams", "Ibizamini", "Examens")}</span>
                  <span className="font-semibold">{targetLeague.requiredExams}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>{loc("Ends", "Birangira", "Fin")}</span>
                  <span className="font-semibold text-right">
                    {formatKigaliDate(targetLeague.periodEndAt)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
            className="min-h-[40px]"
          >
            {loc("Stay in Current", "Guma mu Ryawe", "Rester ici")}
          </Button>
          <Button
            type="button"
            disabled={busy || !targetLeague}
            onClick={onConfirmSwitch}
            className="min-h-[40px] gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRightLeft className="h-4 w-4" />
            )}
            <span>{loc("Switch League", "Hindura Irushanwa", "Changer")}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
