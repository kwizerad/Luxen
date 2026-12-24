"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { authFetch } from "@/lib/e2e-crypto";
import { rotaAudio } from "@/lib/rota/audio";
import {
  getRotaCategoryLabel,
  getRotaDifficultyLabel,
  type RotaStrings,
} from "@/lib/rota/i18n";
import type {
  RotaCategory,
  RotaCategoryRecord,
  RotaDifficulty,
  RotaDifficultyLevel,
  RotaGlossaryTerm,
  RotaLanguage,
  RotaOptionItem,
  RotaOptionLetter,
  RotaQuestionMode,
  RotaResponseType,
  RotaTrickStyle,
} from "@/lib/rota/types";
import { RoadSignSvg, SpeedLimitTimerSign } from "./road-sign-svg";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Search,
  Send,
  Shuffle,
  Loader2,
  BookOpen,
  MessageSquarePlus,
  ListChecks,
  X,
  Dices,
  Sparkles,
  Image as ImageIcon,
} from "lucide-react";
import { toast } from "sonner";

interface PreviewQuestion {
  id: string;
  prompt: string;
  category: string;
  difficulty: Exclude<RotaDifficulty, "all">;
  options?: RotaOptionItem[];
  imageUrl?: string | null;
  svgSignId?: string | null;
  hasImage?: boolean;
  source: "navo" | "rota";
}

interface RotaQuestionComposerProps {
  language: RotaLanguage;
  strings: RotaStrings;
  targetPlayerName: string;
  initialCategory: RotaCategory;
  initialDifficulty: RotaDifficulty;
  useDifficulty: boolean;
  enabledDifficulties: RotaDifficultyLevel[];
  categories: RotaCategoryRecord[];
  askDeadlineAt: number | null;
  submitting: boolean;
  onSubmitQuestion: (payload: Record<string, any>) => Promise<void>;
}

export function RotaQuestionComposer({
  language,
  strings,
  targetPlayerName,
  initialCategory,
  initialDifficulty,
  useDifficulty,
  enabledDifficulties,
  categories,
  askDeadlineAt,
  submitting,
  onSubmitQuestion,
}: RotaQuestionComposerProps) {
  const prefersReduced = useReducedMotion();
  const [tab, setTab] = useState<RotaQuestionMode>("bank");
  const [category, setCategory] = useState<RotaCategory>(initialCategory);
  const [difficulty, setDifficulty] = useState<RotaDifficulty>(
    useDifficulty ? initialDifficulty : "all"
  );
  const [query, setQuery] = useState("");
  const [imagesOnly, setImagesOnly] = useState(false);
  const [loadingBank, setLoadingBank] = useState(false);
  const [bankItems, setBankItems] = useState<PreviewQuestion[]>([]);

  // Random question spinner reel + preview displayed in front of questioner
  const [loadingRandom, setLoadingRandom] = useState(false);
  const [spinningReel, setSpinningReel] = useState(false);
  const [reelItem, setReelItem] = useState<PreviewQuestion | null>(null);
  const [randomPreview, setRandomPreview] = useState<PreviewQuestion | null>(null);
  const [seenRandomIds, setSeenRandomIds] = useState<string[]>([]);
  const reelTimersRef = useRef<number[]>([]);

  // Explain This (Ubusobanuro bw'Amagambo) state
  const [termQuery, setTermQuery] = useState("");
  const [terms, setTerms] = useState<RotaGlossaryTerm[]>([]);
  const [loadingTerms, setLoadingTerms] = useState(false);
  const [selectedTermId, setSelectedTermId] = useState<string>("");
  const [trickStyle, setTrickStyle] = useState<RotaTrickStyle>("direct");
  const [termCustomPrompt, setTermCustomPrompt] = useState("");
  const [termResponseType, setTermResponseType] = useState<RotaResponseType>("open_ended");
  const [spinningTerm, setSpinningTerm] = useState(false);

  // Custom question state
  const [customTopic, setCustomTopic] = useState("");
  const [generatingAiCustom, setGeneratingAiCustom] = useState(false);
  const [customPrompt, setCustomPrompt] = useState("");
  const [customResponseType, setCustomResponseType] = useState<RotaResponseType>("open_ended");
  const [customOptions, setCustomOptions] = useState<[string, string, string, string]>(["", "", "", ""]);
  const [customCorrect, setCustomCorrect] = useState<RotaOptionLetter>("A");
  const [customReference, setCustomReference] = useState("");

  const [secondsLeft, setSecondsLeft] = useState<number>(45);
  const [maxComposerSeconds, setMaxComposerSeconds] = useState<number>(45);

  const categoryChoices: RotaCategory[] = [
    "all",
    ...(categories.length > 0
      ? categories.map((c) => c.slug)
      : ["road_signs", "right_of_way", "speed_limits", "intersections"]),
  ];

  useEffect(() => {
    return () => {
      reelTimersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  useEffect(() => {
    if (!askDeadlineAt) return;
    const initial = Math.max(1, Math.ceil((askDeadlineAt - Date.now()) / 1000));
    setMaxComposerSeconds(Math.max(45, initial));
    const update = () => {
      setSecondsLeft(Math.max(0, Math.ceil((askDeadlineAt - Date.now()) / 1000)));
    };
    update();
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [askDeadlineAt]);

  const enabledDiffKey = enabledDifficulties.join(",");
  const lastBankKeyRef = useRef<string>("");
  const lastGlossaryKeyRef = useRef<string>("");

  useEffect(() => {
    if (tab !== "bank") return;
    const reqKey = [
      language,
      category,
      useDifficulty ? difficulty : "all",
      String(useDifficulty),
      enabledDiffKey,
      String(imagesOnly),
      query.trim(),
    ].join("|");
    if (reqKey === lastBankKeyRef.current) return;

    let active = true;
    const handle = window.setTimeout(async () => {
      setLoadingBank(true);
      try {
        const sp = new URLSearchParams({
          lang: language,
          category,
          difficulty: useDifficulty ? difficulty : "all",
          useDifficulty: String(useDifficulty),
          enabledDifficulties: enabledDiffKey,
          imagesOnly: String(imagesOnly),
          q: query,
          mode: "bank",
        });
        const res = await authFetch(`/api/rota/questions?${sp.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (active && Array.isArray(data.questions)) {
          lastBankKeyRef.current = reqKey;
          setBankItems(data.questions);
        }
      } catch {
        // Ignore transient search error
      } finally {
        if (active) setLoadingBank(false);
      }
    }, 220);

    return () => {
      active = false;
      window.clearTimeout(handle);
    };
  }, [tab, language, category, difficulty, useDifficulty, enabledDiffKey, imagesOnly, query]);

  useEffect(() => {
    if (tab !== "explain_term") return;
    const reqKey = [language, category, termQuery.trim()].join("|");
    if (reqKey === lastGlossaryKeyRef.current) return;

    let active = true;
    const handle = window.setTimeout(async () => {
      setLoadingTerms(true);
      try {
        const sp = new URLSearchParams({
          lang: language,
          category,
          q: termQuery,
          mode: "glossary",
        });
        const res = await authFetch(`/api/rota/questions?${sp.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (active && Array.isArray(data.terms)) {
          lastGlossaryKeyRef.current = reqKey;
          setTerms(data.terms);
          if (data.terms[0]?.id) {
            setSelectedTermId((prev) => prev || data.terms[0].id);
          }
        }
      } catch {
        // Ignore
      } finally {
        if (active) setLoadingTerms(false);
      }
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(handle);
    };
  }, [tab, language, category, termQuery]);

  const handleDrawRandomPreview = async () => {
    reelTimersRef.current.forEach((id) => window.clearTimeout(id));
    reelTimersRef.current = [];
    setLoadingRandom(true);
    setSpinningReel(true);

    try {
      const sp = new URLSearchParams({
        lang: language,
        category,
        difficulty: useDifficulty ? difficulty : "all",
        useDifficulty: String(useDifficulty),
        enabledDifficulties: enabledDifficulties.join(","),
        imagesOnly: String(imagesOnly),
        mode: "random",
        exclude: seenRandomIds.slice(-12).join(","),
      });
      const res = await authFetch(`/api/rota/questions?${sp.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setSpinningReel(false);
        return;
      }
      const data = await res.json();
      const target: PreviewQuestion | null = data?.question || null;
      if (!target) {
        setSpinningReel(false);
        return;
      }

      if (prefersReduced || bankItems.length === 0) {
        setRandomPreview(target);
        setSeenRandomIds((prev) => [...prev.slice(-15), target.id]);
        setSpinningReel(false);
        rotaAudio.playLand();
        return;
      }

      // Dramatic slot/spinner reel cycle before snapping to the landed question
      const delays = [60, 130, 220, 330, 470, 640, 840];
      delays.forEach((ms, idx) => {
        const tId = window.setTimeout(() => {
          const decoy = bankItems[Math.floor(Math.random() * bankItems.length)];
          setReelItem(decoy);
          rotaAudio.playTick();
          if (idx === delays.length - 1) {
            const settleId = window.setTimeout(() => {
              setRandomPreview(target);
              setReelItem(null);
              setSpinningReel(false);
              setSeenRandomIds((prev) => [...prev.slice(-15), target.id]);
              rotaAudio.playLand();
            }, 220);
            reelTimersRef.current.push(settleId);
          }
        }, ms);
        reelTimersRef.current.push(tId);
      });
    } catch {
      setSpinningReel(false);
    } finally {
      setLoadingRandom(false);
    }
  };

  const handleRandomTerm = () => {
    if (terms.length === 0) return;
    const styles: RotaTrickStyle[] = ["direct", "scenario", "mistake"];

    if (prefersReduced || terms.length === 1) {
      const next = terms[Math.floor(Math.random() * terms.length)];
      setSelectedTermId(next.id);
      setTrickStyle(styles[Math.floor(Math.random() * styles.length)]);
      rotaAudio.playLand();
      return;
    }

    setSpinningTerm(true);
    const steps = [70, 160, 270, 410, 580];
    steps.forEach((ms, idx) => {
      const tId = window.setTimeout(() => {
        const pick = terms[Math.floor(Math.random() * terms.length)];
        setSelectedTermId(pick.id);
        setTrickStyle(styles[idx % styles.length]);
        rotaAudio.playTick();
        if (idx === steps.length - 1) {
          setSpinningTerm(false);
          rotaAudio.playLand();
        }
      }, ms);
      reelTimersRef.current.push(tId);
    });
  };

  const handleGenerateAiCustom = async () => {
    setGeneratingAiCustom(true);
    try {
      const sp = new URLSearchParams({
        mode: "ai_custom",
        lang: language,
        category,
        difficulty: useDifficulty ? difficulty : "all",
        responseType: customResponseType,
        topic: customTopic.trim(),
      });
      const res = await authFetch(`/api/rota/questions?${sp.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.question) {
        toast.error(data?.error || strings.sofiaFailedHint);
        return;
      }
      const q = data.question;
      setCustomPrompt(q.prompt || "");
      if (Array.isArray(q.options) && q.options.length === 4) {
        setCustomOptions([
          String(q.options[0] || ""),
          String(q.options[1] || ""),
          String(q.options[2] || ""),
          String(q.options[3] || ""),
        ]);
      }
      if (q.correctAnswer === "A" || q.correctAnswer === "B" || q.correctAnswer === "C" || q.correctAnswer === "D") {
        setCustomCorrect(q.correctAnswer);
      }
      setCustomReference(q.explanation || q.referenceAnswer || "");
      rotaAudio.playLand();
    } catch {
      toast.error(strings.sofiaFailedHint);
    } finally {
      setGeneratingAiCustom(false);
    }
  };

  const activeTerm = terms.find((t) => t.id === selectedTermId) || terms[0] || null;
  const previewTermPrompt = activeTerm
    ? trickStyle === "custom"
      ? termCustomPrompt
      : activeTerm.trickPrompts[language][trickStyle]
    : "";

  const displayPreview = spinningReel ? reelItem || randomPreview : randomPreview;

  return (
    <div className="space-y-4 w-full">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-foreground">
            {strings.askingNow} · {targetPlayerName}
          </h3>
          <p className="text-xs text-muted-foreground">{strings.glossaryHint}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <SpeedLimitTimerSign
            seconds={secondsLeft}
            maxSeconds={maxComposerSeconds}
            size="sm"
            className="w-12 h-12"
          />
          <motion.div whileHover={prefersReduced ? undefined : { scale: 1.03 }} whileTap={prefersReduced ? undefined : { scale: 0.96 }}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting || loadingRandom || spinningReel}
              onClick={() => void handleDrawRandomPreview()}
              className="min-h-[38px] whitespace-nowrap"
            >
              {loadingRandom || spinningReel ? (
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              ) : (
                <Dices className="w-3.5 h-3.5 mr-1.5 text-primary" />
              )}
              {strings.randomQuestion}
            </Button>
          </motion.div>
        </div>
      </div>

      {/* Dramatic Random Question Spinner Reel / Preview Card */}
      <AnimatePresence mode="wait">
        {(spinningReel || displayPreview) && (
          <motion.div
            key={spinningReel ? `spin-${reelItem?.id || "0"}` : `landed-${displayPreview?.id}`}
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 26 }}
            className="rounded-xl border border-primary/50 bg-primary/5 p-4 space-y-3 overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-2">
                <motion.span
                  animate={spinningReel && !prefersReduced ? { rotate: 360 } : { rotate: 0 }}
                  transition={
                    spinningReel
                      ? { repeat: Infinity, duration: 0.45, ease: "linear" }
                      : { duration: 0.2 }
                  }
                  className="inline-flex text-primary shrink-0"
                >
                  <Dices className="w-4 h-4" />
                </motion.span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-primary uppercase tracking-wide">
                    {strings.randomPreviewTitle}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{strings.randomPreviewHint}</p>
                </div>
              </div>
              {!spinningReel && (
                <button
                  type="button"
                  onClick={() => setRandomPreview(null)}
                  aria-label={strings.closePreview}
                  className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {displayPreview ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                  {displayPreview.svgSignId ? (
                    <div className="shrink-0 flex items-center justify-center rounded-lg bg-background border border-border p-2 w-20 h-20">
                      <RoadSignSvg signId={displayPreview.svgSignId} className="w-14 h-14" />
                    </div>
                  ) : displayPreview.imageUrl ? (
                    <div className="shrink-0 flex items-center justify-center rounded-lg bg-white border border-border p-1.5 w-28 h-22 overflow-hidden">
                      <img
                        src={displayPreview.imageUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain rounded"
                      />
                    </div>
                  ) : null}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-sm font-semibold text-foreground leading-snug">
                      {displayPreview.prompt}
                    </p>
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      {getRotaCategoryLabel(displayPreview.category, language, categories)}
                      {useDifficulty
                        ? ` · ${getRotaDifficultyLabel(displayPreview.difficulty, language)}`
                        : ""}
                    </p>
                  </div>
                </div>

                {!spinningReel &&
                  Array.isArray(displayPreview.options) &&
                  displayPreview.options.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {displayPreview.options.map((opt, idx) => (
                        <motion.div
                          key={opt.letter}
                          initial={prefersReduced ? false : { opacity: 0, x: -6 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: idx * 0.045, duration: 0.2 }}
                          className="flex items-start gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
                        >
                          <span className="font-mono font-bold text-primary shrink-0">
                            {opt.letter}.
                          </span>
                          <div className="min-w-0 flex-1 space-y-1">
                            {opt.imageUrl && (
                              <div className="w-16 h-12 rounded bg-white border border-border/60 p-0.5 overflow-hidden">
                                <img
                                  src={opt.imageUrl}
                                  alt={opt.text || opt.letter}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-contain"
                                />
                              </div>
                            )}
                            {opt.text && <span className="leading-snug block">{opt.text}</span>}
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={loadingRandom || spinningReel || submitting}
                    onClick={() => void handleDrawRandomPreview()}
                    className="min-h-[40px] whitespace-nowrap"
                  >
                    <Shuffle className="w-3.5 h-3.5 mr-1.5" />
                    {strings.pickAnother}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={submitting || spinningReel}
                    onClick={() =>
                      void onSubmitQuestion({
                        mode: "bank",
                        questionId: displayPreview.id,
                      })
                    }
                    className="min-h-[40px] px-5 font-semibold whitespace-nowrap"
                  >
                    {submitting ? (
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    {strings.sendQuestion}
                  </Button>
                </div>
              </>
            ) : (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                <span>...</span>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3 Mode Segmented Tabs */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-muted">
        {(
          [
            { id: "bank", label: strings.tabExisting, icon: ListChecks },
            { id: "explain_term", label: strings.tabExplain, icon: BookOpen },
            { id: "custom", label: strings.tabCustom, icon: MessageSquarePlus },
          ] as const
        ).map((tItem) => {
          const Icon = tItem.icon;
          const active = tab === tItem.id;
          return (
            <button
              key={tItem.id}
              type="button"
              onClick={() => setTab(tItem.id)}
              className={`relative flex items-center justify-center gap-1.5 min-h-[40px] px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="rota-composer-tab-bg"
                  transition={{ type: "spring", stiffness: 450, damping: 32 }}
                  className="absolute inset-0 rounded-md bg-card shadow-sm"
                />
              )}
              <Icon className="w-3.5 h-3.5 shrink-0 relative z-10" />
              <span className="truncate relative z-10">{tItem.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Existing / Search */}
      {tab === "bank" && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={strings.searchPlaceholder}
                className="pl-9 min-h-[42px] bg-background"
              />
            </div>
            <div className="flex items-center gap-1 p-1 rounded-md border border-border bg-background shrink-0">
              <button
                type="button"
                onClick={() => setImagesOnly(false)}
                className={`px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer transition-colors ${
                  !imagesOnly
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {strings.allQuestionsFilter}
              </button>
              <button
                type="button"
                onClick={() => setImagesOnly(true)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer transition-colors ${
                  imagesOnly
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                {strings.imagesFilterBtn}
              </button>
            </div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as RotaCategory)}
              className="min-h-[42px] rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground"
            >
              {categoryChoices.map((c) => (
                <option key={c} value={c}>
                  {getRotaCategoryLabel(c, language, categories)}
                </option>
              ))}
            </select>
            {useDifficulty && (
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as RotaDifficulty)}
                className="min-h-[42px] rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground"
              >
                {(["all", ...enabledDifficulties] as RotaDifficulty[]).map((d) => (
                  <option key={d} value={d}>
                    {getRotaDifficultyLabel(d, language)}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div
            className={`max-h-[300px] overflow-y-auto divide-y divide-border rounded-lg border border-border bg-background transition-opacity duration-150 ${
              loadingBank && bankItems.length > 0 ? "opacity-65" : "opacity-100"
            }`}
          >
            {loadingBank && bankItems.length === 0 ? (
              <div className="flex items-center justify-center py-8 gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                <span>...</span>
              </div>
            ) : bankItems.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-8">
                {strings.noQuestionsFound}
              </p>
            ) : (
              bankItems.map((item) => (
                <motion.button
                  key={item.id}
                  type="button"
                  disabled={submitting}
                  initial={false}
                  whileHover={prefersReduced ? undefined : { x: 3 }}
                  whileTap={prefersReduced ? undefined : { scale: 0.99 }}
                  onClick={() =>
                    void onSubmitQuestion({
                      mode: "bank",
                      questionId: item.id,
                    })
                  }
                  className="w-full text-left px-3.5 py-3 hover:bg-muted/70 transition-colors flex items-center gap-3 cursor-pointer"
                >
                  {item.svgSignId ? (
                    <RoadSignSvg signId={item.svgSignId} className="w-10 h-10 shrink-0" />
                  ) : item.imageUrl ? (
                    <div className="w-12 h-10 rounded bg-white border border-border/70 p-0.5 shrink-0 overflow-hidden">
                      <img
                        src={item.imageUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  ) : item.hasImage ? (
                    <div className="w-10 h-10 rounded border border-border bg-muted/70 flex items-center justify-center shrink-0">
                      <ImageIcon className="w-4 h-4 text-primary" />
                    </div>
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground line-clamp-2">
                      {item.prompt}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                      {getRotaCategoryLabel(item.category, language, categories)}
                      {useDifficulty
                        ? ` · ${getRotaDifficultyLabel(item.difficulty, language)}`
                        : ""}
                      {item.hasImage ? ` · ${strings.imageQuestionBadge}` : ""}
                      {" · "}
                      {item.source === "navo" ? "Navo Bank" : "Rota"}
                    </p>
                  </div>
                  <Send className="w-4 h-4 text-primary shrink-0" />
                </motion.button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Explain This (Ubusobanuro bw'Amagambo) */}
      {tab === "explain_term" && (
        <div className="space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">
              {strings.glossaryTitle}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRandomTerm}
                disabled={terms.length === 0 || spinningTerm}
                className="h-9 text-xs whitespace-nowrap"
              >
                <Shuffle className={`w-3.5 h-3.5 mr-1 ${spinningTerm ? "animate-spin" : ""}`} />
                {strings.randomTerm}
              </Button>
              <div className="relative sm:w-52">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={termQuery}
                  onChange={(e) => setTermQuery(e.target.value)}
                  placeholder={strings.searchPlaceholder}
                  className="pl-8 h-9 text-xs bg-background"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[168px] overflow-y-auto pr-1">
            {loadingTerms ? (
              <div className="col-span-full py-6 flex justify-center">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
              </div>
            ) : (
              terms.map((entry) => {
                const isSelected = activeTerm?.id === entry.id;
                return (
                  <motion.button
                    key={entry.id}
                    type="button"
                    whileTap={prefersReduced ? undefined : { scale: 0.98 }}
                    onClick={() => setSelectedTermId(entry.id)}
                    className={`text-left px-3 py-2.5 rounded-lg border transition-colors min-h-[44px] cursor-pointer ${
                      isSelected
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-background hover:bg-muted/60 text-foreground"
                    }`}
                  >
                    <p className="text-xs font-semibold truncate">{entry.term[language]}</p>
                    <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                      {getRotaCategoryLabel(entry.category, language, categories)}
                      {useDifficulty
                        ? ` · ${getRotaDifficultyLabel(entry.difficulty, language)}`
                        : ""}
                    </p>
                  </motion.button>
                );
              })
            )}
          </div>

          {activeTerm && (
            <div className="space-y-3 pt-2 border-t border-border">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "direct", label: strings.styleDirect },
                    { id: "scenario", label: strings.styleScenario },
                    { id: "mistake", label: strings.styleMistake },
                    { id: "custom", label: strings.styleCustom },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setTrickStyle(s.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      trickStyle === s.id
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {trickStyle === "custom" ? (
                <Textarea
                  value={termCustomPrompt}
                  onChange={(e) => setTermCustomPrompt(e.target.value)}
                  placeholder={`${activeTerm.term[language]}...`}
                  rows={2}
                  maxLength={240}
                  className="bg-background text-sm"
                />
              ) : (
                <motion.p
                  key={`${activeTerm.id}-${trickStyle}`}
                  initial={prefersReduced ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18 }}
                  className="text-sm font-medium text-foreground bg-muted/60 rounded-lg px-3.5 py-2.5"
                >
                  {previewTermPrompt}
                </motion.p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-muted">
                  <button
                    type="button"
                    onClick={() => setTermResponseType("open_ended")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                      termResponseType === "open_ended"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground"
                    }`}
                  >
                    {strings.openEnded}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTermResponseType("mcq")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                      termResponseType === "mcq"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground"
                    }`}
                  >
                    {strings.multipleChoice}
                  </button>
                </div>

                <Button
                  type="button"
                  disabled={
                    submitting ||
                    (trickStyle === "custom" && termCustomPrompt.trim().length < 5)
                  }
                  onClick={() =>
                    void onSubmitQuestion({
                      mode: "explain_term",
                      termId: activeTerm.id,
                      trickStyle,
                      customPrompt: termCustomPrompt,
                      responseType: termResponseType,
                    })
                  }
                  className="min-h-[42px] whitespace-nowrap"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                  ) : (
                    <Send className="w-4 h-4 mr-1.5" />
                  )}
                  {strings.sendQuestion}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Ask Anything Else */}
      {tab === "custom" && (
        <div className="space-y-3">
          {/* Sofia AI question generator bar */}
          <div className="rounded-xl border border-primary/35 bg-primary/5 p-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <Input
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
              placeholder={strings.aiTopicPlaceholder}
              maxLength={120}
              className="h-9 text-xs bg-background flex-1"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={generatingAiCustom || submitting}
              onClick={() => void handleGenerateAiCustom()}
              className="h-9 text-xs font-semibold whitespace-nowrap border-primary/40 text-primary hover:bg-primary/10"
            >
              {generatingAiCustom ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 mr-1.5" />
              )}
              {generatingAiCustom ? strings.generatingQuestion : strings.aiGenerateQuestion}
            </Button>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">
              {strings.customPromptLabel}
            </label>
            <Textarea
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              placeholder={strings.customPromptPlaceholder}
              rows={2}
              maxLength={260}
              className="bg-background text-sm"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-muted w-fit">
            <button
              type="button"
              onClick={() => setCustomResponseType("open_ended")}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                customResponseType === "open_ended"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground"
              }`}
            >
              {strings.openEnded}
            </button>
            <button
              type="button"
              onClick={() => setCustomResponseType("mcq")}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                customResponseType === "mcq"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground"
              }`}
            >
              {strings.multipleChoice}
            </button>
          </div>

          {customResponseType === "mcq" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(["A", "B", "C", "D"] as RotaOptionLetter[]).map((letter, idx) => (
                <div key={letter} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCustomCorrect(letter)}
                    aria-label={`${strings.correctOption} ${letter}`}
                    className={`w-9 h-9 rounded-md border text-xs font-bold shrink-0 cursor-pointer transition-colors ${
                      customCorrect === letter
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground"
                    }`}
                  >
                    {letter}
                  </button>
                  <Input
                    value={customOptions[idx]}
                    onChange={(e) => {
                      const next: [string, string, string, string] = [...customOptions] as [
                        string,
                        string,
                        string,
                        string,
                      ];
                      next[idx] = e.target.value;
                      setCustomOptions(next);
                    }}
                    placeholder={`${strings.optionPlaceholder} ${letter}`}
                    maxLength={160}
                    className="h-9 text-xs bg-background"
                  />
                </div>
              ))}
            </div>
          ) : (
            <Input
              value={customReference}
              onChange={(e) => setCustomReference(e.target.value)}
              placeholder={strings.judgeNotePlaceholder}
              maxLength={220}
              className="h-9 text-xs bg-background"
            />
          )}

          <div className="flex justify-end pt-1">
            <Button
              type="button"
              disabled={
                submitting ||
                customPrompt.trim().length < 5 ||
                (customResponseType === "mcq" && customOptions.some((o) => !o.trim()))
              }
              onClick={() =>
                void onSubmitQuestion({
                  mode: "custom",
                  prompt: customPrompt,
                  responseType: customResponseType,
                  options: customOptions,
                  correctAnswer: customCorrect,
                  explanation: customReference,
                })
              }
              className="min-h-[42px] whitespace-nowrap"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
              ) : (
                <Send className="w-4 h-4 mr-1.5" />
              )}
              {strings.sendQuestion}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
