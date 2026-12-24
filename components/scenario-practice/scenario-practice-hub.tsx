"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Lock,
  Play,
  RotateCcw,
  Route,
  Star,
  Trophy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScenarioStage } from "@/components/scenario-practice/scenario-stage";
import {
  normalizeScenarioLang,
  SCENARIO_CHAPTERS,
  SCENARIO_PUZZLES,
  type ScenarioChapterId,
  type ScenarioLang,
  type ScenarioPuzzle,
} from "@/lib/scenario-practice/catalog";
import {
  computeStarsForAttempt,
  loadScenarioProgress,
  saveScenarioProgress,
  type ScenarioProgressMap,
} from "@/lib/scenario-practice/storage";
import { cn } from "@/lib/utils";

interface ScenarioPracticeHubProps {
  userId?: string | null;
  examLanguage: string;
  disabledPuzzleIds: string[];
  onBack: () => void;
}

type HubView = "CHAPTER_MAP" | "PUZZLE_STAGE" | "CHAPTER_CLEAR";

export function ScenarioPracticeHub({
  userId,
  examLanguage,
  disabledPuzzleIds,
  onBack,
}: ScenarioPracticeHubProps) {
  const lang: ScenarioLang = normalizeScenarioLang(examLanguage);
  const [progress, setProgress] = useState<ScenarioProgressMap>(() =>
    loadScenarioProgress(userId, false)
  );
  const [view, setView] = useState<HubView>("CHAPTER_MAP");
  const [activeChapterId, setActiveChapterId] = useState<ScenarioChapterId>("intersections");
  const [activePuzzleId, setActivePuzzleId] = useState<string | null>(null);

  useEffect(() => {
    setProgress(loadScenarioProgress(userId, false));
  }, [userId]);

  const disabledSet = useMemo(() => new Set(disabledPuzzleIds), [disabledPuzzleIds]);

  const visibleChapters = useMemo(() => {
    return SCENARIO_CHAPTERS.map((chapter) => {
      const puzzles = SCENARIO_PUZZLES.filter(
        (p) => p.chapter === chapter.id && !disabledSet.has(p.id)
      );
      return {
        ...chapter,
        puzzles,
      };
    }).filter((c) => c.puzzles.length > 0);
  }, [disabledSet]);

  const activeChapter = useMemo(() => {
    return (
      visibleChapters.find((c) => c.id === activeChapterId) ||
      visibleChapters[0] ||
      null
    );
  }, [visibleChapters, activeChapterId]);

  const activePuzzle: ScenarioPuzzle | null = useMemo(() => {
    if (!activePuzzleId) return null;
    return SCENARIO_PUZZLES.find((p) => p.id === activePuzzleId && !disabledSet.has(p.id)) || null;
  }, [activePuzzleId, disabledSet]);

  const isLevelUnlocked = useCallback(
    (chapterPuzzles: ScenarioPuzzle[], indexInChapter: number): boolean => {
      if (indexInChapter === 0) return true;
      const prevPuzzle = chapterPuzzles[indexInChapter - 1];
      return Boolean(prevPuzzle && (progress[prevPuzzle.id]?.stars ?? 0) > 0);
    },
    [progress]
  );

  const totalVisibleLevels = useMemo(
    () => visibleChapters.reduce((sum, ch) => sum + ch.puzzles.length, 0),
    [visibleChapters]
  );

  const totalEarnedStars = useMemo(
    () =>
      visibleChapters.reduce(
        (sum, ch) =>
          sum +
          ch.puzzles.reduce((cSum, p) => cSum + (progress[p.id]?.stars ?? 0), 0),
        0
      ),
    [visibleChapters, progress]
  );

  const solvedCount = useMemo(
    () =>
      visibleChapters.reduce(
        (sum, ch) =>
          sum + ch.puzzles.filter((p) => (progress[p.id]?.stars ?? 0) > 0).length,
        0
      ),
    [visibleChapters, progress]
  );

  const handleOpenPuzzle = (puzzle: ScenarioPuzzle) => {
    setActiveChapterId(puzzle.chapter);
    setActivePuzzleId(puzzle.id);
    setView("PUZZLE_STAGE");
  };

  const handleAttemptCompleted = useCallback(
    (result: {
      puzzleId: string;
      passed: boolean;
      attemptNumber: number;
      selectedOrder: string[];
    }) => {
      setProgress((prev) => {
        const current = prev[result.puzzleId] || { stars: 0, attempts: 0 };
        const newStars = result.passed ? computeStarsForAttempt(result.attemptNumber) : 0;
        const nextEntry = {
          stars: Math.max(current.stars, newStars),
          attempts: current.attempts + 1,
          bestSolvedAt: result.passed
            ? current.bestSolvedAt || new Date().toISOString()
            : current.bestSolvedAt,
          lastOrder: result.selectedOrder,
        };
        const nextMap = { ...prev, [result.puzzleId]: nextEntry };
        saveScenarioProgress(nextMap, userId, false);
        return nextMap;
      });
    },
    [userId]
  );

  const handleNextLevel = () => {
    if (!activeChapter || !activePuzzle) return;
    const idx = activeChapter.puzzles.findIndex((p) => p.id === activePuzzle.id);
    if (idx >= 0 && idx + 1 < activeChapter.puzzles.length) {
      setActivePuzzleId(activeChapter.puzzles[idx + 1].id);
      return;
    }
    setView("CHAPTER_CLEAR");
  };

  const hasNextLevelInChapter = useMemo(() => {
    if (!activeChapter || !activePuzzle) return false;
    const idx = activeChapter.puzzles.findIndex((p) => p.id === activePuzzle.id);
    return idx >= 0 && idx + 1 < activeChapter.puzzles.length;
  }, [activeChapter, activePuzzle]);

  if (visibleChapters.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
        <p className="text-sm text-muted-foreground">
          {lang === "rw"
            ? "Nta mikino y'amashusho iratangazwa na Admin ubu."
            : lang === "fr"
            ? "Aucun scénario n'est publié pour le moment."
            : "No scenario levels are currently published."}
        </p>
        <Button type="button" variant="outline" onClick={onBack} className="rounded-xl gap-2">
          <ArrowLeft className="w-4 h-4" />
          <span>{lang === "rw" ? "Subira inyuma" : lang === "fr" ? "Retour" : "Back to Exam Center"}</span>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col p-3.5 sm:p-6 max-w-6xl mx-auto w-full space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border/50">
        <div className="flex items-center gap-2.5 min-w-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              if (view === "PUZZLE_STAGE" || view === "CHAPTER_CLEAR") {
                setView("CHAPTER_MAP");
              } else {
                onBack();
              }
            }}
            className="rounded-xl gap-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>
              {view === "CHAPTER_MAP"
                ? lang === "rw"
                  ? "Exam Center"
                  : lang === "fr"
                  ? "Centre d'examens"
                  : "Exam Center"
                : lang === "rw"
                ? "Ibice"
                : lang === "fr"
                ? "Chapitres"
                : "All Chapters"}
            </span>
          </Button>
          <span aria-hidden="true" className="text-muted-foreground/50">·</span>
          <div className="flex items-center gap-2 min-w-0">
            <Route className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h2 className="text-sm sm:text-base font-semibold text-foreground truncate">
              {lang === "rw"
                ? "Imikino y'Amategeko y'Umuhanda"
                : lang === "fr"
                ? "Pratique par Scénarios"
                : "Scenario Practice"}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
          <span>
            {solvedCount} / {totalVisibleLevels}{" "}
            {lang === "rw" ? "byarangiye" : lang === "fr" ? "résolus" : "solved"}
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 font-semibold text-foreground">
            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            <span>
              {totalEarnedStars} / {totalVisibleLevels * 3}
            </span>
          </span>
        </div>
      </div>

      {/* Chapter Clear Celebration */}
      {view === "CHAPTER_CLEAR" && activeChapter && (
        <div className="rounded-2xl border border-emerald-500/35 bg-card p-6 sm:p-8 text-center max-w-xl mx-auto w-full space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
            <Trophy className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg sm:text-xl font-bold text-foreground">
              {lang === "rw"
                ? `Urangije Igice cya ${activeChapter.number}!`
                : lang === "fr"
                ? `Chapitre ${activeChapter.number} Terminé !`
                : `Chapter ${activeChapter.number} Complete!`}
            </h3>
            <p className="text-sm text-muted-foreground">
              {activeChapter.title[lang] || activeChapter.title.en}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setView("CHAPTER_MAP")}
              className="rounded-xl gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>
                {lang === "rw" ? "Subira ku bice" : lang === "fr" ? "Retour aux chapitres" : "Back to Chapters"}
              </span>
            </Button>
            {visibleChapters.findIndex((c) => c.id === activeChapter.id) + 1 < visibleChapters.length && (
              <Button
                type="button"
                onClick={() => {
                  const nextCh =
                    visibleChapters[
                      visibleChapters.findIndex((c) => c.id === activeChapter.id) + 1
                    ];
                  if (nextCh && nextCh.puzzles[0]) {
                    handleOpenPuzzle(nextCh.puzzles[0]);
                  }
                }}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>
                  {lang === "rw"
                    ? "Igice Gikurikira"
                    : lang === "fr"
                    ? "Chapitre Suivant"
                    : "Next Chapter"}
                </span>
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Interactive Puzzle Stage */}
      {view === "PUZZLE_STAGE" && activePuzzle && (
        <ScenarioStage
          puzzle={activePuzzle}
          lang={lang}
          hasNextLevel={true}
          nextLevelLabel={
            hasNextLevelInChapter
              ? lang === "rw"
                ? "Urwego Rukurikira"
                : lang === "fr"
                ? "Niveau Suivant"
                : "Next Level"
              : lang === "rw"
              ? "Rangiza Igice"
              : lang === "fr"
              ? "Terminer le Chapitre"
              : "Finish Chapter"
          }
          onAttemptCompleted={handleAttemptCompleted}
          onNextLevel={handleNextLevel}
        />
      )}

      {/* Chapter Map View */}
      {view === "CHAPTER_MAP" && (
        <div className="space-y-6">
          {visibleChapters.map((chapter) => {
            const chapterStars = chapter.puzzles.reduce(
              (acc, p) => acc + (progress[p.id]?.stars ?? 0),
              0
            );
            const chapterSolved = chapter.puzzles.filter(
              (p) => (progress[p.id]?.stars ?? 0) > 0
            ).length;

            return (
              <section
                key={chapter.id}
                className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4 shadow-xs"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/50 pb-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                      <span className="font-semibold text-foreground">
                        {lang === "rw"
                          ? `Igice cya ${chapter.number}`
                          : lang === "fr"
                          ? `Chapitre ${chapter.number}`
                          : `Chapter ${chapter.number}`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {chapterSolved}/{chapter.puzzles.length}{" "}
                        {lang === "rw" ? "byarangiye" : lang === "fr" ? "résolus" : "completed"}
                      </span>
                    </div>
                    <h3 className="text-base sm:text-lg font-semibold text-foreground">
                      {chapter.title[lang] || chapter.title.en}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {chapter.subtitle[lang] || chapter.subtitle.en}
                    </p>
                  </div>

                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground tabular-nums shrink-0">
                    <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                    <span>
                      {chapterStars} / {chapter.puzzles.length * 3}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {chapter.puzzles.map((puzzle, idx) => {
                    const unlocked = isLevelUnlocked(chapter.puzzles, idx);
                    const lvlProg = progress[puzzle.id];
                    const stars = lvlProg?.stars ?? 0;

                    return (
                      <button
                        key={puzzle.id}
                        type="button"
                        disabled={!unlocked}
                        onClick={() => handleOpenPuzzle(puzzle)}
                        className={cn(
                          "group text-left rounded-xl border p-3.5 transition-all flex flex-col justify-between gap-3",
                          unlocked
                            ? "border-border/80 bg-background/70 hover:border-emerald-500/60 hover:bg-emerald-500/[0.04] cursor-pointer"
                            : "border-border/40 bg-muted/20 opacity-60 cursor-not-allowed"
                        )}
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                            <span className="font-semibold text-muted-foreground">
                              {lang === "rw"
                                ? `Urwego ${puzzle.levelNumber}`
                                : lang === "fr"
                                ? `Niveau ${puzzle.levelNumber}`
                                : `Level ${puzzle.levelNumber}`}
                            </span>
                            {unlocked ? (
                              stars > 0 ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 opacity-80 group-hover:translate-x-0.5 transition-transform" />
                              )
                            ) : (
                              <Lock className="w-3.5 h-3.5 text-muted-foreground" />
                            )}
                          </div>
                          <p className="text-sm font-semibold text-foreground leading-snug line-clamp-2">
                            {puzzle.title[lang] || puzzle.title.en}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/40 text-xs text-muted-foreground tabular-nums">
                          <span>{puzzle.actors.length} {lang === "rw" ? "ibimenyetso" : lang === "fr" ? "usagers" : "actors"}</span>
                          <span className="inline-flex items-center gap-0.5">
                            {[1, 2, 3].map((s) => (
                              <Star
                                key={s}
                                className={cn(
                                  "w-3.5 h-3.5",
                                  s <= stars
                                    ? "fill-amber-400 text-amber-400"
                                    : "text-muted-foreground/30"
                                )}
                              />
                            ))}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
