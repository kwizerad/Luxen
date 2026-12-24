"use client";

import React, { useEffect } from "react";
import { motion, useReducedMotion } from "framer-motion";
import confetti from "canvas-confetti";
import type { RotaStrings } from "@/lib/rota/i18n";
import type { RotaHistoryEntry, RotaPlayer } from "@/lib/rota/types";
import { RotaAvatar } from "./rota-avatar";
import { CheckeredFlagIcon } from "./road-sign-svg";
import { Button } from "@/components/ui/button";
import { Trophy, RotateCw, ArrowLeft, XCircle, CheckCircle2 } from "lucide-react";

interface RotaPodiumProps {
  players: RotaPlayer[];
  history: RotaHistoryEntry[];
  strings: RotaStrings;
  isHost: boolean;
  onPlayAgain: () => Promise<void>;
  onBackToHub: () => void;
}

export function RotaPodium({
  players,
  history,
  strings,
  isHost,
  onPlayAgain,
  onBackToHub,
}: RotaPodiumProps) {
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (prefersReduced) return;
    try {
      void confetti({
        particleCount: 68,
        spread: 75,
        origin: { y: 0.6 },
        colors: ["#F59E0B", "#22C55E", "#3B6E8C", "#E4E4E7"],
        disableForReducedMotion: true,
      });
    } catch {
      // Non-fatal
    }
  }, [prefersReduced]);

  const ranked = [...players].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.correctCount - a.correctCount;
  });

  const podiumOrder = [ranked[1], ranked[0], ranked[2]].filter(Boolean) as RotaPlayer[];
  const missed = history.filter((h) => !h.isCorrect);

  return (
    <div className="space-y-6 w-full">
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-border">
        <div className="flex items-center gap-2.5">
          <CheckeredFlagIcon className="w-6 h-6 text-foreground shrink-0" />
          <Trophy className="w-5 h-5 text-amber-500 shrink-0" />
          <h2 className="text-xl font-bold text-foreground">{strings.podiumTitle}</h2>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onBackToHub}
            className="min-h-[40px] whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
            {strings.backToHub}
          </Button>
          {isHost && (
            <Button
              type="button"
              size="sm"
              onClick={() => void onPlayAgain()}
              className="min-h-[40px] whitespace-nowrap"
            >
              <RotateCw className="w-3.5 h-3.5 mr-1.5" />
              {strings.playAgain}
            </Button>
          )}
        </div>
      </div>

      {/* Top 3 matte podium */}
      <div className="grid grid-cols-3 gap-3 items-end pt-2">
        {podiumOrder.map((p, idx) => {
          const rank = ranked.findIndex((r) => r.id === p.id) + 1;
          const heightCls = rank === 1 ? "h-32" : rank === 2 ? "h-24" : "h-20";
          const accentText =
            rank === 1
              ? "text-amber-500"
              : rank === 2
              ? "text-slate-500 dark:text-zinc-300"
              : "text-orange-500 dark:text-orange-400";
          return (
            <motion.div
              key={p.id}
              initial={prefersReduced ? false : { opacity: 0, y: 24, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{
                type: "spring",
                stiffness: 340,
                damping: 22,
                delay: idx * 0.12,
              }}
              className="flex flex-col items-center gap-2"
            >
              <RotaAvatar
                name={p.name}
                avatarUrl={p.avatarUrl}
                color={p.color}
                isBot={p.isBot}
                size="lg"
                className="ring-2 ring-border"
              />
              <p className="text-xs font-semibold text-foreground text-center truncate max-w-full">
                {p.name}
              </p>
              <div
                className={`w-full rounded-t-xl border border-border bg-muted/70 flex flex-col items-center justify-center ${heightCls}`}
              >
                <span className={`text-lg font-bold tabular-nums ${accentText}`}>#{rank}</span>
                <span className="text-sm font-mono font-bold tabular-nums text-foreground">
                  {p.score} pts
                </span>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Full standings table */}
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-left text-xs">
          <thead className="bg-muted/60 text-muted-foreground border-b border-border">
            <tr>
              <th className="py-2.5 px-3 font-medium">#</th>
              <th className="py-2.5 px-3 font-medium">{strings.players}</th>
              <th className="py-2.5 px-3 font-medium text-right">{strings.accuracy}</th>
              <th className="py-2.5 px-3 font-medium text-right">{strings.bestStreak}</th>
              <th className="py-2.5 px-3 font-medium text-right">pts</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border bg-card">
            {ranked.map((p, idx) => {
              const acc =
                p.answeredCount > 0 ? Math.round((p.correctCount / p.answeredCount) * 100) : 0;
              return (
                <tr key={p.id}>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-muted-foreground">
                    {idx + 1}
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-foreground">
                    <div className="flex items-center gap-2 min-w-0">
                      <RotaAvatar
                        name={p.name}
                        avatarUrl={p.avatarUrl}
                        color={p.color}
                        isBot={p.isBot}
                        size="xs"
                      />
                      <span className="truncate">{p.name}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-muted-foreground">
                    {acc}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-muted-foreground">
                    {p.bestStreak}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-foreground">
                    {p.score}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Missed recap */}
      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold text-foreground">{strings.missedRecap}</h3>
        {missed.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-emerald-500 rounded-lg bg-emerald-500/10 px-3.5 py-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{strings.allCorrectRecap}</span>
          </div>
        ) : (
          <div className="divide-y divide-border rounded-lg border border-border bg-background">
            {missed.slice(0, 6).map((h, i) => (
              <div key={`${h.round}-${i}`} className="p-3 space-y-1">
                <div className="flex items-start gap-2">
                  <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-foreground">{h.questionPrompt}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {h.playerName} · {h.submittedSummary}
                    </p>
                    {h.explanation && (
                      <p className="text-xs text-emerald-500 mt-1">{h.explanation}</p>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
