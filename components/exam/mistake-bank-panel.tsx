"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  Search,
  RotateCcw,
  Play,
  BookOpen,
  Check,
  Filter,
  Loader2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import {
  getMistakeBankSnapshot,
  resetMasteredMistakes,
  toggleMistakeMastered,
  type MistakeBankEntry,
  type MistakeBankSnapshot,
} from "@/lib/missed-questions-practice";
import { SmartImage } from "@/components/smart-image";
import { cn } from "@/lib/utils";
import type { CanonicalExamLanguage } from "@/lib/exam-settings";

interface MistakeBankModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId?: string | null;
  onStartDrill: (options: {
    maxQuestions: number;
    language: CanonicalExamLanguage | "all";
    questionIds?: string[];
  }) => void;
  onCountChanged?: (activeCount: number) => void;
}

export function MistakeBankModal({
  open,
  onOpenChange,
  userId,
  onStartDrill,
  onCountChanged,
}: MistakeBankModalProps) {
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en);

  const [loading, setLoading] = useState(false);
  const [snapshot, setSnapshot] = useState<MistakeBankSnapshot>({
    entries: [],
    activeCount: 0,
    masteredCount: 0,
    totalCount: 0,
    sourceAttemptCount: 0,
  });
  const [statusFilter, setStatusFilter] = useState<"active" | "mastered" | "all">("active");
  const [langFilter, setLangFilter] = useState<CanonicalExamLanguage | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !userId) return;
    let active = true;
    setLoading(true);
    void getMistakeBankSnapshot(userId, { hydrateRemote: true })
      .then((res) => {
        if (!active) return;
        setSnapshot(res);
        onCountChanged?.(res.activeCount);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, userId, onCountChanged]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snapshot.entries.filter((entry) => {
      if (statusFilter === "active" && entry.mastered) return false;
      if (statusFilter === "mastered" && !entry.mastered) return false;
      if (langFilter !== "all" && entry.examLanguage !== langFilter) return false;
      if (q) {
        const hay = [
          entry.question.question,
          entry.question.option_a,
          entry.question.option_b,
          entry.question.option_c,
          entry.question.option_d,
          entry.question.explanation || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [snapshot.entries, statusFilter, langFilter, searchQuery]);

  const handleToggleMastered = async (entry: MistakeBankEntry) => {
    if (!userId) return;
    setTogglingId(entry.questionId);
    try {
      const nextMastered = !entry.mastered;
      await toggleMistakeMastered(userId, entry.questionId, nextMastered);
      const updatedEntries = snapshot.entries.map((e) =>
        e.questionId === entry.questionId
          ? { ...e, mastered: nextMastered, masteredAt: nextMastered ? Date.now() : undefined }
          : e
      );
      const activeCount = updatedEntries.filter((e) => !e.mastered).length;
      const masteredCount = updatedEntries.filter((e) => e.mastered).length;
      setSnapshot({
        ...snapshot,
        entries: updatedEntries,
        activeCount,
        masteredCount,
      });
      onCountChanged?.(activeCount);
    } finally {
      setTogglingId(null);
    }
  };

  const handleResetMastered = async () => {
    if (!userId) return;
    await resetMasteredMistakes(userId);
    const updatedEntries = snapshot.entries.map((e) => ({
      ...e,
      mastered: false,
      masteredAt: undefined,
    }));
    setSnapshot({
      ...snapshot,
      entries: updatedEntries,
      activeCount: updatedEntries.length,
      masteredCount: 0,
    });
    onCountChanged?.(updatedEntries.length);
  };

  const launchDrill = (count: number) => {
    const targetIds = filteredEntries
      .filter((e) => (statusFilter === "mastered" ? true : !e.mastered))
      .slice(0, count)
      .map((e) => e.questionId);
    onOpenChange(false);
    onStartDrill({
      maxQuestions: count,
      language: langFilter,
      questionIds: targetIds.length > 0 ? targetIds : undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl w-[95vw] max-h-[90dvh] flex flex-col p-0 overflow-hidden gap-0">
        <DialogHeader className="px-4 sm:px-6 pt-5 pb-4 border-b border-border/60 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="text-base sm:text-lg font-bold tracking-tight flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  {loc("Ububiko bw'Ibyakugoye", "Banque d'erreurs", "Mistake Bank")}
                </span>
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-1 tabular-nums">
                {snapshot.activeCount} {loc("bisigaye", "actives", "active")} ·{" "}
                {snapshot.masteredCount} {loc("byatsinzwe", "maîtrisées", "mastered")} ·{" "}
                {snapshot.sourceAttemptCount} {loc("ibizamini", "examens sources", "source exams")}
              </DialogDescription>
            </div>

            {snapshot.activeCount > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {[5, 10, 20].map((qty) => (
                  <Button
                    key={qty}
                    type="button"
                    size="sm"
                    variant={qty === 10 ? "default" : "outline"}
                    onClick={() => launchDrill(qty)}
                    className={cn(
                      "min-h-[40px] px-3 text-xs font-semibold rounded-lg tabular-nums cursor-pointer",
                      qty === 10 && "bg-amber-600 hover:bg-amber-700 text-white"
                    )}
                  >
                    <Play className="w-3.5 h-3.5 mr-1 fill-current" />
                    <span>
                      {loc(`Ibibazo ${Math.min(qty, snapshot.activeCount)}`, `Quiz ${Math.min(qty, snapshot.activeCount)}`, `Drill ${Math.min(qty, snapshot.activeCount)}`)}
                    </span>
                  </Button>
                ))}
              </div>
            )}
          </div>
        </DialogHeader>

        {/* Filter Bar */}
        <div className="px-4 sm:px-6 py-3 bg-muted/25 border-b border-border/50 flex flex-col sm:flex-row gap-2.5 shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={loc("Shakisha ikibazo...", "Rechercher une question...", "Search missed questions...")}
              className="w-full min-h-[40px] pl-8 pr-3 py-1.5 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto">
            <div className="inline-flex items-center rounded-lg border border-border bg-background p-0.5 shrink-0">
              {(
                [
                  { id: "active", label: loc("Bisigaye", "Actives", "Active") },
                  { id: "mastered", label: loc("Byakemutse", "Maîtrisées", "Mastered") },
                  { id: "all", label: loc("Byose", "Tout", "All") },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={cn(
                    "px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                    statusFilter === tab.id
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 min-h-[38px] shrink-0">
              <Filter className="w-3.5 h-3.5 text-muted-foreground" />
              <select
                value={langFilter}
                onChange={(e) => setLangFilter(e.target.value as CanonicalExamLanguage | "all")}
                aria-label={loc("Ururimi", "Langue", "Language")}
                className="bg-transparent text-xs font-medium focus:outline-none py-1 cursor-pointer"
              >
                <option value="all">{loc("Indimi Zose", "Toutes langues", "All Languages")}</option>
                <option value="Kinyarwanda">Kinyarwanda</option>
                <option value="English">English</option>
                <option value="French">Français</option>
              </select>
            </div>
          </div>
        </div>

        {/* Scrollable Mistake List */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-3">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
              <span className="text-xs">
                {loc("Turimo gukusanya ibibazo byakugoye...", "Chargement de votre banque d'erreurs...", "Loading your Mistake Bank...")}
              </span>
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="py-14 text-center space-y-2.5">
              <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500/70" />
              <p className="text-sm font-semibold text-foreground">
                {snapshot.totalCount === 0
                  ? loc(
                      "Nta bibazo byakugoye biraboneka!",
                      "Aucune erreur enregistrée pour le moment !",
                      "No missed questions recorded yet!"
                    )
                  : statusFilter === "active" && snapshot.masteredCount > 0
                  ? loc(
                      "Watsinze ibibazo byose byari byakugoye!",
                      "Bravo ! Vous avez maîtrisé toutes vos erreurs actives.",
                      "Awesome! You mastered all active mistakes."
                    )
                  : loc("Nta kibazo gihuye n'ibyo washatse.", "Aucune question correspondante.", "No questions match this filter.")}
              </p>
              {snapshot.masteredCount > 0 && statusFilter === "active" && (
                <button
                  type="button"
                  onClick={() => void handleResetMastered()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {loc("Garura ibyo watsinze ubisubiremo", "Réinitialiser les questions maîtrisées", "Restore mastered questions for review")}
                  </span>
                </button>
              )}
            </div>
          ) : (
            filteredEntries.map((entry, idx) => {
              const q = entry.question;
              const options = [
                { key: "A", text: q.option_a },
                { key: "B", text: q.option_b },
                { key: "C", text: q.option_c },
                { key: "D", text: q.option_d },
              ].filter((o) => Boolean(o.text));

              return (
                <article
                  key={entry.questionId}
                  className={cn(
                    "rounded-xl border p-3.5 sm:p-4 space-y-3 transition-colors",
                    entry.mastered
                      ? "border-emerald-500/25 bg-emerald-500/[0.03]"
                      : "border-border/80 bg-card/80"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="text-[11px] text-muted-foreground tabular-nums flex items-center flex-wrap gap-x-2 gap-y-0.5">
                        <span className="font-mono font-semibold text-foreground">
                          #{idx + 1}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{entry.examLanguage}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-600 dark:text-amber-400 font-medium">
                          {loc(`Wabikubye ${entry.missCount}×`, `Manqué ${entry.missCount}×`, `Missed ${entry.missCount}×`)}
                        </span>
                        {entry.mastered && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              {loc("Byakemutse", "Maîtrisé", "Mastered")}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="text-xs sm:text-sm font-semibold text-foreground leading-snug">
                        {q.question}
                      </h3>
                    </div>

                    <button
                      type="button"
                      disabled={togglingId === entry.questionId}
                      onClick={() => void handleToggleMastered(entry)}
                      className={cn(
                        "inline-flex items-center gap-1 min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-medium shrink-0 transition-colors cursor-pointer",
                        entry.mastered
                          ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                          : "border-border bg-background text-muted-foreground hover:text-foreground hover:bg-muted/60"
                      )}
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {entry.mastered
                          ? loc("Subiramo", "Réouvrir", "Re-open")
                          : loc("Nabimenye", "Maîtrisé", "Mark Mastered")}
                      </span>
                    </button>
                  </div>

                  {q.question_image && (
                    <div className="w-full max-w-[220px] rounded-lg border border-border/60 bg-white dark:bg-zinc-950 p-2 overflow-hidden">
                      <SmartImage
                        src={q.question_image}
                        alt={q.question || loc("Ifoto y'ikibazo", "Illustration de la question", "Question illustration")}
                        width={220}
                        className="w-full h-28 object-contain"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {options.map((opt) => {
                      const isCorrect = q.correct_answer === opt.key;
                      const isChosenWrong =
                        entry.lastSelectedAnswer === opt.key && !isCorrect;

                      return (
                        <div
                          key={opt.key}
                          className={cn(
                            "flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs leading-snug",
                            isCorrect
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 font-medium"
                              : isChosenWrong
                              ? "border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200"
                              : "border-border/50 bg-muted/20 text-muted-foreground"
                          )}
                        >
                          <span className="shrink-0 mt-0.5">
                            {isCorrect ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            ) : isChosenWrong ? (
                              <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                            ) : (
                              <span className="inline-block w-3.5 text-center font-mono text-[10px]">
                                {opt.key}
                              </span>
                            )}
                          </span>
                          <span className="min-w-0 break-words">
                            <span className="font-mono font-semibold mr-1">{opt.key}.</span>
                            {opt.text}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {q.explanation && (
                    <p className="text-[11px] sm:text-xs text-muted-foreground bg-muted/40 rounded-lg px-3 py-2 leading-relaxed">
                      <span className="font-semibold text-foreground">
                        {loc("Ibisobanuro:", "Explication :", "Explanation:")}{" "}
                      </span>
                      {q.explanation}
                    </p>
                  )}
                </article>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
