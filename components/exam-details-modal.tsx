"use client";

import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Clock, CheckCircle, XCircle, Trophy, Eye, EyeOff, ChevronLeft, ChevronRight } from "lucide-react";
import type { ExamAttempt, ExamAnswer, ExamQuestion } from "@/lib/database.types";
import { SmartImage } from "@/components/smart-image";
import { useLanguage } from "@/lib/language-context";
import { getExamLanguageBadgeMeta, getExamResultLanguageName } from "@/lib/exam-settings";

interface ExamDetailsModalProps {
  attempt: ExamAttempt | null;
  open: boolean;
  onClose: () => void;
}

interface ExtendedExamAnswer extends ExamAnswer {
  question: ExamQuestion | null;
}

export function ExamDetailsModal({ attempt, open, onClose }: ExamDetailsModalProps) {
  const { t } = useLanguage();

  const [showCorrectAnswers, setShowCorrectAnswers] = useState(true);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);
  const [currentView, setCurrentView] = useState<'overview' | 'questions'>('overview');
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // Reset state when modal opens
  useEffect(() => {
    if (typeof window === "undefined") return;
    
    if (open) {
      setCurrentQuestionIndex(0);
      setCurrentView('overview');
    }
  }, [open]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  if (!attempt) return null;

  const answers = (attempt.answers || []) as ExtendedExamAnswer[];
  const langMeta = getExamLanguageBadgeMeta(attempt);
  const answeredCount = answers.filter((a) => Boolean(a?.selected_answer)).length;
  const hasNoAnswers = answeredCount === 0;
  const isCheating = attempt.submission_reason === "cheating_violation";
  const currentAnswer = answers[currentQuestionIndex];
  const currentQuestion = currentAnswer?.question;

  const nextQuestion = () => {
    if (currentQuestionIndex < answers.length - 1) {
      setCurrentQuestionIndex(currentQuestionIndex + 1);
    }
  };

  const previousQuestion = () => {
    if (currentQuestionIndex > 0) {
      setCurrentQuestionIndex(currentQuestionIndex - 1);
    }
  };

  const goToQuestion = (index: number) => {
    setCurrentQuestionIndex(index);
  };

  const goToQuestions = () => {
    setCurrentView('questions');
  };

  // Swipe gesture handlers
  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const handleTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > 50;
    const isRightSwipe = distance < -50;

    if (isLeftSwipe) {
      nextQuestion();
    }
    if (isRightSwipe) {
      previousQuestion();
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-6xl w-[95vw] sm:w-full h-[90vh] max-h-[90vh] p-0 gap-0 overflow-hidden flex flex-col">
        <DialogHeader className="px-3 py-3 sm:px-6 sm:py-4 border-b flex-shrink-0">
          <DialogTitle className="flex items-center gap-2 flex-wrap text-sm sm:text-base">
            <Trophy className="h-4 w-4 sm:h-5 sm:w-5 text-primary-readable shrink-0" />
            <span>
              {t("examDetails")} - {getExamResultLanguageName(attempt)}
            </span>
            <span
              className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold border ${
                langMeta.isExplicit && langMeta.label
                  ? "border-primary/30 bg-primary/10 text-primary"
                  : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              }`}
            >
              {langMeta.isExplicit && langMeta.label
                ? `${langMeta.code} · ${langMeta.label}`
                : "Language Unlabeled"}
            </span>
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {/* Side Navigation Icons */}
          <div className="flex items-center justify-between absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 z-10 hidden sm:block">
            {currentView === 'questions' && currentQuestionIndex > 0 && (
              <Button
                variant="outline"
                size="icon"
                onClick={previousQuestion}
                className="rounded-full bg-background shadow-lg h-8 w-8 sm:h-10 sm:w-10"
                title={t("previousQuestion")}
              >
                <ChevronLeft className="h-3 w-3 sm:h-4 sm:w-4" />
              </Button>
            )}
          </div>
          
          <div className="flex items-center justify-between absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 z-10 hidden sm:block">
            {currentView === 'overview' && !hasNoAnswers ? (
              <Button
                variant="outline"
                size="icon"
                onClick={goToQuestions}
                className="rounded-full bg-background shadow-lg h-8 w-8 sm:h-10 sm:w-10"
                title={t("viewQuestions")}
              >
                <ChevronRight className="h-3 w-3 sm:h-4 sm:w-4" />
              </Button>
            ) : currentView === 'questions' && currentQuestionIndex < answers.length - 1 ? (
              <Button
                variant="outline"
                size="icon"
                onClick={nextQuestion}
                className="rounded-full bg-background shadow-lg h-8 w-8 sm:h-10 sm:w-10"
                title={t("nextQuestion")}
              >
                <ChevronRight className="h-3 w-3 sm:h-4 sm:w-4" />
              </Button>
            ) : null}
          </div>

          {/* Content Part */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            {currentView === 'overview' || hasNoAnswers ? (
              /* Exam Overview Page */
              <div className="flex flex-col p-3 sm:p-4 md:p-6">
                <div className="flex-1">
                  <Card className="rounded-[14px] sm:rounded-[24px]">
                    <CardHeader className="p-3 sm:p-6">
                      <CardTitle className="text-base sm:text-lg">{t("examDetails.overview")}</CardTitle>
                    </CardHeader>
                    <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
                      <div className="grid grid-cols-4 gap-2 sm:gap-4 md:gap-6">
                        <div className="text-center">
                          <div className="text-lg sm:text-2xl md:text-3xl font-bold text-primary-readable leading-tight">{attempt.score_percentage}%</div>
                          <div className="text-[10px] sm:text-sm text-muted-foreground line-clamp-1">{t("score")}</div>
                        </div>
                        <div className="text-center">
                          <div className="text-lg sm:text-2xl md:text-3xl font-bold text-green-600 leading-tight">{attempt.correct_answers}</div>
                          <div className="text-[10px] sm:text-sm text-muted-foreground line-clamp-1">{t("correct")}</div>
                        </div>
                        <div className="text-center">
                          <div className="text-lg sm:text-2xl md:text-3xl font-bold text-red-600 leading-tight">{attempt.total_questions - attempt.correct_answers}</div>
                          <div className="text-[10px] sm:text-sm text-muted-foreground line-clamp-1">{t("incorrect")}</div>
                        </div>
                        <div className="text-center">
                          <div className="text-lg sm:text-2xl md:text-3xl font-bold leading-tight">{formatTime(attempt.duration_seconds)}</div>
                          <div className="text-[10px] sm:text-sm text-muted-foreground line-clamp-1">{t("duration")}</div>
                        </div>
                      </div>
                      
                      <div className="mt-3 sm:mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-[11px] sm:text-sm text-muted-foreground">
                        <span className="truncate">{t("started")}: {new Date(attempt.started_at).toLocaleString()}</span>
                        {attempt.completed_at && (
                          <span className="truncate">{t("completed")}: {new Date(attempt.completed_at).toLocaleString()}</span>
                        )}
                      </div>

                      {/* Question Summary OR 0 Answered Questions Cause Card */}
                      {hasNoAnswers ? (
                        <div className="mt-4 sm:mt-6 pt-4 sm:pt-6 border-t">
                          <div className={`rounded-xl border-2 p-4 sm:p-5 space-y-2 ${
                            isCheating
                              ? "border-orange-500/40 bg-orange-500/5"
                              : "border-amber-500/35 bg-amber-500/5"
                          }`}>
                            <h3 className={`text-sm sm:text-base font-bold ${
                              isCheating ? "text-orange-600 dark:text-orange-400" : "text-amber-600 dark:text-amber-400"
                            }`}>
                              {isCheating
                                ? (t("examSubmittedDueToCheating") || "Exam Submitted Due to Exam Violations")
                                : (t("noQuestionsAnsweredTitle") || "Incomplete Exam — 0 Questions Answered")}
                            </h3>
                            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                              {isCheating
                                ? `This exam was automatically submitted with 0 answered questions due to exam security violations${attempt.violation_summary ? ` (${attempt.violation_summary})` : ""}.`
                                : attempt.submission_reason === "page_closed"
                                ? "This exam ended with 0 answered questions because the exam page or window was closed before any answer was selected."
                                : attempt.submission_reason === "time_expired"
                                ? "This exam ended with 0 answered questions because the timer expired before any answer was selected."
                                : (t("noQuestionsAnsweredExplanation") || "No questions were answered in this exam session, so question history details were not stored.")}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-4 sm:mt-6 pt-4 sm:pt-6 border-t">
                          <h3 className="text-base sm:text-lg font-semibold mb-3 sm:mb-4 text-center">{t("questionSummary")}</h3>
                          <div className="flex flex-wrap justify-center gap-1 sm:gap-1.5 sm:gap-2">
                            {answers.map((answer, index) => (
                              <button
                                key={index}
                                onClick={() => {
                                  setCurrentQuestionIndex(index);
                                  goToQuestions();
                                }}
                                className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full text-xs sm:text-sm font-medium transition-all hover:scale-110 ${
                                  answer.is_correct 
                                    ? 'bg-green-100 text-green-700 border border-green-300 dark:bg-green-900/30 dark:text-green-300 dark:border-green-600' 
                                    : 'bg-red-100 text-red-700 border border-red-300 dark:bg-red-900/30 dark:text-red-300 dark:border-red-600'
                                }`}
                                title={`${t("examDetails.question")} ${index + 1}: ${answer.is_correct ? t("correct") : t("incorrect")}`}
                              >
                                {index + 1}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>
                
                {!hasNoAnswers && (
                  <div className="flex justify-center mt-6 pb-4">
                    <Button
                      onClick={goToQuestions}
                      className="flex items-center gap-2"
                      size="lg"
                    >
                      {t("viewQuestions")}
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              /* Questions Page */
              <div className="flex flex-col p-3 sm:p-4 md:p-6">
                {/* Toggle Correct Answers */}
                <div className="flex-shrink-0 mb-3 sm:mb-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base sm:text-lg font-semibold">{t("examDetails.questionReview")}</h3>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowCorrectAnswers(!showCorrectAnswers)}
                      className="h-7 sm:h-8 text-[11px] sm:text-xs"
                    >
                      {showCorrectAnswers ? (
                        <>
                          <EyeOff className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2" />
                          {t("examDetails.hideAnswers")}
                        </>
                      ) : (
                        <>
                          <Eye className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2" />
                          {t("examDetails.showAnswers")}
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {/* Question Progress Indicator */}
                <div className="flex-shrink-0">
                  <div className="flex flex-col items-center gap-1.5 sm:gap-2 sm:gap-3 mb-3 sm:mb-4">
                    <span className="text-[11px] sm:text-sm font-medium text-muted-foreground">
                      {t("examDetails.question")} {currentQuestionIndex + 1} {t("examDetails.of")} {answers.length}
                    </span>
                    <div className="flex flex-wrap justify-center gap-1 sm:gap-1.5 sm:gap-2 max-h-20 sm:max-h-24 sm:max-h-32 overflow-y-auto">
                      {answers.map((answer, index) => (
                        <button
                          key={index}
                          onClick={() => goToQuestion(index)}
                          className={`w-6 h-6 sm:w-7 sm:h-7 sm:w-8 sm:h-8 rounded-full text-[10px] sm:text-xs font-medium transition-all hover:scale-110 ${
                            index === currentQuestionIndex
                              ? 'bg-primary text-primary-foreground ring-2 ring-primary/50'
                              : answer.is_correct
                                ? 'bg-green-100 text-green-700 border border-green-300 dark:bg-green-900/30 dark:text-green-300 dark:border-green-600'
                                : 'bg-red-100 text-red-700 border border-red-300 dark:bg-red-900/30 dark:text-red-300 dark:border-red-600'
                          }`}
                          aria-label={`${t("examDetails.goToQuestion")} ${index + 1}`}
                        >
                          {index + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Single Question Display */}
                <div 
                  className="flex-1 min-h-0"
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                >
                  {currentAnswer && currentQuestion && (
                    <div className={`border rounded-[10px] sm:rounded-lg p-3 sm:p-6 space-y-3 sm:space-y-4 ${
                      currentAnswer.is_correct 
                        ? 'border-green-500/30 bg-green-500/5 dark:border-green-500/40 dark:bg-green-500/10' 
                        : 'border-red-500/30 bg-red-500/5 dark:border-red-500/40 dark:bg-red-500/10'
                    }`}>
                      {/* Question Header */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                          <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-sm sm:text-lg font-bold shrink-0 ${
                            currentAnswer.is_correct 
                              ? 'bg-green-500 text-white border-green-500' 
                              : 'bg-red-500 text-white border-red-500'
                          }`}>
                            {currentQuestionIndex + 1}
                          </div>
                          <div className="min-w-0">
                            <span className="font-semibold text-sm sm:text-lg">{t("examDetails.question")} {currentQuestionIndex + 1}</span>
                            <div className="text-[11px] sm:text-sm text-muted-foreground">
                              {currentAnswer.is_correct ? t("correct") : t("incorrect")}
                            </div>
                          </div>
                        </div>
                        <Badge 
                          variant={currentAnswer.is_correct ? "default" : "destructive"}
                          className="text-[10px] sm:text-sm shrink-0"
                        >
                          {currentAnswer.is_correct ? (
                            <>
                              <CheckCircle className="h-3 w-3 sm:h-4 sm:w-4 mr-1" />
                              {t("correct")}
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3 w-3 sm:h-4 sm:w-4 mr-1" />
                              {t("incorrect")}
                            </>
                          )}
                        </Badge>
                      </div>

                      {/* Question Content */}
                      <div className="space-y-3 sm:space-y-4">
                        {/* Question Text */}
                        {currentQuestion.question && (
                          <div className="text-xs sm:text-sm sm:text-base leading-relaxed font-medium">
                            {currentQuestion.question}
                          </div>
                        )}
                        
                        {/* Question Image */}
                        {currentQuestion.question_image && (
                          <div>
                            <SmartImage
                              src={currentQuestion.question_image}
                              alt={t("examDetails.questionImage")}
                              className="w-full h-44 sm:h-64 rounded-[10px] sm:rounded-lg border object-contain"
                            />
                          </div>
                        )}
                        
                        {/* Options */}
                        {(() => {
                          const opts = ['A', 'B', 'C', 'D'].map((option) => ({
                            option,
                            optionText: currentQuestion[`option_${option.toLowerCase()}` as keyof ExamQuestion] as string | undefined,
                            optionImage: currentQuestion[`option_${option.toLowerCase()}_image` as keyof ExamQuestion] as string | undefined,
                          }));
                          const hasImageOptions = opts.some((o) => o.optionImage);

                          if (hasImageOptions) {
                            return (
                              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3">
                                {opts.map(({ option, optionText, optionImage }) => {
                                  const isSelected = currentAnswer.selected_answer === option;
                                  const isCorrect = currentQuestion.correct_answer === option;
                                  if (!optionText && !optionImage) return null;

                                  return (
                                    <div
                                      key={option}
                                      className={`relative rounded-[10px] sm:rounded-lg border p-2 flex flex-col ${
                                        isSelected
                                          ? isCorrect
                                            ? 'bg-green-500/10 border-green-500/30 dark:bg-green-500/20 dark:border-green-500/40'
                                            : 'bg-red-500/10 border-red-500/30 dark:bg-red-500/20 dark:border-red-500/40'
                                          : isCorrect && showCorrectAnswers
                                            ? 'bg-green-500/5 border-green-500/20 dark:bg-green-500/10 dark:border-green-500/30'
                                            : 'bg-muted/50 border-border'
                                      }`}
                                    >
                                      <div className={`absolute top-1.5 left-1.5 z-10 w-5 h-5 sm:w-6 sm:h-6 rounded-full border flex items-center justify-center text-[10px] sm:text-sm font-bold flex-shrink-0 ${
                                        isSelected
                                          ? isCorrect
                                            ? 'bg-green-600 text-white border-green-600'
                                            : 'bg-red-600 text-white border-red-600'
                                          : isCorrect && showCorrectAnswers
                                            ? 'bg-green-600 text-white border-green-600'
                                            : 'bg-muted-foreground/20 text-muted-foreground border-muted-foreground/30'
                                      }`}>
                                        {option}
                                      </div>
                                      {optionImage && (
                                        <SmartImage
                                          src={optionImage}
                                          alt={`${t("examDetails.option")} ${option}`}
                                          width={640}
                                          className="w-full h-24 sm:h-32 object-contain rounded-md border mb-2 cursor-zoom-in"
                                          onClick={() => setPreviewImage(optionImage)}
                                        />
                                      )}
                                      {optionText && (
                                        <div className="text-xs sm:text-sm text-center break-words">{optionText}</div>
                                      )}
                                      {isSelected && (
                                        <Badge variant="outline" className="text-[10px] sm:text-sm mt-1.5 self-center flex-shrink-0">
                                          {t("yourAnswer")}
                                        </Badge>
                                      )}
                                      {isCorrect && showCorrectAnswers && !isSelected && (
                                        <Badge variant="default" className="text-[10px] sm:text-sm bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300 dark:border-green-600 mt-1.5 self-center flex-shrink-0">
                                          {t("correct")}
                                        </Badge>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          }

                          return (
                            <div className="space-y-2 sm:space-y-3">
                              {opts.map(({ option, optionText, optionImage }) => {
                                const isSelected = currentAnswer.selected_answer === option;
                                const isCorrect = currentQuestion.correct_answer === option;
                                if (!optionText && !optionImage) return null;

                                return (
                                  <div
                                    key={option}
                                    className={`flex items-start gap-2 sm:gap-3 p-2 sm:p-3 rounded-[10px] sm:rounded-lg border ${
                                      isSelected
                                        ? isCorrect
                                          ? 'bg-green-500/10 border-green-500/30 dark:bg-green-500/20 dark:border-green-500/40'
                                          : 'bg-red-500/10 border-red-500/30 dark:bg-red-500/20 dark:border-red-500/40'
                                        : isCorrect && showCorrectAnswers
                                          ? 'bg-green-500/5 border-green-500/20 dark:bg-green-500/10 dark:border-green-500/30'
                                          : 'bg-muted/50 border-border'
                                    }`}
                                  >
                                    <div className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full border flex items-center justify-center text-[10px] sm:text-sm font-bold flex-shrink-0 mt-0.5 ${
                                      isSelected
                                        ? isCorrect
                                          ? 'bg-green-600 text-white border-green-600'
                                          : 'bg-red-600 text-white border-red-600'
                                        : isCorrect && showCorrectAnswers
                                          ? 'bg-green-600 text-white border-green-600'
                                        : 'bg-muted-foreground/20 text-muted-foreground border-muted-foreground/30'
                                    }`}>
                                      {option}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      {optionText && (
                                        <div className="text-xs sm:text-base break-words">{optionText}</div>
                                      )}
                                      {optionImage && (
                                        <SmartImage
                                          src={optionImage}
                                          alt={`${t("examDetails.option")} ${option}`}
                                          width={640}
                                          className="mt-1.5 sm:mt-2 w-full max-w-sm h-32 sm:h-40 rounded border object-contain border-border cursor-zoom-in"
                                          onClick={() => setPreviewImage(optionImage)}
                                        />
                                      )}
                                    </div>
                                    {isSelected && (
                                      <Badge variant="outline" className="text-[10px] sm:text-sm ml-1.5 sm:ml-2 flex-shrink-0">
                                        {t("yourAnswer")}
                                      </Badge>
                                    )}
                                    {isCorrect && showCorrectAnswers && !isSelected && (
                                      <Badge variant="default" className="text-[10px] sm:text-sm bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300 dark:border-green-600 ml-1.5 sm:ml-2 flex-shrink-0">
                                        {t("correct")}
                                      </Badge>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })()}
                        
                        {/* Explanation */}
                        {showCorrectAnswers && currentQuestion.explanation && (
                          <div className="bg-blue-500/10 border border-blue-500/30 dark:bg-blue-500/20 dark:border-blue-500/40 rounded-[10px] sm:rounded-lg p-3 sm:p-4">
                            <div className="text-xs sm:text-sm font-medium text-blue-700 dark:text-blue-300 mb-1.5 sm:mb-2">{t("examDetails.explanation")}:</div>
                            <div className="text-xs sm:text-base text-blue-800 dark:text-blue-200">{currentQuestion.explanation}</div>
                          </div>
                        )}
                        
                        {/* Time spent */}
                        {currentAnswer.time_spent_seconds && (
                          <div className="text-[11px] sm:text-sm text-muted-foreground flex items-center gap-1.5 sm:gap-2">
                            <Clock className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                            {t("examDetails.timeSpent")}: {formatTime(currentAnswer.time_spent_seconds)}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Navigation Buttons */}
                <div className="flex-shrink-0 pt-3 sm:pt-4 border-t">
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      variant="outline"
                      onClick={previousQuestion}
                      disabled={currentQuestionIndex === 0}
                      className="flex items-center gap-1 sm:gap-2 text-xs sm:text-sm px-2 sm:px-4"
                    >
                      <ChevronLeft className="h-3 w-3 sm:h-4 sm:w-4" />
                      <span className="hidden sm:inline">{t("previous")}</span>
                    </Button>
                    
                    <div className="text-xs sm:text-sm text-muted-foreground font-medium">
                      {currentQuestionIndex + 1} / {answers.length}
                    </div>
                    
                    <Button
                      variant="outline"
                      onClick={nextQuestion}
                      disabled={currentQuestionIndex === answers.length - 1}
                      className="flex items-center gap-1 sm:gap-2 text-xs sm:text-sm px-2 sm:px-4"
                    >
                      <span className="hidden sm:inline">{t("next")}</span>
                      <ChevronRight className="h-3 w-3 sm:h-4 sm:w-4" />
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>

    {/* Image preview lightbox */}
    <Dialog open={!!previewImage} onOpenChange={(open) => { if (!open) setPreviewImage(null); }}>
      <DialogContent className="max-w-3xl p-2 sm:p-4">
        <DialogHeader>
          <DialogTitle className="sr-only">{t("preview") || "Preview"}</DialogTitle>
        </DialogHeader>
        {previewImage && (
          <SmartImage
            src={previewImage}
            alt={t("preview") || "Preview"}
            priority
            className="w-full h-[60vh] max-h-[640px] object-contain rounded-lg"
          />
        )}
      </DialogContent>
    </Dialog>
    </>
  );
}
