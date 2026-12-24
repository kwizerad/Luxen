"use client";

import { useState } from "react";
import {
  ArrowRight,
  ArrowLeft,
  Users,
  History,
  Lock,
  BookOpen,
  Home,
  UserCheck,
  Trophy,
  Clock,
  HelpCircle,
  RotateCcw,
  WifiOff,
  Play,
  Route,
  Scale,
} from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useLanguage } from "@/lib/language-context";
import type { ExamCategory } from "@/lib/database.types";
import { EXTERNAL_EXAM_CATEGORY_ID } from "@/lib/supabase/external";
import { pickDefaultExamCategory } from "@/lib/exam-settings";
import { RnpReadinessCard } from "@/components/exam/rnp-readiness-card";
import type { RnpReadinessReport } from "@/lib/rnp-readiness";
import { isUUID, cn } from "@/lib/utils";

interface OSExamLauncherProps {
  standaloneEnabled: boolean;
  groupExamEnabled: boolean;
  hasExamHistory: boolean;
  categories: ExamCategory[];
  selectedCategoryId: string;
  onSelectCategory: (id: string) => void;
  loadingCategories: boolean;
  loadingExam: boolean;
  selectedExamLanguage: string;
  onStartExam: (categoryId: string, examLanguage: string) => void;
  onOpenGroupChallenge: (categoryId?: string, examLanguage?: string) => void;
  navigate: (view: string, params?: Record<string, string>) => void;
  footerNote?: string;
  missedQuestionsCount?: number;
  onStartMissedPractice?: () => void;
  onOpenMistakeBank?: () => void;
  readinessReport?: RnpReadinessReport | null;
  isOffline?: boolean;
  viewedQuestionsCount?: number;
  offlineMinQuestions?: number;
  gradableOfflineCount?: number;
  onStartOfflineRepeatExam?: (maxQuestions?: number) => void;
  scenarioPuzzlesEnabled?: boolean;
  scenarioPublishedCount?: number;
  onOpenScenarioPractice?: (examLanguage: string) => void;
}

const FLAG_TRACKS = [
  {
    key: "Kinyarwanda",
    label: "Kinyarwanda",
    actionText: "Hitamo",
    flagSrc: "/assets/aistudio/Flag_of_Rwanda_4b2b50d1.svg",
    fallbackBg: "from-sky-500 via-amber-400 to-emerald-600",
  },
  {
    key: "English",
    label: "English",
    actionText: "Select",
    flagSrc: "/assets/aistudio/Flag_of_the_United_Kingdom__3-5_.svg_d8e9d47e.webp",
    fallbackBg: "from-blue-800 via-red-600 to-blue-900",
  },
  {
    key: "French",
    label: "Français",
    actionText: "Choisir",
    flagSrc: "/assets/aistudio/Flag_of_France__1974_2020__241dac7d.svg",
    fallbackBg: "from-blue-700 via-slate-100 to-red-600",
  },
] as const;

export function OSExamLauncher({
  standaloneEnabled,
  groupExamEnabled,
  hasExamHistory,
  categories,
  selectedCategoryId,
  onSelectCategory,
  loadingCategories,
  loadingExam,
  selectedExamLanguage: _selectedExamLanguage,
  onStartExam,
  onOpenGroupChallenge,
  navigate,
  footerNote,
  missedQuestionsCount = 0,
  onStartMissedPractice,
  onOpenMistakeBank,
  readinessReport,
  isOffline = false,
  viewedQuestionsCount = 0,
  offlineMinQuestions = 50,
  gradableOfflineCount = 0,
  onStartOfflineRepeatExam,
  scenarioPuzzlesEnabled = false,
  scenarioPublishedCount = 0,
  onOpenScenarioPractice,
}: OSExamLauncherProps) {
  const { t, language } = useLanguage();
  const [failedFlags, setFailedFlags] = useState<Record<string, boolean>>({});
  const [selectedLanguageForMode, setSelectedLanguageForMode] = useState<string | null>(null);

  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";

  if (!standaloneEnabled) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center">
        <div className="max-w-md w-full rounded-2xl border border-border/60 bg-background/70 dark:bg-zinc-900/60 backdrop-blur-xl p-8 space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-foreground">
              {t("examsPausedByAdmin") || "Exams Temporarily Unavailable"}
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {t("examsPausedDesc") ||
                "Practice exams are currently turned off by the administrator. You can continue studying courses or review past results."}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("course")}
              className="rounded-xl whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4 mr-2" />
              {t("courses") || "Courses"}
            </Button>
            <Button
              size="sm"
              onClick={() => navigate("home")}
              className="rounded-xl whitespace-nowrap"
            >
              <Home className="w-4 h-4 mr-2" />
              <span className="sm:hidden">nPhone</span>
              <span className="hidden sm:inline">{t("backToHome") || "Desktop"}</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const activeCategory =
    categories.find((c) => c.id === selectedCategoryId) ||
    pickDefaultExamCategory(categories) ||
    categories[0];

  const targetCategoryId =
    (activeCategory && isUUID(activeCategory.id) ? activeCategory.id : null) ||
    (isUUID(selectedCategoryId) ? selectedCategoryId : null) ||
    EXTERNAL_EXAM_CATEGORY_ID;

  const chosenTrack = FLAG_TRACKS.find((f) => f.key === selectedLanguageForMode);
  const categoryQuestionsCount = activeCategory?.question_count ?? 20;
  const categoryDurationMinutes = activeCategory?.duration_minutes ?? 20;

  return (
    <div className="flex-1 flex flex-col justify-between p-3.5 sm:p-8 max-w-4xl mx-auto w-full min-h-0">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-border/40">
        <div className="flex items-center gap-2">
          {selectedLanguageForMode && (
            <button
              type="button"
              onClick={() => setSelectedLanguageForMode(null)}
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors mr-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {isRw ? "Guhindura ururimi" : isFr ? "Changer de langue" : "Languages"}
              </span>
            </button>
          )}
          <h1 className="text-base sm:text-xl font-semibold tracking-tight text-foreground">
            {t("exams") || "Exam Center"}
          </h1>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {(onOpenMistakeBank || (missedQuestionsCount > 0 && onStartMissedPractice)) && (
            <button
              type="button"
              disabled={loadingExam}
              onClick={() => {
                if (onOpenMistakeBank) {
                  onOpenMistakeBank();
                } else if (onStartMissedPractice) {
                  onStartMissedPractice();
                }
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/15 text-xs font-medium text-amber-700 dark:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 tabular-nums"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>
                {isRw
                  ? `Ibyakugoye (${missedQuestionsCount})`
                  : isFr
                  ? `Banque d'erreurs (${missedQuestionsCount})`
                  : `Mistake Bank (${missedQuestionsCount})`}
              </span>
            </button>
          )}
          {hasExamHistory && (
            <button
              type="button"
              onClick={() => navigate("results")}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-border/70 bg-background/80 hover:bg-muted/70 text-xs font-medium text-foreground transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-muted-foreground" />
              <span>{t("examHistory") || "History"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Category Switcher (shown only when Admin publishes multiple categories) */}
      {!loadingCategories && categories.length > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 pt-4">
          {categories.map((cat) => {
            const isSelected = cat.id === targetCategoryId;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat.id)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border cursor-pointer",
                  isSelected
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-transparent text-muted-foreground border-border/60 hover:text-foreground hover:bg-muted/50"
                )}
              >
                {cat.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content Area: Stage 1 (Select Language) vs Stage 2 (Exam Mode Cards) */}
      <div className="flex-1 flex flex-col items-center justify-center py-6 sm:py-8">
        {loadingCategories ? (
          <div className="w-full max-w-2xl space-y-6">
            <div className="flex flex-col items-center gap-2">
              <Skeleton className="h-4 w-44" rounded="md" />
              <Skeleton className="h-3.5 w-72 max-w-full" rounded="md" />
            </div>
            <div className="grid grid-cols-1 min-[440px]:grid-cols-3 gap-3.5 sm:gap-7">
              {[0, 1, 2].map((i) => (
                <div key={i} className="p-2">
                  <Skeleton className="aspect-[3/2] w-full" rounded="xl" />
                  <div className="flex items-center justify-between px-1 pt-2.5">
                    <Skeleton className="h-4 w-24" rounded="md" />
                    <Skeleton className="h-3.5 w-14" rounded="md" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : !selectedLanguageForMode ? (
          /* Stage 1: Select Exam Language */
          <div className="w-full max-w-2xl space-y-5 sm:space-y-6">
            <div className="text-center space-y-1">
              <p className="text-xs sm:text-sm font-semibold text-foreground">
                {t("chooseLanguage") || "Select exam language"}
              </p>
              <p className="text-xs text-muted-foreground">
                {isRw
                  ? "Banza uhitemo ururimi wifuza gukoramo ikizamini"
                  : isFr
                  ? "Choisissez d'abord la langue dans laquelle vous souhaitez passer l'examen"
                  : "Choose the language in which you want to take your exam"}
              </p>
            </div>

            <div className="grid grid-cols-1 min-[440px]:grid-cols-3 gap-3.5 sm:gap-7">
              {FLAG_TRACKS.map((track) => {
                const imgFailed = !!failedFlags[track.key];

                return (
                  <motion.button
                    key={track.key}
                    type="button"
                    disabled={loadingExam}
                    whileHover={{ y: -3 }}
                    whileTap={{ scale: 0.98 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    onClick={() => {
                      if (!loadingExam) {
                        setSelectedLanguageForMode(track.key);
                      }
                    }}
                    className={cn(
                      "group text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-2xl p-2 transition-colors cursor-pointer",
                      "hover:bg-muted/40 dark:hover:bg-white/[0.04]"
                    )}
                  >
                    <div className="relative aspect-[3/2] w-full rounded-xl overflow-hidden border border-border/60 dark:border-white/10 shadow-sm bg-muted/30">
                      {!imgFailed ? (
                        <img
                          src={track.flagSrc}
                          alt={`${track.label} flag`}
                          width={320}
                          height={213}
                          loading="eager"
                          decoding="async"
                          fetchPriority="high"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedFlags((prev) => ({
                              ...prev,
                              [track.key]: true,
                            }))
                          }
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div
                          className={cn(
                            "w-full h-full bg-gradient-to-br flex items-center justify-center text-white font-semibold text-sm",
                            track.fallbackBg
                          )}
                        >
                          {track.label}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between px-1 pt-2.5">
                      <span className="text-sm sm:text-base font-semibold text-foreground group-hover:text-primary transition-colors">
                        {track.label}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-primary transition-colors whitespace-nowrap">
                        <span>{track.actionText}</span>
                        <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </motion.button>
                );
              })}
            </div>

            {isOffline && (
              <div className="rounded-2xl border border-amber-500/35 bg-amber-500/5 dark:bg-amber-500/10 p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300">
                    <WifiOff className="w-4 h-4 shrink-0" />
                    <span>
                      {isRw
                        ? "Kora Offline · Subiramo Ibibazo Wabonye"
                        : isFr
                        ? "Mode Hors Ligne · Répéter vos Questions Consultées"
                        : "Offline Mode · Repeat Viewed Questions"}
                    </span>
                  </div>
                  <span className="text-xs font-mono font-bold tabular-nums px-2 py-0.5 rounded-md bg-background/80 border border-border/60 text-foreground">
                    {viewedQuestionsCount} / {offlineMinQuestions}
                  </span>
                </div>

                {viewedQuestionsCount < offlineMinQuestions ? (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {isRw
                        ? `Banza urebe nibura ibibazo ${offlineMinQuestions} kuri interineti mbere yo kubisubiramo offline. Ubu umaze kureba ${viewedQuestionsCount}.`
                        : isFr
                        ? `Consultez au moins ${offlineMinQuestions} questions en ligne avant de pouvoir les répéter hors ligne (${viewedQuestionsCount} vues).`
                        : `View at least ${offlineMinQuestions} questions while online to unlock offline repeat exams (${viewedQuestionsCount} viewed so far).`}
                    </p>
                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-amber-500 transition-all duration-300"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round((viewedQuestionsCount / Math.max(1, offlineMinQuestions)) * 100)
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {isRw
                        ? `Ufite ibibazo ${viewedQuestionsCount} wabonye (${gradableOfflineCount} bifite ibisubizo byo gukosora). Ushobora kubisubiramo nta interineti.`
                        : isFr
                        ? `Vous avez ${viewedQuestionsCount} questions consultées (${gradableOfflineCount} avec correction). Répétez-les hors ligne sans limite.`
                        : `You have ${viewedQuestionsCount} viewed questions saved (${gradableOfflineCount} auto-gradable). Practice any of them offline anytime.`}
                    </p>
                    {onStartOfflineRepeatExam && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={loadingExam}
                          onClick={() => onStartOfflineRepeatExam(20)}
                          className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>
                            {isRw
                              ? "Subiramo Ibibazo 20"
                              : isFr
                              ? "Répéter 20 Questions"
                              : "Repeat 20 Questions"}
                          </span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={loadingExam}
                          onClick={() => onStartOfflineRepeatExam(Math.min(50, viewedQuestionsCount))}
                          className="rounded-xl gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>
                            {isRw
                              ? `Subiramo Byose (${Math.min(50, viewedQuestionsCount)})`
                              : isFr
                              ? `Tout Répéter (${Math.min(50, viewedQuestionsCount)})`
                              : `Repeat ${Math.min(50, viewedQuestionsCount)} Questions`}
                          </span>
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {readinessReport && (
              <RnpReadinessCard
                report={readinessReport}
                compact
                onDrillMistakes={
                  onOpenMistakeBank
                    ? onOpenMistakeBank
                    : onStartMissedPractice
                }
                onStartExam={() => {
                  if (!loadingExam) {
                    setSelectedLanguageForMode(
                      _selectedExamLanguage === "English" || _selectedExamLanguage === "French"
                        ? _selectedExamLanguage
                        : "Kinyarwanda"
                    );
                  }
                }}
              />
            )}
          </div>
        ) : (
          /* Stage 2: Exam Mode Cards & Action Buttons */
          <div
            className={cn(
              "w-full space-y-6 animate-in fade-in duration-200",
              scenarioPuzzlesEnabled && scenarioPublishedCount > 0 && onOpenScenarioPractice
                ? "max-w-5xl"
                : "max-w-3xl"
            )}
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-border/50 pb-4">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  {activeCategory?.name || "Rwanda PVS Exam"} · {chosenTrack?.label || selectedLanguageForMode}
                </p>
                <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-foreground">
                  {isRw
                    ? "Hitamo Uburyo bw'Ikizamini"
                    : isFr
                    ? "Choisissez le mode d'examen"
                    : "Choose Exam Mode"}
                </h2>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedLanguageForMode(null)}
                className="self-start sm:self-auto text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{isRw ? "Hindura ururimi" : isFr ? "Changer de langue" : "Change language"}</span>
              </Button>
            </div>

            <div
              className={cn(
                "grid grid-cols-1 gap-5",
                scenarioPuzzlesEnabled && scenarioPublishedCount > 0 && onOpenScenarioPractice
                  ? "md:grid-cols-3"
                  : "sm:grid-cols-2"
              )}
            >
              {/* Card 1: Individual Exam */}
              <Card className="flex flex-col justify-between border border-border/80 dark:border-white/10 bg-card/95 hover:border-emerald-500/45 transition-colors shadow-sm">
                <CardHeader className="space-y-3 pb-3">
                  <div className="w-11 h-11 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5">
                    <CardTitle className="text-base sm:text-lg font-semibold text-foreground">
                      {isRw ? "Ikizamini Cyawe Wenyine" : isFr ? "Examen Individuel" : "Individual Exam"}
                    </CardTitle>
                    <CardDescription className="text-xs sm:text-sm leading-relaxed">
                      {isRw
                        ? `Kora ikizamini wenyine mu ${chosenTrack?.label || selectedLanguageForMode} urebe amanota n'ibisobanuro ako kanya.`
                        : isFr
                        ? `Passez l'épreuve individuellement en ${chosenTrack?.label || selectedLanguageForMode} avec correction détaillée.`
                        : `Practice on your own in ${chosenTrack?.label || selectedLanguageForMode} with full answer review afterward.`}
                    </CardDescription>
                  </div>
                </CardHeader>

                <CardContent className="pb-4">
                  <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        {categoryQuestionsCount}{" "}
                        {isRw ? "ibibazo" : isFr ? "questions" : "questions"}
                      </span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        {categoryDurationMinutes}{" "}
                        {isRw ? "iminota" : isFr ? "min" : "min"}
                      </span>
                    </span>
                  </div>
                </CardContent>

                <CardFooter className="pt-0">
                  <Button
                    type="button"
                    disabled={loadingExam || isOffline}
                    onClick={() => {
                      if (!loadingExam && !isOffline) {
                        onStartExam(targetCategoryId, selectedLanguageForMode);
                      }
                    }}
                    className={cn(
                      "w-full rounded-xl font-semibold gap-2 text-white",
                      isOffline
                        ? "bg-muted text-muted-foreground cursor-not-allowed"
                        : "bg-emerald-600 hover:bg-emerald-700 cursor-pointer"
                    )}
                  >
                    <span>
                      {isOffline
                        ? isRw
                          ? "Bisaba interineti"
                          : isFr
                          ? "Internet requis"
                          : "Requires Internet"
                        : loadingExam
                        ? isRw
                          ? "Birategurwa..."
                          : isFr
                          ? "Préparation..."
                          : "Preparing..."
                        : isRw
                        ? "Tangira Ikizamini"
                        : isFr
                        ? "Commencer l'examen"
                        : "Start Individual Exam"}
                    </span>
                    {!isOffline && <ArrowRight className="w-4 h-4" />}
                  </Button>
                </CardFooter>
              </Card>

              {/* Card 2: Group Exam */}
              <Card
                className={cn(
                  "flex flex-col justify-between border bg-card/95 transition-colors shadow-sm",
                  groupExamEnabled
                    ? "border-border/80 dark:border-white/10 hover:border-sky-500/45"
                    : "border-border/50 opacity-70"
                )}
              >
                <CardHeader className="space-y-3 pb-3">
                  <div
                    className={cn(
                      "w-11 h-11 rounded-xl border flex items-center justify-center",
                      groupExamEnabled
                        ? "bg-sky-500/12 border-sky-500/25 text-sky-600 dark:text-sky-400"
                        : "bg-muted border-border/50 text-muted-foreground"
                    )}
                  >
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5">
                    <CardTitle className="text-base sm:text-lg font-semibold text-foreground">
                      {isRw ? "Ikizamini cy'Itsinda" : isFr ? "Examen en Groupe" : "Group Exam"}
                    </CardTitle>
                    <CardDescription className="text-xs sm:text-sm leading-relaxed">
                      {isRw
                        ? `Tumira inshuti mukorere hamwe mu ${chosenTrack?.label || selectedLanguageForMode} ku gihe kimwe n'urutonde rw'amanota.`
                        : isFr
                        ? `Invitez vos amis en ${chosenTrack?.label || selectedLanguageForMode} avec chronomètre partagé et classement.`
                        : `Invite friends to compete side-by-side in ${chosenTrack?.label || selectedLanguageForMode} with a shared timer and live rankings.`}
                    </CardDescription>
                  </div>
                </CardHeader>

                <CardContent className="pb-4">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>
                      {isRw
                        ? "Urutonde rw'itsinda ako kanya"
                        : isFr
                        ? "Classement en direct"
                        : "Live leaderboard & shared timer"}
                    </span>
                  </div>
                </CardContent>

                <CardFooter className="pt-0">
                  <Button
                    type="button"
                    variant={groupExamEnabled && !isOffline ? "default" : "outline"}
                    disabled={!groupExamEnabled || loadingExam || isOffline}
                    onClick={() => {
                      if (groupExamEnabled && !loadingExam && !isOffline) {
                        onOpenGroupChallenge(targetCategoryId, selectedLanguageForMode);
                      }
                    }}
                    className={cn(
                      "w-full rounded-xl font-semibold gap-2",
                      groupExamEnabled && !isOffline
                        ? "bg-sky-600 hover:bg-sky-700 text-white cursor-pointer"
                        : "cursor-not-allowed"
                    )}
                  >
                    <span>
                      {isOffline
                        ? isRw
                          ? "Bisaba interineti"
                          : isFr
                          ? "Internet requis"
                          : "Requires Internet"
                        : groupExamEnabled
                        ? isRw
                          ? "Tangira Ikizamini cy'Itsinda"
                          : isFr
                          ? "Ouvrir l'examen en groupe"
                          : "Open Group Exam"
                        : isRw
                        ? "Byahagaritswe"
                        : isFr
                        ? "Suspendu"
                        : "Paused"}
                    </span>
                    {groupExamEnabled && !isOffline && <ArrowRight className="w-4 h-4" />}
                  </Button>
                </CardFooter>
              </Card>

              {/* Card 3: Scenario Practice (Only shown once Admin verifies & enables Student Access) */}
              {scenarioPuzzlesEnabled && scenarioPublishedCount > 0 && onOpenScenarioPractice && (
                <Card className="flex flex-col justify-between border border-border/80 dark:border-white/10 bg-card/95 hover:border-amber-500/45 transition-colors shadow-sm">
                  <CardHeader className="space-y-3 pb-3">
                    <div className="w-11 h-11 rounded-xl bg-amber-500/12 border border-amber-500/25 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                      <Route className="w-5 h-5" />
                    </div>
                    <div className="space-y-1.5">
                      <CardTitle className="text-base sm:text-lg font-semibold text-foreground">
                        {isRw
                          ? "Imyitozo y'Amasangano"
                          : isFr
                          ? "Pratique Scénarios"
                          : "Scenario Practice"}
                      </CardTitle>
                      <CardDescription className="text-xs sm:text-sm leading-relaxed">
                        {isRw
                          ? `Kanda imodoka n'abanyamaguru ukurikije uko bagenda mbere mu ${chosenTrack?.label || selectedLanguageForMode}.`
                          : isFr
                          ? `Résolvez des intersections et priorités piétonnes en ${chosenTrack?.label || selectedLanguageForMode} selon le Code.`
                          : `Tap vehicles & pedestrians in legal go-first order in ${chosenTrack?.label || selectedLanguageForMode}.`}
                      </CardDescription>
                    </div>
                  </CardHeader>

                  <CardContent className="pb-4">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                      <Scale className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>
                        {scenarioPublishedCount}{" "}
                        {isRw ? "imyitozo" : isFr ? "scénarios" : "puzzles"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isRw ? "Igazeti ya Leta" : isFr ? "Journal Officiel" : "Gazette Rules"}
                      </span>
                    </div>
                  </CardContent>

                  <CardFooter className="pt-0">
                    <Button
                      type="button"
                      disabled={loadingExam}
                      onClick={() => onOpenScenarioPractice(selectedLanguageForMode)}
                      className="w-full rounded-xl font-semibold gap-2 bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
                    >
                      <span>
                        {isRw
                          ? "Tangira Imyitozo"
                          : isFr
                          ? "Ouvrir Scénarios"
                          : "Play Scenario Practice"}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </Button>
                  </CardFooter>
                </Card>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Quiet bottom hairline footer */}
      <div className="pt-2 text-center text-[11px] text-muted-foreground/80 tabular-nums">
        {footerNote || activeCategory?.name || t("exams") || "Exam Center"}
      </div>
    </div>
  );
}
