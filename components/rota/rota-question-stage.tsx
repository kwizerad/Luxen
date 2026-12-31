"use client";

import React, { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import confetti from "canvas-confetti";
import { rotaAudio } from "@/lib/rota/audio";
import {
  getRotaCategoryLabel,
  getRotaDifficultyLabel,
  type RotaStrings,
} from "@/lib/rota/i18n";
import type {
  RotaCategoryRecord,
  RotaLanguage,
  RotaOptionLetter,
  RotaPendingReply,
  RotaPhase,
  RotaPublicQuestion,
  RotaRevealState,
} from "@/lib/rota/types";
import { RoadSignSvg, SpeedLimitTimerSign } from "./road-sign-svg";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  CheckCircle2,
  XCircle,
  Clock,
  ArrowRight,
  Send,
  Loader2,
  SkipForward,
  Flame,
  Flag,
  Sparkles,
  RotateCw,
  AlertTriangle,
} from "lucide-react";

interface RotaQuestionStageProps {
  phase: RotaPhase;
  language: RotaLanguage;
  strings: RotaStrings;
  categories?: RotaCategoryRecord[];
  useDifficulty?: boolean;
  unlimitedRounds?: boolean;
  question: RotaPublicQuestion | null;
  pendingReply: RotaPendingReply | null;
  referenceForJudge: { referenceAnswer: string | null; explanation: string | null } | null;
  reveal: RotaRevealState | null;
  activePlayerName: string;
  isMyTurnToAnswer: boolean;
  canJudge: boolean;
  isHost: boolean;
  isLastRound: boolean;
  submitting: boolean;
  botStepLoading?: boolean;
  botStepError?: string | null;
  onRetryBotStep?: () => void;
  onAnswerMcq: (letter: RotaOptionLetter) => Promise<void>;
  onAnswerText: (text: string) => Promise<void>;
  onSkip: () => Promise<void>;
  onJudge: (isCorrect: boolean, note?: string) => Promise<void>;
  onAiJudge?: () => Promise<void>;
  onTimeout: () => void;
  onNext: () => Promise<void>;
  onFinishGame?: () => Promise<void>;
}

export function RotaQuestionStage({
  phase,
  language,
  strings,
  categories,
  useDifficulty = true,
  unlimitedRounds = false,
  question,
  pendingReply,
  referenceForJudge,
  reveal,
  activePlayerName,
  isMyTurnToAnswer,
  canJudge,
  isHost,
  isLastRound,
  submitting,
  botStepLoading = false,
  botStepError = null,
  onRetryBotStep,
  onAnswerMcq,
  onAnswerText,
  onSkip,
  onJudge,
  onAiJudge,
  onTimeout,
  onNext,
  onFinishGame,
}: RotaQuestionStageProps) {
  const prefersReduced = useReducedMotion();
  const [replyText, setReplyText] = useState("");
  const [judgeNote, setJudgeNote] = useState("");
  const [lockedOption, setLockedOption] = useState<RotaOptionLetter | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(30);
  const [timerPct, setTimerPct] = useState<number>(100);
  const [timeoutSentFor, setTimeoutSentFor] = useState<string>("");
  const celebratedRevealRef = React.useRef<number>(0);

  useEffect(() => {
    setReplyText("");
    setJudgeNote("");
    setLockedOption(null);
  }, [question?.id]);

  // Keyboard shortcuts (1–4 or A–D) when answering an MCQ
  useEffect(() => {
    if (
      phase !== "question" ||
      !isMyTurnToAnswer ||
      submitting ||
      lockedOption ||
      !question ||
      question.responseType !== "mcq" ||
      !question.options?.length
    ) {
      return;
    }
    const mapKey = (key: string): RotaOptionLetter | null => {
      const k = key.toUpperCase();
      if (k === "1" || k === "A") return "A";
      if (k === "2" || k === "B") return "B";
      if (k === "3" || k === "C") return "C";
      if (k === "4" || k === "D") return "D";
      return null;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const letter = mapKey(e.key);
      if (!letter) return;
      if (!question.options.some((o) => o.letter === letter)) return;
      e.preventDefault();
      setLockedOption(letter);
      rotaAudio.playTick();
      void onAnswerMcq(letter);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, isMyTurnToAnswer, submitting, lockedOption, question, onAnswerMcq]);

  useEffect(() => {
    if (
      phase === "reveal" &&
      reveal?.isCorrect &&
      !prefersReduced &&
      reveal.revealedAt !== celebratedRevealRef.current
    ) {
      celebratedRevealRef.current = reveal.revealedAt;
      try {
        void confetti({
          particleCount: 44,
          spread: 62,
          origin: { y: 0.65 },
          colors: ["#22C55E", "#3B6E8C", "#F59E0B", "#E4E4E7"],
          disableForReducedMotion: true,
        });
      } catch {
        // Non-fatal
      }
    }
  }, [phase, reveal, prefersReduced]);

  useEffect(() => {
    if (phase !== "question" || !question) return;
    const totalMs = Math.max(1000, question.deadlineAt - question.startedAt);
    const update = () => {
      const remainMs = Math.max(0, question.deadlineAt - Date.now());
      setSecondsLeft(Math.ceil(remainMs / 1000));
      setTimerPct(Math.max(0, Math.min(100, (remainMs / totalMs) * 100)));
      if (remainMs <= 0 && timeoutSentFor !== question.id) {
        setTimeoutSentFor(question.id);
        onTimeout();
        // Allow retry if server did not advance phase after 4s
        window.setTimeout(() => {
          setTimeoutSentFor((curr) => (curr === question.id ? "" : curr));
        }, 4000);
      }
    };
    update();
    const id = window.setInterval(update, 200);
    return () => window.clearInterval(id);
  }, [phase, question, timeoutSentFor, onTimeout]);

  // JUDGING Phase (Open-ended replies awaiting review)
  if (phase === "judging" && question && pendingReply) {
    return (
      <div className="space-y-4 w-full">
        <div className="pb-3 border-b border-border">
          <h3 className="text-base font-semibold text-foreground">{strings.judgeTitle}</h3>
          <p className="text-xs text-muted-foreground">{strings.judgeSubtitle}</p>
        </div>

        <div className="space-y-2">
          {question.term && (
            <p className="text-xs font-semibold text-amber-500">{question.term}</p>
          )}
          <p className="text-sm font-semibold text-foreground">{question.prompt}</p>
        </div>

        <div
          className={`rounded-xl px-4 py-3.5 space-y-1.5 border ${
            /\(Bot\)$/i.test(pendingReply.playerName)
              ? "border-primary/35 bg-primary/5"
              : "border-border bg-muted/60"
          }`}
        >
          <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
            {/\(Bot\)$/i.test(pendingReply.playerName) && (
              <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
            )}
            <span>
              {/\(Bot\)$/i.test(pendingReply.playerName)
                ? `${strings.sofiaAnswerTitle} · ${pendingReply.playerName}`
                : `${strings.playerReply} · ${pendingReply.playerName}`}
            </span>
          </p>
          <p className="text-sm font-medium text-foreground leading-relaxed whitespace-pre-wrap">
            {pendingReply.text}
          </p>
        </div>

        {canJudge ? (
          <div className="space-y-3 pt-1">
            {referenceForJudge?.referenceAnswer && (
              <div className="rounded-lg border border-border bg-background px-3.5 py-2.5 space-y-1">
                <p className="text-xs font-semibold text-muted-foreground">
                  {strings.referenceDefinition}
                </p>
                <p className="text-xs text-foreground leading-relaxed">
                  {referenceForJudge.referenceAnswer}
                </p>
              </div>
            )}

            <Input
              value={judgeNote}
              onChange={(e) => setJudgeNote(e.target.value)}
              placeholder={strings.judgeNotePlaceholder}
              maxLength={180}
              className="h-10 text-xs bg-background"
            />

            <div className="flex flex-wrap gap-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => void onJudge(false, judgeNote)}
                className="flex-1 min-w-[120px] min-h-[46px] border-rose-500/40 text-rose-500 hover:bg-rose-500/10 hover:text-rose-500 font-semibold"
              >
                <XCircle className="w-4 h-4 mr-2" />
                {strings.markWrong}
              </Button>
              {onAiJudge && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => void onAiJudge()}
                  className="flex-1 min-w-[150px] min-h-[46px] border-primary/40 text-primary hover:bg-primary/10 font-semibold"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4 mr-2" />
                  )}
                  {strings.aiVerifyAnswer}
                </Button>
              )}
              <Button
                type="button"
                disabled={submitting}
                onClick={() => void onJudge(true, judgeNote)}
                className="flex-1 min-w-[120px] min-h-[46px] font-semibold"
              >
                <CheckCircle2 className="w-4 h-4 mr-2" />
                {strings.markCorrect}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
            <span>
              {question.askedByName} {strings.waitingForJudge}
            </span>
          </div>
        )}
      </div>
    );
  }

  const isRevealed = phase === "reveal" && Boolean(reveal);

  // Fallback if somehow in reveal without currentQuestion
  if (!question && !isRevealed) return null;

  const urgent = secondsLeft <= 5;
  const maxTimerSeconds = question
    ? Math.max(1, Math.round((question.deadlineAt - question.startedAt) / 1000))
    : 30;
  const displayPrompt = question?.prompt || reveal?.questionPrompt || "";
  const displayCategory = question?.category || "all";
  const displayDifficulty = question?.difficulty || "medium";
  const displayResponseType = question?.responseType || reveal?.responseType || "mcq";
  const displayOptions = question?.options || [];

  const statusLabel = reveal
    ? reveal.timedOut
      ? strings.timeoutLabel
      : reveal.skipped
      ? strings.skippedLabel
      : reveal.isCorrect
      ? strings.correctLabel
      : strings.wrongLabel
    : "";

  return (
    <div className="space-y-4 w-full">
      {/* Turn & timer bar (or inline outcome banner after choosing) */}
      {isRevealed && reveal ? (
        <motion.div
          key={`inline-status-${reveal.revealedAt}`}
          initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-4 py-2.5 ${
            reveal.isCorrect
              ? "border-emerald-500/50 bg-emerald-600/15"
              : "border-rose-500/50 bg-rose-600/15"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {reveal.isCorrect ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
            ) : reveal.timedOut ? (
              <Clock className="w-5 h-5 text-rose-500 shrink-0" />
            ) : (
              <XCircle className="w-5 h-5 text-rose-500 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">
                {statusLabel} · {reveal.playerName}
              </p>
              <p className="text-xs tabular-nums text-muted-foreground">
                {reveal.delta > 0 ? (
                  <span className="text-emerald-500 font-semibold">+{reveal.delta} pts</span>
                ) : (
                  <span className="text-rose-500 font-semibold">
                    {reveal.delta} pts
                    {reveal.wasFloored ? ` · ${strings.flooredLabel}` : ""}
                  </span>
                )}
                {reveal.newStreak >= 2 && (
                  <>
                    {" · "}
                    <span className="inline-flex items-center gap-0.5 text-amber-500 font-semibold">
                      <Flame className="w-3 h-3" />
                      {reveal.newStreak} {strings.streakLabel}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <span className="text-base font-bold font-mono tabular-nums text-foreground shrink-0">
            {reveal.newScore} pts
          </span>
        </motion.div>
      ) : (
        <div className="flex flex-col items-center gap-3">
          {/* Dead-center Speed Limit Countdown Sign focal point */}
          <div className="relative flex flex-col items-center gap-1.5">
            <SpeedLimitTimerSign
              seconds={secondsLeft}
              maxSeconds={maxTimerSeconds}
              size="lg"
              className="w-16 h-16 sm:w-[76px] sm:h-[76px]"
            />
            <div className="text-xs sm:text-sm text-muted-foreground text-center">
              <span className="font-extrabold text-foreground">
                {isMyTurnToAnswer ? strings.yourTurn : activePlayerName}
              </span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{getRotaCategoryLabel(displayCategory, language, categories)}</span>
              {useDifficulty && (
                <>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span>{getRotaDifficultyLabel(displayDifficulty, language)}</span>
                </>
              )}
            </div>
          </div>

          <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                urgent ? "bg-rose-500" : "bg-amber-500"
              }`}
              style={{ width: `${timerPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Sign / Visual + Prompt (stays in place before and after choosing) */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4 py-1">
        {question?.svgSignId ? (
          <div className="shrink-0 flex items-center justify-center rounded-2xl border border-border bg-white/95 p-3 w-28 h-28 sm:w-32 sm:h-32 mx-auto sm:mx-0 shadow-sm">
            <RoadSignSvg signId={question.svgSignId} className="w-20 h-20 sm:w-24 sm:h-24" />
          </div>
        ) : question?.imageUrl ? (
          <div className="shrink-0 flex items-center justify-center rounded-2xl border border-border bg-white p-2 w-40 h-32 sm:w-48 sm:h-36 mx-auto sm:mx-0 overflow-hidden shadow-sm">
            <img
              src={question.imageUrl}
              alt={displayPrompt}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain rounded"
            />
          </div>
        ) : null}

        <div className="space-y-1.5 min-w-0 flex-1">
          {(question?.term || reveal?.term) && (
            <p className="text-xs font-semibold text-amber-500">
              {strings.glossaryTitle} · {question?.term || reveal?.term}
            </p>
          )}
          <h3 className="text-lg font-semibold text-foreground leading-snug text-balance">
            {displayPrompt}
          </h3>
          {question && (
            <p className="text-xs text-muted-foreground">
              {question.askedByName} ·{" "}
              {displayResponseType === "mcq" ? strings.multipleChoice : strings.openEnded}
            </p>
          )}
        </div>
      </div>

      {/* Response options (stay visible in place; cover correct in green & chosen wrong in red) */}
      {displayResponseType === "mcq" && displayOptions.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {displayOptions.map((opt, idx) => {
            const isLocked = lockedOption === opt.letter;
            const isCorrectOption =
              isRevealed && Boolean(reveal?.correctAnswer) && opt.letter === reveal?.correctAnswer;
            const isChosenWrongOption =
              isRevealed &&
              Boolean(reveal?.selectedOption) &&
              opt.letter === reveal?.selectedOption &&
              !reveal?.isCorrect;

            let cardStyle =
              "border-2 border-b-[4px] border-border/70 bg-background/60 opacity-80 cursor-default";
            let badgeStyle = "bg-muted text-foreground";
            let textStyle = "text-foreground";

            if (isRevealed) {
              if (isCorrectOption) {
                cardStyle =
                  "border-2 border-b-[4px] border-emerald-400 border-b-emerald-800 bg-emerald-600 text-white shadow-md cursor-default";
                badgeStyle = "bg-emerald-800/80 text-white";
                textStyle = "text-white";
              } else if (isChosenWrongOption) {
                cardStyle =
                  "border-2 border-b-[4px] border-rose-400 border-b-rose-900 bg-rose-600 text-white shadow-md cursor-default";
                badgeStyle = "bg-rose-900/80 text-white";
                textStyle = "text-white";
              } else {
                cardStyle =
                  "border-2 border-b-[4px] border-border/50 bg-background/40 opacity-45 cursor-default";
                badgeStyle = "bg-muted text-muted-foreground";
                textStyle = "text-muted-foreground";
              }
            } else if (isLocked) {
              cardStyle = "border-2 border-b-[4px] border-primary bg-primary/15 cursor-default";
              badgeStyle = "bg-primary text-primary-foreground";
            } else if (isMyTurnToAnswer && !submitting) {
              cardStyle =
                "border-2 border-b-[4px] border-border bg-background hover:bg-muted/70 hover:border-primary/70 active:translate-y-0.5 active:border-b-[2px] cursor-pointer";
            }

            return (
              <motion.button
                key={`${question?.id || "q"}-${opt.letter}`}
                type="button"
                disabled={isRevealed || !isMyTurnToAnswer || submitting || Boolean(lockedOption)}
                initial={
                  prefersReduced || isRevealed
                    ? false
                    : { opacity: 0, rotateX: -28, y: 14, scale: 0.95 }
                }
                animate={
                  isRevealed
                    ? {
                        opacity: isCorrectOption || isChosenWrongOption ? 1 : 0.48,
                        rotateX: 0,
                        y: 0,
                        scale: isCorrectOption ? 1.02 : 1,
                      }
                    : {
                        opacity: lockedOption && !isLocked ? 0.55 : 1,
                        rotateX: 0,
                        y: 0,
                        scale: isLocked ? 1.02 : 1,
                      }
                }
                transition={{
                  type: "spring",
                  stiffness: 380,
                  damping: 22,
                  delay: isRevealed ? 0 : idx * 0.06,
                }}
                whileHover={
                  !isRevealed && isMyTurnToAnswer && !submitting && !lockedOption && !prefersReduced
                    ? { scale: 1.02, y: -2 }
                    : undefined
                }
                whileTap={
                  !isRevealed && isMyTurnToAnswer && !submitting && !lockedOption && !prefersReduced
                    ? { scale: 0.97, y: 2 }
                    : undefined
                }
                onClick={() => {
                  if (isRevealed || !isMyTurnToAnswer || submitting || lockedOption) return;
                  setLockedOption(opt.letter);
                  rotaAudio.playTick();
                  void onAnswerMcq(opt.letter);
                }}
                className={`min-h-[60px] text-left rounded-2xl px-4 py-3.5 flex items-start gap-3 transition-[background-color,border-color,box-shadow,transform] ${cardStyle}`}
              >
                <span
                  className={`w-8 h-8 rounded-xl text-sm font-black flex items-center justify-center shrink-0 mt-0.5 tabular-nums shadow-sm transition-colors ${badgeStyle}`}
                >
                  {opt.letter}
                </span>
                <div className="min-w-0 flex-1 space-y-1.5">
                  {opt.imageUrl && (
                    <div className="w-24 h-16 rounded-lg bg-white border border-border/70 p-1 overflow-hidden">
                      <img
                        src={opt.imageUrl}
                        alt={opt.text || opt.letter}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  )}
                  {opt.text && (
                    <span className={`text-sm sm:text-[15px] leading-snug font-semibold block ${textStyle}`}>
                      {opt.text}
                    </span>
                  )}
                </div>
                {isCorrectOption && (
                  <CheckCircle2 className="w-5 h-5 text-white shrink-0 mt-0.5" />
                )}
                {isChosenWrongOption && (
                  <XCircle className="w-5 h-5 text-white shrink-0 mt-0.5" />
                )}
              </motion.button>
            );
          })}
        </div>
      ) : isRevealed && reveal ? (
        <div className="space-y-2.5">
          {(reveal.submittedText || reveal.selectedOption) && (
            <div
              className={`rounded-xl border px-4 py-3 text-sm font-medium ${
                reveal.isCorrect
                  ? "border-emerald-400 bg-emerald-600 text-white"
                  : "border-rose-400 bg-rose-600 text-white"
              }`}
            >
              <span className="opacity-85 mr-1.5">{strings.playerReply}:</span>
              <span>{reveal.submittedText || reveal.selectedOption}</span>
            </div>
          )}
          {reveal.correctAnswerText && (
            <div className="rounded-xl border border-emerald-400 bg-emerald-600 text-white px-4 py-3 text-sm font-medium">
              <span className="font-bold mr-1.5">{strings.correctLabel}:</span>
              <span>
                {reveal.correctAnswer ? `${reveal.correctAnswer}. ` : ""}
                {reveal.correctAnswerText}
              </span>
            </div>
          )}
        </div>
      ) : isMyTurnToAnswer ? (
        <div className="space-y-2.5">
          <Textarea
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder={strings.typeReplyPlaceholder}
            rows={3}
            maxLength={400}
            className="bg-background text-sm"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => void onSkip()}
              className="min-h-[44px] whitespace-nowrap"
            >
              <SkipForward className="w-4 h-4 mr-1.5" />
              {strings.passQuestion}
            </Button>
            <Button
              type="button"
              disabled={submitting || replyText.trim().length < 2}
              onClick={() => void onAnswerText(replyText)}
              className="min-h-[44px] px-6 font-semibold whitespace-nowrap"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
              ) : (
                <Send className="w-4 h-4 mr-1.5" />
              )}
              {strings.sendAnswer}
            </Button>
          </div>
        </div>
      ) : botStepError ? (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-foreground">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="font-medium">{botStepError}</span>
          </div>
          {onRetryBotStep && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRetryBotStep}
              className="h-8 text-xs font-semibold border-amber-500/50 hover:bg-amber-500/15"
            >
              <RotateCw className="w-3.5 h-3.5 mr-1.5" />
              {strings.retrySofia}
            </Button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg bg-muted/50 px-4 py-3 text-xs text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin text-primary shrink-0" />
          <span>
            {botStepLoading
              ? strings.sofiaThinking
              : `${activePlayerName} ${strings.waitingForAnswer}`}
          </span>
        </div>
      )}

      {/* Pass button + keyboard hint while answering MCQ */}
      {!isRevealed && isMyTurnToAnswer && displayResponseType === "mcq" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-muted-foreground">
            {strings.keyboardHint}
          </span>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void onSkip()}
            className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 cursor-pointer py-1"
          >
            <SkipForward className="w-3.5 h-3.5" />
            <span>{strings.passQuestion}</span>
          </button>
        </div>
      )}

      {/* Explanation & Next/Finish controls shown right below after choosing */}
      {isRevealed && reveal && (
        <motion.div
          initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-3 pt-2 border-t border-border"
        >
          {(reveal.explanation || reveal.judgeNote) && (
            <div className="rounded-xl border border-border bg-muted/50 px-4 py-3 space-y-1">
              {reveal.explanation && (
                <>
                  <p className="text-xs font-semibold text-muted-foreground">
                    {strings.explanation}
                  </p>
                  <p className="text-sm text-foreground leading-relaxed">
                    {reveal.explanation}
                  </p>
                </>
              )}
              {reveal.judgeNote && (
                <p className="text-xs text-muted-foreground pt-1">
                  {reveal.judgedByName}: {reveal.judgeNote}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            {isHost ? (
              <>
                {onFinishGame && (unlimitedRounds || !isLastRound) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={submitting}
                    onClick={() => void onFinishGame()}
                    className="min-h-[44px] whitespace-nowrap"
                  >
                    <Flag className="w-4 h-4 mr-2" />
                    {strings.finishViewScores}
                  </Button>
                )}
                <Button
                  type="button"
                  size="lg"
                  disabled={submitting}
                  onClick={() => void onNext()}
                  className="min-h-[44px] whitespace-nowrap"
                >
                  {isLastRound && !unlimitedRounds ? strings.viewPodium : strings.nextRound}
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">{strings.waitingNextRound}</p>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
}
