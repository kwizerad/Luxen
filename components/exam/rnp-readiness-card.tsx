"use client";

import { TrendingUp, TrendingDown, Minus, ShieldCheck, AlertCircle, Target, RotateCcw } from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import type { RnpReadinessReport } from "@/lib/rnp-readiness";
import { cn } from "@/lib/utils";

interface RnpReadinessCardProps {
  report: RnpReadinessReport;
  compact?: boolean;
  onDrillMistakes?: () => void;
  onStartExam?: () => void;
  className?: string;
}

export function RnpReadinessCard({
  report,
  compact = false,
  onDrillMistakes,
  onStartExam,
  className,
}: RnpReadinessCardProps) {
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en);

  const tone =
    report.tier === "exam_ready"
      ? {
          stroke: "#10b981", // emerald-500
          text: "text-emerald-600 dark:text-emerald-400",
          surface: "border-emerald-500/25 bg-emerald-500/[0.04]",
          bar: "bg-emerald-500",
        }
      : report.tier === "nearly_ready"
      ? {
          stroke: "#0ea5e9", // sky-500
          text: "text-sky-600 dark:text-sky-400",
          surface: "border-sky-500/25 bg-sky-500/[0.04]",
          bar: "bg-sky-500",
        }
      : report.tier === "building"
      ? {
          stroke: "#f59e0b", // amber-500
          text: "text-amber-600 dark:text-amber-400",
          surface: "border-amber-500/25 bg-amber-500/[0.04]",
          bar: "bg-amber-500",
        }
      : {
          stroke: "#71717a", // zinc-500
          text: "text-muted-foreground",
          surface: "border-border/80 bg-card/60",
          bar: "bg-zinc-400",
        };

  // Semicircular SVG arc geometry (radius = 64, arc length = pi * 64 ≈ 201.06)
  const radius = 64;
  const circumference = Math.PI * radius;
  const clampedProb = Math.max(0, Math.min(100, report.passProbability));
  const strokeDashoffset = circumference - (clampedProb / 100) * circumference;

  const TrendIcon =
    report.trendDelta > 1
      ? TrendingUp
      : report.trendDelta < -1
      ? TrendingDown
      : Minus;

  return (
    <section
      aria-label={loc("Igipimo cyo Kwitegura Ikizamini cya RNP", "Jauge de préparation RNP", "RNP Readiness Gauge & Pass Predictor")}
      className={cn(
        "rounded-2xl border p-4 sm:p-5 transition-colors",
        tone.surface,
        className
      )}
    >
      <div className={cn("flex flex-col gap-4", !compact && "lg:flex-row lg:items-center lg:gap-7")}>
        {/* Left: Semicircular Gauge */}
        <div className="flex items-center gap-4 sm:gap-5 shrink-0">
          <div className="relative w-[148px] h-[90px] shrink-0 flex items-end justify-center">
            <svg
              viewBox="0 0 160 96"
              className="w-full h-full overflow-visible"
              role="img"
              aria-label={`${report.passProbability}% ${loc("amahirwe yo gutsinda", "chance de réussite", "pass probability")}`}
            >
              {/* Track Arc */}
              <path
                d="M 16 82 A 64 64 0 0 1 144 82"
                fill="none"
                stroke="currentColor"
                strokeWidth="12"
                strokeLinecap="round"
                className="text-muted/60 dark:text-white/10"
              />
              {/* Value Arc */}
              <path
                d="M 16 82 A 64 64 0 0 1 144 82"
                fill="none"
                stroke={tone.stroke}
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-[stroke-dashoffset] duration-700 ease-out"
              />
              {/* 60% RNP Pass Marker Tick */}
              <line
                x1="100"
                y1="14"
                x2="103"
                y2="24"
                stroke="currentColor"
                strokeWidth="2"
                className="text-foreground/40"
              />
            </svg>
            <div className="absolute bottom-1 inset-x-0 text-center leading-none">
              <div className="text-2xl sm:text-[26px] font-bold tracking-tight tabular-nums text-foreground">
                {report.validAttemptCount > 0 ? `${report.passProbability}%` : "—"}
              </div>
              <div className="text-[10px] font-medium text-muted-foreground mt-0.5">
                {loc("Amahirwe RNP", "Chance RNP", "RNP Pass Odds")}
              </div>
            </div>
          </div>

          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-1.5">
              {report.tier === "exam_ready" ? (
                <ShieldCheck className={cn("w-4 h-4 shrink-0", tone.text)} />
              ) : report.validAttemptCount > 0 ? (
                <Target className={cn("w-4 h-4 shrink-0", tone.text)} />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-muted-foreground" />
              )}
              <span className={cn("text-xs sm:text-sm font-bold tracking-tight", tone.text)}>
                {report.tierLabel}
              </span>
            </div>

            <div className="text-xs text-muted-foreground tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>
                {loc("Ikigereranyo:", "Prévision :", "Predicted:")}{" "}
                <strong className="text-foreground font-semibold">
                  {report.validAttemptCount > 0 ? `${report.predictedScoreOutOf20}/20` : "—/20"}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {loc("Igipimo RNP: 12/20", "Seuil RNP : 12/20", "RNP Pass: 12/20 (60%)")}
              </span>
              {report.validAttemptCount >= 4 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-0.5 font-medium",
                      report.trendDelta > 1
                        ? "text-emerald-600 dark:text-emerald-400"
                        : report.trendDelta < -1
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-muted-foreground"
                    )}
                  >
                    <TrendIcon className="w-3 h-3" />
                    {report.trendDelta > 0 ? `+${report.trendDelta}%` : `${report.trendDelta}%`}
                  </span>
                </>
              )}
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed max-w-md">
              {report.tierSummary}
            </p>
          </div>
        </div>

        {/* Right: 4-Factor Readiness Breakdown + Next Action */}
        <div className="flex-1 min-w-0 space-y-3 border-t lg:border-t-0 lg:border-l border-border/60 dark:border-white/10 pt-3 lg:pt-0 lg:pl-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
            {report.factors.map((factor) => (
              <div key={factor.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                  <span className="text-muted-foreground truncate">{factor.label}</span>
                  <span className="font-semibold text-foreground shrink-0">
                    {factor.valueLabel}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-muted/80 dark:bg-white/10 overflow-hidden">
                  <div
                    className={cn("h-full rounded-full transition-all duration-500", tone.bar)}
                    style={{ width: `${Math.max(4, Math.min(100, factor.scorePct))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1 text-xs">
            <p className="text-muted-foreground leading-snug">
              <span className="font-semibold text-foreground">
                {loc("Inama ikurikira:", "Prochaine étape :", "Next step:")}{" "}
              </span>
              {report.nextAction}
            </p>

            <div className="flex items-center gap-2 shrink-0">
              {report.unresolvedMistakes > 0 && onDrillMistakes && (
                <button
                  type="button"
                  onClick={onDrillMistakes}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/15 text-xs font-semibold text-amber-700 dark:text-amber-300 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {loc(
                      `Subiramo (${report.unresolvedMistakes})`,
                      `Réviser (${report.unresolvedMistakes})`,
                      `Drill Mistakes (${report.unresolvedMistakes})`
                    )}
                  </span>
                </button>
              )}
              {report.validAttemptCount === 0 && onStartExam && (
                <button
                  type="button"
                  onClick={onStartExam}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>{loc("Tangira Ikizamini", "Passer un examen", "Start Mock Exam")}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
