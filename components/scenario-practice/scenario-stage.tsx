"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  RotateCcw,
  Undo2,
  Play,
  ArrowRight,
  Star,
  Volume2,
  VolumeX,
  Scale,
  ChevronDown,
  ChevronUp,
  Eye,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { RoadCanvas } from "@/components/scenario-practice/road-canvas";
import type {
  ScenarioLang,
  ScenarioPuzzle,
} from "@/lib/scenario-practice/catalog";
import {
  loadScenarioAudioMuted,
  playScenarioSound,
  saveScenarioAudioMuted,
} from "@/lib/scenario-practice/storage";
import { cn } from "@/lib/utils";

interface ScenarioStageProps {
  puzzle: ScenarioPuzzle;
  lang: ScenarioLang;
  adminPreview?: boolean;
  hasNextLevel?: boolean;
  nextLevelLabel?: string;
  onAttemptCompleted?: (result: {
    puzzleId: string;
    passed: boolean;
    attemptNumber: number;
    selectedOrder: string[];
  }) => void;
  onNextLevel?: () => void;
}

const ORDINALS: Record<ScenarioLang, string[]> = {
  rw: ["1", "2", "3", "4"],
  en: ["1st", "2nd", "3rd", "4th"],
  fr: ["1er", "2e", "3e", "4e"],
};

export function ScenarioStage({
  puzzle,
  lang,
  adminPreview = false,
  hasNextLevel = false,
  nextLevelLabel,
  onAttemptCompleted,
  onNextLevel,
}: ScenarioStageProps) {
  const [selectedOrder, setSelectedOrder] = useState<string[]>([]);
  const [attemptsOnPuzzle, setAttemptsOnPuzzle] = useState(0);
  const [verdict, setVerdict] = useState<"idle" | "passed" | "failed">("idle");
  const [isAnimating, setIsAnimating] = useState(false);
  const [activeActorId, setActiveActorId] = useState<string | null>(null);
  const [passedActors, setPassedActors] = useState<string[]>([]);
  const [failedActorId, setFailedActorId] = useState<string | null>(null);
  const [audioMuted, setAudioMuted] = useState<boolean>(() => loadScenarioAudioMuted());
  const [showAdminInspector, setShowAdminInspector] = useState(false);

  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  // Reset puzzle board cleanly whenever level changes
  useEffect(() => {
    clearTimers();
    setSelectedOrder([]);
    setAttemptsOnPuzzle(0);
    setVerdict("idle");
    setIsAnimating(false);
    setActiveActorId(null);
    setPassedActors([]);
    setFailedActorId(null);
  }, [puzzle.id, clearTimers]);

  useEffect(() => clearTimers, [clearTimers]);

  const actorsById = useMemo(() => {
    const map = new Map(puzzle.actors.map((a) => [a.id, a]));
    return map;
  }, [puzzle.actors]);

  const requiredCount = puzzle.actors.length;
  const isCompleteSelection = selectedOrder.length === requiredCount;

  const handleToggleActor = useCallback(
    (actorId: string) => {
      if (isAnimating || verdict !== "idle") return;
      setSelectedOrder((prev) => {
        if (prev.includes(actorId)) {
          playScenarioSound("undo", audioMuted);
          return prev.filter((id) => id !== actorId);
        }
        if (prev.length >= requiredCount) return prev;
        playScenarioSound("tap", audioMuted);
        return [...prev, actorId];
      });
    },
    [isAnimating, verdict, requiredCount, audioMuted]
  );

  const handleUndo = useCallback(() => {
    if (isAnimating || verdict !== "idle" || selectedOrder.length === 0) return;
    playScenarioSound("undo", audioMuted);
    setSelectedOrder((prev) => prev.slice(0, -1));
  }, [isAnimating, verdict, selectedOrder.length, audioMuted]);

  const handleClear = useCallback(() => {
    if (isAnimating) return;
    clearTimers();
    setSelectedOrder([]);
    setVerdict("idle");
    setActiveActorId(null);
    setPassedActors([]);
    setFailedActorId(null);
  }, [isAnimating, clearTimers]);

  const runPlaybackSequence = useCallback(
    (sequence: string[], isCorrectSequence: boolean, recordAttempt: boolean, attemptNum: number) => {
      clearTimers();
      setIsAnimating(true);
      setActiveActorId(null);
      setPassedActors([]);
      setFailedActorId(null);

      const expected = puzzle.validOrders[0] || [];
      let mismatchAt = -1;
      if (!isCorrectSequence) {
        for (let i = 0; i < sequence.length; i++) {
          if (sequence[i] !== expected[i]) {
            mismatchAt = i;
            break;
          }
        }
      }

      const stepsToRun = mismatchAt >= 0 ? mismatchAt + 1 : sequence.length;
      const STEP_MS = 650;

      for (let i = 0; i < stepsToRun; i++) {
        const actorId = sequence[i];
        const tStart = window.setTimeout(() => {
          setActiveActorId(actorId);
          if (!isCorrectSequence && i === mismatchAt) {
            setFailedActorId(actorId);
            playScenarioSound("fail", audioMuted);
          }
        }, i * STEP_MS);
        timersRef.current.push(tStart);

        if (isCorrectSequence || i < mismatchAt) {
          const tPass = window.setTimeout(() => {
            setPassedActors((prev) => (prev.includes(actorId) ? prev : [...prev, actorId]));
          }, i * STEP_MS + 480);
          timersRef.current.push(tPass);
        }
      }

      const tDone = window.setTimeout(() => {
        setIsAnimating(false);
        setActiveActorId(null);
        if (isCorrectSequence) {
          playScenarioSound("pass", audioMuted);
          setVerdict("passed");
        } else {
          setVerdict("failed");
        }
        if (recordAttempt) {
          onAttemptCompleted?.({
            puzzleId: puzzle.id,
            passed: isCorrectSequence,
            attemptNumber: attemptNum,
            selectedOrder: sequence,
          });
        }
      }, stepsToRun * STEP_MS + 180);
      timersRef.current.push(tDone);
    },
    [puzzle.validOrders, puzzle.id, clearTimers, audioMuted, onAttemptCompleted]
  );

  const handleSubmit = useCallback(() => {
    if (isAnimating || !isCompleteSelection || verdict !== "idle") return;
    const isMatch = puzzle.validOrders.some(
      (valid) =>
        valid.length === selectedOrder.length &&
        valid.every((id, idx) => id === selectedOrder[idx])
    );
    const nextAttempt = attemptsOnPuzzle + 1;
    setAttemptsOnPuzzle(nextAttempt);
    runPlaybackSequence(selectedOrder, isMatch, true, nextAttempt);
  }, [
    isAnimating,
    isCompleteSelection,
    verdict,
    puzzle.validOrders,
    selectedOrder,
    attemptsOnPuzzle,
    runPlaybackSequence,
  ]);

  const handleReplayLegalOrder = useCallback(() => {
    if (isAnimating) return;
    const legal = puzzle.validOrders[0] || [];
    runPlaybackSequence(legal, true, false, attemptsOnPuzzle);
  }, [isAnimating, puzzle.validOrders, runPlaybackSequence, attemptsOnPuzzle]);

  // Keyboard shortcuts: 1-4 toggle actors by order, Backspace undoes, Enter checks or advances
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

      const idx = Number(e.key) - 1;
      if (!Number.isNaN(idx) && idx >= 0 && idx < puzzle.actors.length) {
        e.preventDefault();
        handleToggleActor(puzzle.actors[idx].id);
        return;
      }

      if (e.key === "Backspace" && verdict === "idle" && !isAnimating) {
        e.preventDefault();
        handleUndo();
        return;
      }

      if (e.key === "Enter") {
        if (verdict === "idle" && isCompleteSelection && !isAnimating) {
          e.preventDefault();
          handleSubmit();
        } else if (verdict === "passed" && hasNextLevel && onNextLevel) {
          e.preventDefault();
          onNextLevel();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    puzzle.actors,
    verdict,
    isAnimating,
    isCompleteSelection,
    hasNextLevel,
    onNextLevel,
    handleToggleActor,
    handleUndo,
    handleSubmit,
  ]);

  const toggleMute = () => {
    const next = !audioMuted;
    setAudioMuted(next);
    saveScenarioAudioMuted(next);
  };

  const canonicalOrder = puzzle.validOrders[0] || [];
  const earnedStars = verdict === "passed" ? (attemptsOnPuzzle <= 1 ? 3 : attemptsOnPuzzle === 2 ? 2 : 1) : 0;

  return (
    <div className="space-y-4">
      {/* Header Prompt Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
            <span className="font-semibold text-foreground">
              {lang === "rw"
                ? `Urwego ${puzzle.levelNumber}`
                : lang === "fr"
                ? `Niveau ${puzzle.levelNumber}`
                : `Level ${puzzle.levelNumber}`}
            </span>
            <span aria-hidden="true">·</span>
            <span>{puzzle.citation.decree}</span>
          </div>
          <h3 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">
            {puzzle.title[lang] || puzzle.title.en}
          </h3>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {puzzle.prompt[lang] || puzzle.prompt.en}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
          {adminPreview && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowAdminInspector((v) => !v)}
              className="rounded-xl gap-1.5 text-xs whitespace-nowrap cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Citation Inspector</span>
              {showAdminInspector ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleMute}
            aria-label={audioMuted ? "Unmute puzzle sounds" : "Mute puzzle sounds"}
            className="rounded-xl border border-border/70 h-9 w-9 cursor-pointer"
          >
            {audioMuted ? <VolumeX className="w-4 h-4 text-muted-foreground" /> : <Volume2 className="w-4 h-4 text-foreground" />}
          </Button>
        </div>
      </div>

      {/* Admin Legal Citation & Expected Solution Inspector (Admin Preview Only) */}
      {adminPreview && showAdminInspector && (
        <div className="rounded-2xl border border-indigo-500/35 bg-indigo-500/5 dark:bg-indigo-500/10 p-4 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-foreground flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-indigo-500" />
              <span>Admin Citation & Legal Sequence Check</span>
            </span>
            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-300 tabular-nums">
              Expected Order: {canonicalOrder.join(" → ")}
            </span>
          </div>
          <p className="font-medium text-foreground">
            {puzzle.citation.article[lang] || puzzle.citation.article.en}
          </p>
          <p className="text-muted-foreground leading-relaxed">
            {puzzle.citation.principle[lang] || puzzle.citation.principle.en}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {canonicalOrder.map((actorId) => {
              const reason = puzzle.citation.stepReasons[actorId]?.[lang] || puzzle.citation.stepReasons[actorId]?.en;
              return (
                <div
                  key={actorId}
                  className="rounded-lg border border-border/60 bg-background/80 px-2.5 py-1.5 text-muted-foreground"
                >
                  <span className="font-bold text-foreground mr-1.5">{actorId}:</span>
                  <span>{reason}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Split Stage: Canvas (~65%) + Order Deck & Verdict (~35%) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8">
          <RoadCanvas
            puzzle={puzzle}
            lang={lang}
            selectedOrder={selectedOrder}
            isAnimating={isAnimating}
            activeActorId={activeActorId}
            passedActors={passedActors}
            failedActorId={failedActorId}
            disabled={verdict !== "idle"}
            onToggleActor={handleToggleActor}
          />
        </div>

        <div className="lg:col-span-4 space-y-4">
          {/* Interactive Queue Card */}
          <div className="rounded-2xl border border-border bg-card p-4 space-y-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-foreground">
                {lang === "rw"
                  ? "Urutonde rwo Gutambuka"
                  : lang === "fr"
                  ? "Ordre de Passage"
                  : "Go-First Queue"}
              </h4>
              <span className="text-xs text-muted-foreground tabular-nums">
                {selectedOrder.length} / {requiredCount}
              </span>
            </div>

            {/* Ordered Step Slots */}
            <div className="space-y-2">
              {Array.from({ length: requiredCount }).map((_, idx) => {
                const chosenId = selectedOrder[idx];
                const actor = chosenId ? actorsById.get(chosenId) : null;
                const ord = ORDINALS[lang][idx] || `${idx + 1}`;
                const actorName = actor ? actor.label[lang] || actor.label.en : null;

                return (
                  <div
                    key={idx}
                    className={cn(
                      "flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-xs transition-colors min-h-[42px]",
                      actor
                        ? "border-emerald-500/40 bg-emerald-500/10 text-foreground"
                        : "border-dashed border-border bg-muted/30 text-muted-foreground"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-7 text-center font-bold tabular-nums text-emerald-700 dark:text-emerald-300 shrink-0">
                        {ord}
                      </span>
                      {actor ? (
                        <span className="truncate font-medium">
                          {actorName}
                        </span>
                      ) : (
                        <span className="italic">
                          {lang === "rw"
                            ? "Kanda ku muhanda..."
                            : lang === "fr"
                            ? "Touchez sur le plan..."
                            : "Tap road participant..."}
                        </span>
                      )}
                    </div>
                    {actor && (
                      <span className="font-mono font-bold text-xs text-foreground shrink-0">
                        {actor.badge}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Quick Tap Actor Chips (Mobile & Keyboard Companion) */}
            <div className="pt-1 border-t border-border/60">
              <p className="text-[11px] text-muted-foreground mb-2">
                {lang === "rw"
                  ? "Cyangwa kanda hano (1–4):"
                  : lang === "fr"
                  ? "Ou sélectionnez ici (1–4) :"
                  : "Or tap participants directly (keys 1–4):"}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {puzzle.actors.map((actor, index) => {
                  const chosenPos = selectedOrder.indexOf(actor.id);
                  const isPicked = chosenPos !== -1;
                  return (
                    <button
                      key={actor.id}
                      type="button"
                      disabled={isAnimating || verdict !== "idle"}
                      onClick={() => handleToggleActor(actor.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-60 tabular-nums",
                        isPicked
                          ? "border-emerald-500 bg-emerald-600 text-white"
                          : "border-border bg-background hover:bg-muted text-foreground"
                      )}
                    >
                      <span className="font-bold">{actor.badge}</span>
                      <span className="text-[10px] opacity-80">
                        {isPicked ? `#${chosenPos + 1}` : `[${index + 1}]`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Controls */}
            {verdict === "idle" && (
              <div className="space-y-2 pt-1">
                <Button
                  type="button"
                  disabled={!isCompleteSelection || isAnimating}
                  onClick={handleSubmit}
                  className="w-full rounded-xl font-semibold gap-2 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="whitespace-nowrap">
                    {isAnimating
                      ? lang === "rw"
                        ? "Biragenzurwa..."
                        : lang === "fr"
                        ? "Simulation..."
                        : "Simulating..."
                      : lang === "rw"
                      ? "Genzura Urutonde"
                      : lang === "fr"
                      ? "Vérifier l'Ordre"
                      : "Check Priority Order"}
                  </span>
                </Button>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isAnimating || selectedOrder.length === 0}
                    onClick={handleUndo}
                    className="rounded-xl gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>{lang === "rw" ? "Subira" : lang === "fr" ? "Annuler" : "Undo"}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isAnimating || selectedOrder.length === 0}
                    onClick={handleClear}
                    className="rounded-xl gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{lang === "rw" ? "Siba" : lang === "fr" ? "Effacer" : "Clear"}</span>
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Verdict & Gazette Citation Card */}
          {verdict !== "idle" && (
            <div
              className={cn(
                "rounded-2xl border p-4 space-y-3.5 shadow-xs",
                verdict === "passed"
                  ? "border-emerald-500/40 bg-emerald-500/10"
                  : "border-rose-500/40 bg-rose-500/10"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  {verdict === "passed" ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                  <span
                    className={
                      verdict === "passed"
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-rose-700 dark:text-rose-300"
                    }
                  >
                    {verdict === "passed"
                      ? lang === "rw"
                        ? "Wabikoze Neza!"
                        : lang === "fr"
                        ? "Ordre Correct !"
                        : "Passed!"
                      : lang === "rw"
                      ? "Ikosa mu Gutanga Inzira"
                      : lang === "fr"
                      ? "Erreur de Priorité"
                      : "Yield Error"}
                  </span>
                </div>

                {verdict === "passed" && (
                  <div className="flex items-center gap-0.5 tabular-nums" aria-label={`${earnedStars} of 3 stars`}>
                    {[1, 2, 3].map((s) => (
                      <Star
                        key={s}
                        className={cn(
                          "w-4 h-4",
                          s <= earnedStars
                            ? "fill-amber-400 text-amber-400"
                            : "text-muted-foreground/40"
                        )}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Explicit Your Order vs Legal Order comparison */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-border/60 bg-background/80 p-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {lang === "rw" ? "Urutonde rwawe" : lang === "fr" ? "Votre ordre" : "Your Order"}
                  </p>
                  <p className="font-mono font-bold text-foreground mt-0.5 tabular-nums">
                    {selectedOrder.join(" → ")}
                  </p>
                </div>
                <div className="rounded-xl border border-border/60 bg-background/80 p-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {lang === "rw" ? "Urutonde rwemewe" : lang === "fr" ? "Ordre légal" : "Legal Order"}
                  </p>
                  <p className="font-mono font-bold text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
                    {canonicalOrder.join(" → ")}
                  </p>
                </div>
              </div>

              {/* Official Gazette Citation */}
              <div className="rounded-xl border border-border/70 bg-background/90 p-3 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Scale className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span>{puzzle.citation.article[lang] || puzzle.citation.article.en}</span>
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  {puzzle.citation.explanation[lang] || puzzle.citation.explanation.en}
                </p>
                <div className="pt-1 space-y-1 border-t border-border/50">
                  {canonicalOrder.map((actorId) => {
                    const reason =
                      puzzle.citation.stepReasons[actorId]?.[lang] ||
                      puzzle.citation.stepReasons[actorId]?.en;
                    if (!reason) return null;
                    return (
                      <p key={actorId} className="text-[11px] text-muted-foreground">
                        <span className="font-bold text-foreground mr-1">{actorId}:</span>
                        {reason}
                      </p>
                    );
                  })}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isAnimating}
                  onClick={handleReplayLegalOrder}
                  className="rounded-xl gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>
                    {lang === "rw" ? "Reba uko bigenda" : lang === "fr" ? "Rejouer" : "Replay"}
                  </span>
                </Button>

                <Button
                  type="button"
                  variant={verdict === "failed" ? "default" : "outline"}
                  size="sm"
                  disabled={isAnimating}
                  onClick={handleClear}
                  className="rounded-xl gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {lang === "rw" ? "Ongera ugerageze" : lang === "fr" ? "Réessayer" : "Retry"}
                  </span>
                </Button>

                {verdict === "passed" && hasNextLevel && onNextLevel && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={onNextLevel}
                    className="rounded-xl gap-1.5 whitespace-nowrap ml-auto bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                  >
                    <span>
                      {nextLevelLabel ||
                        (lang === "rw"
                          ? "Urwego Rukurikira"
                          : lang === "fr"
                          ? "Niveau Suivant"
                          : "Next Level")}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
