"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  RotateCcw,
  Route,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ScenarioStage } from "@/components/scenario-practice/scenario-stage";
import {
  getScenarioPuzzlesConfig,
  invalidateServicesConfigCache,
  SCENARIO_PUZZLES_DISABLED_IDS_KEY,
  SCENARIO_PUZZLES_ENABLED_KEY,
  SCENARIO_PUZZLES_VERIFIED_IDS_KEY,
  type ScenarioPuzzlesConfig,
} from "@/lib/feature-flags";
import {
  SCENARIO_CHAPTERS,
  SCENARIO_PUZZLES,
  type ScenarioLang,
  type ScenarioPuzzle,
} from "@/lib/scenario-practice/catalog";
import {
  clearScenarioProgress,
  computeStarsForAttempt,
  loadScenarioProgress,
  saveScenarioProgress,
  type ScenarioProgressMap,
} from "@/lib/scenario-practice/storage";
import { authFetch } from "@/lib/e2e-crypto";
import { cn } from "@/lib/utils";

const LANG_OPTIONS: Array<{ key: ScenarioLang; label: string }> = [
  { key: "rw", label: "Kinyarwanda" },
  { key: "en", label: "English" },
  { key: "fr", label: "Français" },
];

export function ScenarioPuzzlesReview() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<ScenarioPuzzlesConfig>({
    enabled: false,
    disabledIds: [],
    verifiedIds: [],
  });
  const [previewLang, setPreviewLang] = useState<ScenarioLang>("rw");
  const [selectedPuzzleId, setSelectedPuzzleId] = useState<string>(SCENARIO_PUZZLES[0]?.id || "");
  const [previewProgress, setPreviewProgress] = useState<ScenarioProgressMap>(() =>
    loadScenarioProgress(null, true)
  );

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const loaded = await getScenarioPuzzlesConfig(true);
        if (active) {
          setConfig(loaded);
        }
      } catch {
        toast.error("Failed to load scenario puzzle release settings");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const persistConfig = useCallback(
    async (next: ScenarioPuzzlesConfig, successMessage?: string) => {
      const previous = config;
      setConfig(next);
      setSaving(true);
      try {
        const res = await authFetch("/api/system-config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: [
              {
                key: SCENARIO_PUZZLES_ENABLED_KEY,
                value: String(next.enabled),
                description: "Controls student visibility of Scenario Practice road-rules puzzles in Exam Center",
              },
              {
                key: SCENARIO_PUZZLES_DISABLED_IDS_KEY,
                value: JSON.stringify(next.disabledIds),
                description: "JSON array of Scenario Practice puzzle IDs hidden from students",
              },
              {
                key: SCENARIO_PUZZLES_VERIFIED_IDS_KEY,
                value: JSON.stringify(next.verifiedIds),
                description: "JSON array of Scenario Practice puzzle IDs verified by Admin",
              },
            ],
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Failed to persist scenario config");
        }

        invalidateServicesConfigCache();
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("system-config-updated"));
          window.dispatchEvent(new CustomEvent("config-changed"));
        }

        if (successMessage) {
          toast.success(successMessage);
        }
      } catch (err: unknown) {
        setConfig(previous);
        const message = err instanceof Error ? err.message : "Failed to save settings";
        toast.error(message);
      } finally {
        setSaving(false);
      }
    },
    [config]
  );

  const disabledSet = useMemo(() => new Set(config.disabledIds), [config.disabledIds]);
  const verifiedSet = useMemo(() => new Set(config.verifiedIds), [config.verifiedIds]);

  const publishedCount = useMemo(
    () => SCENARIO_PUZZLES.filter((p) => !disabledSet.has(p.id)).length,
    [disabledSet]
  );
  const verifiedCount = useMemo(
    () => SCENARIO_PUZZLES.filter((p) => verifiedSet.has(p.id)).length,
    [verifiedSet]
  );

  const selectedPuzzle: ScenarioPuzzle = useMemo(() => {
    return (
      SCENARIO_PUZZLES.find((p) => p.id === selectedPuzzleId) || SCENARIO_PUZZLES[0]
    );
  }, [selectedPuzzleId]);

  const selectedIndex = useMemo(
    () => SCENARIO_PUZZLES.findIndex((p) => p.id === selectedPuzzle.id),
    [selectedPuzzle.id]
  );

  const isSelectedVisible = !disabledSet.has(selectedPuzzle.id);
  const isSelectedVerified = verifiedSet.has(selectedPuzzle.id);

  const handleToggleGlobalAccess = (nextEnabled: boolean) => {
    if (nextEnabled && publishedCount === 0) {
      toast.error("Enable at least one scenario level before turning Student Access on.");
      return;
    }
    void persistConfig(
      { ...config, enabled: nextEnabled },
      nextEnabled
        ? "Student Access enabled — Scenario Practice is now live in Exam Center."
        : "Student Access turned off — Scenario Practice is hidden for Admin review."
    );
  };

  const handleToggleLevelVisible = (puzzleId: string, visible: boolean) => {
    const nextDisabled = visible
      ? config.disabledIds.filter((id) => id !== puzzleId)
      : Array.from(new Set([...config.disabledIds, puzzleId]));

    const nextEnabled =
      nextDisabled.length >= SCENARIO_PUZZLES.length ? false : config.enabled;

    void persistConfig(
      {
        ...config,
        enabled: nextEnabled,
        disabledIds: nextDisabled,
      },
      visible ? "Level marked visible to students" : "Level hidden from students"
    );
  };

  const handleToggleVerified = (puzzleId: string, verified: boolean) => {
    const nextVerified = verified
      ? Array.from(new Set([...config.verifiedIds, puzzleId]))
      : config.verifiedIds.filter((id) => id !== puzzleId);

    void persistConfig(
      {
        ...config,
        verifiedIds: nextVerified,
      },
      verified ? "Level marked Admin Verified" : "Verification status cleared"
    );
  };

  const handleResetPreviewProgress = () => {
    clearScenarioProgress(null, true);
    setPreviewProgress({});
    toast.success("Admin playtest progress cleared (student progress untouched).");
  };

  const handleAdminAttemptCompleted = useCallback(
    (result: {
      puzzleId: string;
      passed: boolean;
      attemptNumber: number;
      selectedOrder: string[];
    }) => {
      setPreviewProgress((prev) => {
        const current = prev[result.puzzleId] || { stars: 0, attempts: 0 };
        const newStars = result.passed ? computeStarsForAttempt(result.attemptNumber) : 0;
        const nextMap = {
          ...prev,
          [result.puzzleId]: {
            stars: Math.max(current.stars, newStars),
            attempts: current.attempts + 1,
            bestSolvedAt: result.passed
              ? current.bestSolvedAt || new Date().toISOString()
              : current.bestSolvedAt,
            lastOrder: result.selectedOrder,
          },
        };
        saveScenarioProgress(nextMap, null, true);
        return nextMap;
      });
    },
    []
  );

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="admin-card p-10 flex items-center justify-center gap-3">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          <span className="text-sm text-[var(--admin-muted)]">
            Loading Scenario Puzzles review console...
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-[1600px] mx-auto px-2 sm:px-4 pb-24">
      {/* Executive Release & Verification Header */}
      <div className="admin-card p-5 sm:p-6 border border-[var(--admin-border)] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-500 border border-emerald-500/25 flex items-center justify-center shrink-0">
              <Route className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--admin-text)]">
                  Scenario Puzzles — Pre-Release Verification
                </h1>
                <span className="text-xs font-medium text-[var(--admin-muted)] tabular-nums">
                  {verifiedCount}/{SCENARIO_PUZZLES.length} verified · {publishedCount}/{SCENARIO_PUZZLES.length} visible
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[var(--admin-muted)] mt-0.5">
                Playtest every Rwandan Official Gazette intersection and crosswalk puzzle, inspect citations, and verify levels before unlocking student access in Exam Center.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Language Preview Switcher */}
            <div className="inline-flex items-center rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] p-1">
              {LANG_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPreviewLang(opt.key)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap",
                    previewLang === opt.key
                      ? "bg-[var(--admin-accent)] text-white"
                      : "text-[var(--admin-muted)] hover:text-[var(--admin-text)]"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleResetPreviewProgress}
              className="rounded-xl gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Preview Progress</span>
            </Button>
          </div>
        </div>

        {/* Global Student Release Gate Banner */}
        <div
          className={cn(
            "rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors",
            config.enabled
              ? "border-emerald-500/40 bg-emerald-500/10"
              : "border-amber-500/40 bg-amber-500/10"
          )}
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div
              className={cn(
                "w-10 h-10 rounded-xl border flex items-center justify-center shrink-0",
                config.enabled
                  ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                  : "bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-400"
              )}
            >
              {config.enabled ? <Unlock className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <div className="space-y-0.5 min-w-0">
              <p className="text-sm font-semibold text-[var(--admin-text)]">
                {config.enabled
                  ? "Student Access Active · Live in Exam Center"
                  : "Draft / Admin Review Only · Hidden from Students"}
              </p>
              <p className="text-xs text-[var(--admin-muted)]">
                {config.enabled
                  ? `Students can currently open Scenario Practice in Exam Center across ${publishedCount} published levels.`
                  : "Students cannot see or launch Scenario Practice yet. Playtest and verify levels below, then switch Student Access ON when ready."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
            {saving && <Loader2 className="w-4 h-4 animate-spin text-[var(--admin-muted)]" />}
            <label
              htmlFor="scenario-global-release-switch"
              className="text-xs font-semibold text-[var(--admin-text)] cursor-pointer select-none"
            >
              Student Access
            </label>
            <Switch
              id="scenario-global-release-switch"
              checked={config.enabled}
              disabled={saving}
              onCheckedChange={handleToggleGlobalAccess}
            />
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Left 15-Level Catalog | Right Live Playtest & Verification Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Column: 3-Chapter Catalog */}
        <div className="xl:col-span-4 space-y-4">
          {SCENARIO_CHAPTERS.map((chapter) => {
            const chapterPuzzles = SCENARIO_PUZZLES.filter((p) => p.chapter === chapter.id);
            return (
              <div
                key={chapter.id}
                className="admin-card p-4 border border-[var(--admin-border)] space-y-3"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--admin-border)]">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--admin-muted)] tabular-nums">
                      Chapter {chapter.number}
                    </p>
                    <h2 className="text-sm font-bold text-[var(--admin-text)] truncate">
                      {chapter.title[previewLang] || chapter.title.en}
                    </h2>
                  </div>
                </div>

                <div className="space-y-2">
                  {chapterPuzzles.map((puzzle) => {
                    const isSelected = puzzle.id === selectedPuzzle.id;
                    const isVisible = !disabledSet.has(puzzle.id);
                    const isVerified = verifiedSet.has(puzzle.id);
                    const previewSolved = (previewProgress[puzzle.id]?.stars ?? 0) > 0;

                    return (
                      <div
                        key={puzzle.id}
                        className={cn(
                          "rounded-xl border p-2.5 transition-colors flex items-center justify-between gap-2.5",
                          isSelected
                            ? "border-[var(--admin-accent)] bg-[var(--admin-accent)]/10"
                            : "border-[var(--admin-border)] bg-[var(--admin-input-bg)]/50 hover:border-[var(--admin-accent)]/45"
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedPuzzleId(puzzle.id)}
                          className="flex-1 min-w-0 text-left space-y-1 cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 text-[11px] text-[var(--admin-muted)] tabular-nums">
                            <span className="font-bold text-[var(--admin-text)]">
                              L{puzzle.levelNumber}
                            </span>
                            <span aria-hidden="true">·</span>
                            {isVerified ? (
                              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Verified</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
                                <Clock className="w-3 h-3" />
                                <span>Pending</span>
                              </span>
                            )}
                            {previewSolved && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-sky-600 dark:text-sky-400 font-medium">
                                  Tested
                                </span>
                              </>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-[var(--admin-text)] truncate">
                            {puzzle.title[previewLang] || puzzle.title.en}
                          </p>
                        </button>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] text-[var(--admin-muted)] hidden sm:inline">
                            {isVisible ? "Visible" : "Hidden"}
                          </span>
                          <Switch
                            checked={isVisible}
                            disabled={saving}
                            aria-label={`Toggle student visibility for ${puzzle.title.en}`}
                            onCheckedChange={(checked) => handleToggleLevelVisible(puzzle.id, checked)}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Column: Verification Toolbar + Live Interactive Playtest Stage */}
        <div className="xl:col-span-8 space-y-4">
          <div className="admin-card p-4 border border-[var(--admin-border)] flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <p className="font-semibold text-[var(--admin-text)] tabular-nums">
                Playtesting Level {selectedIndex + 1} of {SCENARIO_PUZZLES.length} · Isolated Admin Preview Mode
              </p>
              <p className="text-[var(--admin-muted)]">
                Testing here records only in your browser&apos;s Admin preview storage and never affects student scores.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => handleToggleLevelVisible(selectedPuzzle.id, !isSelectedVisible)}
                className="rounded-xl gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {isSelectedVisible ? (
                  <>
                    <Eye className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Student Visible: ON</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5 text-amber-500" />
                    <span>Student Visible: OFF</span>
                  </>
                )}
              </Button>

              <Button
                type="button"
                size="sm"
                disabled={saving}
                variant={isSelectedVerified ? "outline" : "default"}
                onClick={() => handleToggleVerified(selectedPuzzle.id, !isSelectedVerified)}
                className={cn(
                  "rounded-xl gap-1.5 whitespace-nowrap cursor-pointer",
                  isSelectedVerified
                    ? "border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                    : "bg-emerald-600 hover:bg-emerald-700 text-white"
                )}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isSelectedVerified ? "Admin Verified ✓" : "Mark Level Verified"}</span>
              </Button>
            </div>
          </div>

          <ScenarioStage
            puzzle={selectedPuzzle}
            lang={previewLang}
            adminPreview={true}
            hasNextLevel={selectedIndex >= 0 && selectedIndex + 1 < SCENARIO_PUZZLES.length}
            nextLevelLabel="Preview Next Level"
            onAttemptCompleted={handleAdminAttemptCompleted}
            onNextLevel={() => {
              if (selectedIndex >= 0 && selectedIndex + 1 < SCENARIO_PUZZLES.length) {
                setSelectedPuzzleId(SCENARIO_PUZZLES[selectedIndex + 1].id);
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}
