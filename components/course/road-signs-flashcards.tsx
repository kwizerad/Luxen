"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence, type PanInfo } from "framer-motion";
import {
  RotateCcw,
  Shuffle,
  Check,
  Repeat,
  Eye,
  CheckCircle2,
  ChevronLeft,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SmartImage } from "@/components/smart-image";
import { useLanguage } from "@/lib/language-context";
import {
  getKnownRoadSignIds,
  saveKnownRoadSignIds,
  type RoadSignCard,
} from "@/lib/offline-study";
import { cn } from "@/lib/utils";

interface RoadSignsFlashcardsProps {
  cards: RoadSignCard[];
  userId?: string | null;
  studyLanguage: string;
  isOffline?: boolean;
  onCardViewed?: (card: RoadSignCard) => void;
  onExit?: () => void;
  className?: string;
}

export function RoadSignsFlashcards({
  cards,
  userId,
  studyLanguage,
  isOffline = false,
  onCardViewed,
  onExit,
  className,
}: RoadSignsFlashcardsProps) {
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en);

  const [knownIds, setKnownIds] = useState<Set<string>>(() =>
    getKnownRoadSignIds(userId, studyLanguage)
  );
  const [deckMode, setDeckMode] = useState<"unlearned" | "all">("unlearned");
  const [queue, setQueue] = useState<RoadSignCard[]>([]);
  const [isFlipped, setIsFlipped] = useState(false);
  const [swipeDir, setSwipeDir] = useState<"left" | "right" | null>(null);
  const [reviewedInSession, setReviewedInSession] = useState(0);

  useEffect(() => {
    setKnownIds(getKnownRoadSignIds(userId, studyLanguage));
  }, [userId, studyLanguage]);

  const rebuildDeck = useCallback(
    (mode: "unlearned" | "all", shuffle = false) => {
      let next =
        mode === "unlearned"
          ? cards.filter((c) => !knownIds.has(c.id))
          : [...cards];
      if (shuffle && next.length > 1) {
        next = [...next];
        for (let i = next.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [next[i], next[j]] = [next[j], next[i]];
        }
      }
      setQueue(next);
      setIsFlipped(false);
      setSwipeDir(null);
    },
    [cards, knownIds]
  );

  const knownIdsRef = useRef<Set<string>>(knownIds);
  useEffect(() => {
    knownIdsRef.current = knownIds;
  }, [knownIds]);

  // Initialize queue when cards or mode change
  useEffect(() => {
    const currentKnown = knownIdsRef.current;
    const filtered =
      deckMode === "unlearned"
        ? cards.filter((c) => !currentKnown.has(c.id))
        : [...cards];
    setQueue(filtered);
    setIsFlipped(false);
    setSwipeDir(null);
  }, [cards, deckMode]);

  const activeCard = queue[0] || null;
  const reportedCardIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!activeCard || isOffline || !onCardViewed) return;
    if (reportedCardIdsRef.current.has(activeCard.id)) return;
    reportedCardIdsRef.current.add(activeCard.id);
    onCardViewed(activeCard);
  }, [activeCard, isOffline, onCardViewed]);

  const knownCount = useMemo(
    () => cards.filter((c) => knownIds.has(c.id)).length,
    [cards, knownIds]
  );

  const handleKnowIt = useCallback(() => {
    if (!activeCard) return;
    setSwipeDir("right");
    const nextKnown = new Set(knownIds);
    nextKnown.add(activeCard.id);
    setKnownIds(nextKnown);
    saveKnownRoadSignIds(userId, studyLanguage, nextKnown);
    setReviewedInSession((n) => n + 1);

    setTimeout(() => {
      setQueue((prev) => prev.slice(1));
      setIsFlipped(false);
      setSwipeDir(null);
    }, 160);
  }, [activeCard, knownIds, userId, studyLanguage]);

  const handleReviewAgain = useCallback(() => {
    if (!activeCard) return;
    setSwipeDir("left");
    setReviewedInSession((n) => n + 1);

    setTimeout(() => {
      setQueue((prev) => {
        if (prev.length <= 1) return prev;
        const [first, ...rest] = prev;
        return [...rest, first];
      });
      setIsFlipped(false);
      setSwipeDir(null);
    }, 160);
  }, [activeCard]);

  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    if (info.offset.x > 85 || info.velocity.x > 450) {
      handleKnowIt();
    } else if (info.offset.x < -85 || info.velocity.x < -450) {
      handleReviewAgain();
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (!activeCard) return;
      if (e.code === "Space" || e.key === "Enter") {
        e.preventDefault();
        setIsFlipped((f) => !f);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleKnowIt();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleReviewAgain();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeCard, handleKnowIt, handleReviewAgain]);

  const handleResetKnown = () => {
    const empty = new Set<string>();
    setKnownIds(empty);
    saveKnownRoadSignIds(userId, studyLanguage, empty);
    setDeckMode("unlearned");
    setQueue([...cards]);
    setIsFlipped(false);
    setReviewedInSession(0);
  };

  const masteryPct = cards.length > 0 ? Math.round((knownCount / cards.length) * 100) : 0;

  return (
    <div
      className={cn(
        "flex-1 min-h-0 flex flex-col justify-between p-3.5 sm:p-6 max-w-2xl mx-auto w-full gap-4 select-none",
        className
      )}
    >
      {/* Top Deck Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1 min-h-[38px] px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium text-foreground cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>{loc("Urutonde", "Grille", "Grid")}</span>
            </button>
          )}
          <div className="text-xs text-muted-foreground tabular-nums">
            <strong className="text-emerald-600 dark:text-emerald-400 font-semibold">
              {knownCount}/{cards.length}
            </strong>{" "}
            {loc("ubyizi", "maîtrisés", "mastered")} · {masteryPct}%
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
            <button
              type="button"
              onClick={() => setDeckMode("unlearned")}
              className={cn(
                "px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                deckMode === "unlearned"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {loc("Ibisigaye", "À revoir", "To Learn")}
            </button>
            <button
              type="button"
              onClick={() => setDeckMode("all")}
              className={cn(
                "px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer",
                deckMode === "all"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {loc("Byose", "Tous", "All")}
            </button>
          </div>

          <button
            type="button"
            onClick={() => rebuildDeck(deckMode, true)}
            title={loc("Vanga amakarita", "Mélanger", "Shuffle deck")}
            aria-label={loc("Vanga amakarita", "Mélanger", "Shuffle deck")}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <Shuffle className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mastery Progress Line */}
      <div className="h-1.5 w-full rounded-full bg-muted dark:bg-white/10 overflow-hidden">
        <div
          className="h-full rounded-full bg-emerald-500 transition-all duration-300"
          style={{ width: `${masteryPct}%` }}
        />
      </div>

      {/* Active Flashcard Stage */}
      <div className="flex-1 min-h-[300px] flex flex-col items-center justify-center py-2">
        {cards.length === 0 ? (
          <div className="text-center space-y-2 max-w-sm">
            <p className="text-sm font-semibold text-foreground">
              {isOffline
                ? loc(
                    "Nta byapa wari warasuzumye biboneka kuri offline muri iki cyiciro.",
                    "Aucun panneau déjà consulté n'est disponible hors ligne dans ce module.",
                    "No previously viewed road sign cards are available offline in this module."
                  )
                : loc(
                    "Nta byapa by'amafoto bibonetse muri iri somo.",
                    "Aucun panneau illustré trouvé dans ce module.",
                    "No visual road sign cards found in this module."
                  )}
            </p>
            {onExit && (
              <Button size="sm" variant="outline" onClick={onExit}>
                {loc("Subira inyuma", "Retour", "Back to Grid")}
              </Button>
            )}
          </div>
        ) : !activeCard ? (
          <div className="w-full rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.05] p-6 sm:p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-bold text-foreground">
                {loc(
                  "Watsinze ibyapa byose muri iki cyiciro!",
                  "Tous les panneaux de cette série sont maîtrisés !",
                  "You mastered every road sign in this deck!"
                )}
              </h2>
              <p className="text-xs text-muted-foreground tabular-nums">
                {cards.length} {loc("ibyapa", "panneaux", "signs")} · {reviewedInSession}{" "}
                {loc("byasubiwemo", "révisions", "swipes this session")}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <Button
                type="button"
                size="sm"
                onClick={() => setDeckMode("all")}
                className="min-h-[42px] bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                {loc("Subiramo Byose", "Revoir tous les panneaux", "Review All Signs")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleResetKnown}
                className="min-h-[42px]"
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                {loc("Tangira Bushya", "Réinitialiser", "Reset Progress")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="w-full space-y-3">
            <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums px-1">
              <span>{activeCard.moduleTitle}</span>
              <span>
                {queue.length} {loc("bisigaye mu rutonde", "restantes", "left in deck")}
              </span>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeCard.id}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.42}
                onDragEnd={handleDragEnd}
                initial={{ opacity: 0, scale: 0.96, y: 8 }}
                animate={
                  swipeDir === "right"
                    ? { x: 260, opacity: 0, rotate: 10 }
                    : swipeDir === "left"
                    ? { x: -260, opacity: 0, rotate: -10 }
                    : { x: 0, opacity: 1, scale: 1, y: 0, rotate: 0 }
                }
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                onClick={() => setIsFlipped((f) => !f)}
                role="button"
                tabIndex={0}
                aria-label={
                  isFlipped
                    ? activeCard.title
                    : loc("Kanda urebe ubusobanuro bw'icyapa", "Appuyez pour voir la signification", "Tap to reveal sign meaning")
                }
                className="w-full min-h-[290px] sm:min-h-[330px] rounded-2xl border border-border/80 dark:border-white/15 bg-card shadow-sm p-5 sm:p-7 flex flex-col items-center justify-center text-center cursor-grab active:cursor-grabbing touch-pan-y"
              >
                {!isFlipped ? (
                  <div className="flex flex-col items-center gap-4 w-full">
                    <div className="w-40 h-40 sm:w-48 sm:h-48 rounded-2xl bg-white dark:bg-zinc-950 border border-border/60 p-3 flex items-center justify-center overflow-hidden shadow-xs">
                      <SmartImage
                        src={activeCard.imageUrl}
                        alt={activeCard.title}
                        width={240}
                        priority
                        className="w-full h-full object-contain pointer-events-none"
                      />
                    </div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <Eye className="w-3.5 h-3.5" />
                      <span>
                        {loc(
                          "Kanda cyangwa ukoreshe Space urebe ubusobanuro",
                          "Appuyez ou Espace pour retourner",
                          "Tap card or press Space to reveal meaning"
                        )}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 w-full max-w-md animate-in fade-in duration-150">
                    <div className="w-16 h-16 rounded-xl bg-white dark:bg-zinc-950 border border-border/60 p-1.5 flex items-center justify-center overflow-hidden">
                      <SmartImage
                        src={activeCard.imageUrl}
                        alt={activeCard.title}
                        width={96}
                        className="w-full h-full object-contain pointer-events-none"
                      />
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-foreground leading-snug">
                      {activeCard.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-h-[170px] overflow-y-auto px-1">
                      {activeCard.meaning}
                    </p>
                    <span className="text-[11px] text-muted-foreground/75 pt-1">
                      {loc("Kanda usubire inyuma", "Appuyez pour voir l'image", "Tap to flip back")}
                    </span>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Thumb-Zone Swipe Action Controls */}
      {activeCard && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleReviewAgain}
              className="min-h-[48px] px-4 py-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15 active:scale-[0.98] text-amber-700 dark:text-amber-300 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Repeat className="w-4 h-4 shrink-0" />
              <span>{loc("Subiramo", "À revoir", "Review Again")}</span>
            </button>

            <button
              type="button"
              onClick={handleKnowIt}
              className="min-h-[48px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs"
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>{loc("Ndabizi", "Je connais", "Know It")}</span>
            </button>
          </div>

          <p className="text-center text-[11px] text-muted-foreground">
            {loc(
              "Nyereza iburyo (Ndabizi) · ibumoso (Subiramo)",
              "Glissez à droite (Je connais) · à gauche (À revoir)",
              "Swipe right (Know It) · Swipe left (Review Again)"
            )}
          </p>
        </div>
      )}
    </div>
  );
}
