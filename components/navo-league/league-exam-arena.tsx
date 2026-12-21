"use client";

import { ChevronLeft, ChevronRight, Clock, Loader2, ShieldCheck, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatExamTimer, type ActiveQuizSession, type LocFn } from "./league-utils";

interface LeagueExamArenaProps {
  session: ActiveQuizSession;
  questionIndex: number;
  answers: Record<string, string>;
  timeLeftSec: number;
  submitting: boolean;
  onSelectAnswer: (questionId: string, letter: "A" | "B" | "C" | "D") => void;
  onJumpTo: (idx: number) => void;
  onSubmit: (autoSubmitted?: boolean) => void;
  loc: LocFn;
}

export function LeagueExamArena({
  session,
  questionIndex,
  answers,
  timeLeftSec,
  submitting,
  onSelectAnswer,
  onJumpTo,
  onSubmit,
  loc,
}: LeagueExamArenaProps) {
  const currentQ = session.questions[questionIndex];
  const answeredCount = Object.keys(answers).length;
  const isUrgent = timeLeftSec <= 60;

  return (
    <div className="max-w-3xl mx-auto space-y-5 pb-12">
      <div className="sticky top-2 z-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0f172a]/95 backdrop-blur-md p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
            <Trophy className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {session.seasonName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {loc("Question", "Ikibazo", "Question")} {questionIndex + 1} /{" "}
              {session.questions.length} · {answeredCount}{" "}
              {loc("answered", "byasubijwe", "répondu(s)")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div
            className={`px-3 py-1.5 rounded-lg font-mono text-sm font-bold tabular-nums flex items-center gap-1.5 ${
              isUrgent
                ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                : "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white"
            }`}
          >
            <Clock className="h-4 w-4" />
            <span>{formatExamTimer(timeLeftSec)}</span>
          </div>
          <Button
            size="sm"
            onClick={() => onSubmit(false)}
            disabled={submitting}
            className="min-h-[38px] bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            <span>{loc("Finish", "Ohereza", "Terminer")}</span>
          </Button>
        </div>
      </div>

      {currentQ && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] p-5 sm:p-6 space-y-5">
          {currentQ.image_url && (
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-center max-h-60">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={currentQ.image_url}
                alt={currentQ.question}
                className="max-h-60 w-auto object-contain"
              />
            </div>
          )}

          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
            {questionIndex + 1}. {currentQ.question}
          </h2>

          <div className="space-y-2.5">
            {(["A", "B", "C", "D"] as const).map((letter) => {
              const optionText =
                letter === "A"
                  ? currentQ.option_a
                  : letter === "B"
                  ? currentQ.option_b
                  : letter === "C"
                  ? currentQ.option_c
                  : currentQ.option_d;
              const selected = answers[currentQ.id] === letter;
              return (
                <button
                  key={letter}
                  type="button"
                  onClick={() => onSelectAnswer(currentQ.id, letter)}
                  className={`w-full min-h-[48px] text-left p-3.5 rounded-xl border transition-colors flex items-start gap-3 cursor-pointer ${
                    selected
                      ? "border-amber-500 bg-amber-500/10 text-slate-900 dark:text-white"
                      : "border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-slate-700 dark:text-slate-200 hover:border-amber-500/50"
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 ${
                      selected
                        ? "bg-amber-500 text-white"
                        : "bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {letter}
                  </span>
                  <span className="text-sm leading-relaxed pt-0.5">{optionText}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800 gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={questionIndex === 0}
              onClick={() => onJumpTo(Math.max(0, questionIndex - 1))}
              className="min-h-[40px] gap-1"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>{loc("Previous", "Ibanza", "Précédent")}</span>
            </Button>

            {questionIndex < session.questions.length - 1 ? (
              <Button
                size="sm"
                onClick={() =>
                  onJumpTo(Math.min(session.questions.length - 1, questionIndex + 1))
                }
                className="min-h-[40px] gap-1 bg-amber-600 hover:bg-amber-700 text-white"
              >
                <span>{loc("Next", "Ikurikira", "Suivant")}</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={submitting}
                onClick={() => onSubmit(false)}
                className="min-h-[40px] gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                <span>{loc("Submit Exam", "Ohereza Ikizamini", "Soumettre")}</span>
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 justify-center">
        {session.questions.map((q, idx) => {
          const isCurrent = idx === questionIndex;
          const isAnswered = Boolean(answers[q.id]);
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => onJumpTo(idx)}
              className={`w-9 h-9 rounded-lg text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                isCurrent
                  ? "bg-amber-500 text-white"
                  : isAnswered
                  ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
              }`}
            >
              {idx + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
