"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  WifiOff,
  RefreshCw,
  Layers2,
  BookOpen,
  Home,
  HelpCircle,
  Lock,
  Play,
  RotateCcw,
  ArrowLeft,
  ChevronRight,
  Search,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { RoadSignsFlashcards } from "@/components/course/road-signs-flashcards";
import { CourseImageStage } from "@/components/course/course-image-stage";
import { LessonContentView } from "@/app/dashboard/course/LessonContentView";
import { ExamReview } from "@/components/exam-review";
import { SmartImage } from "@/components/smart-image";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { extractCourseMediaAndCleanContent } from "@/lib/course-media";
import { getStoredOfflineUserId } from "@/lib/student-cache";
import {
  getAnyOfflineFlashcards,
  type RoadSignCard,
} from "@/lib/offline-study";
import {
  OFFLINE_MIN_VIEWED_QUESTIONS,
  getOfflineRepeatQuestions,
  getViewedOfflineCourses,
  useOfflineVault,
  type OfflineVaultQuestion,
  type ViewedOfflineCourse,
} from "@/lib/offline-vault";
import type { CourseLesson, ExamAttempt, ExamQuestion } from "@/lib/database.types";
import { cn } from "@/lib/utils";

type OfflineTab = "courses" | "signs" | "questions";

interface SelectedOfflineLessonState {
  courseTitle: string;
  language: string;
  moduleTitle: string;
  lesson: ViewedOfflineCourse["modules"][number]["lessons"][number];
  topicIndex: number;
}

export default function OfflinePage() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en);

  const [storedUid, setStoredUid] = useState<string | null>(null);
  useEffect(() => {
    setStoredUid(getStoredOfflineUserId());
  }, []);

  const effectiveUid = user?.id || storedUid;
  const { vault, summary } = useOfflineVault(effectiveUid);

  const [activeTab, setActiveTab] = useState<OfflineTab>("courses");
  const [viewedCourses, setViewedCourses] = useState<ViewedOfflineCourse[]>([]);
  const [offlineDeck, setOfflineDeck] = useState<{
    language: string;
    cards: RoadSignCard[];
  } | null>(null);

  // Active sub-views
  const [studySignsMode, setStudySignsMode] = useState(false);
  const [selectedLesson, setSelectedLesson] = useState<SelectedOfflineLessonState | null>(null);

  // Question browser & repeat quiz state
  const [questionSearch, setQuestionSearch] = useState("");
  const [quizQuestions, setQuizQuestions] = useState<OfflineVaultQuestion[] | null>(null);
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, "A" | "B" | "C" | "D">>({});
  const [quizStartedAt, setQuizStartedAt] = useState<number>(0);
  const [quizResult, setQuizResult] = useState<ExamAttempt | null>(null);

  useEffect(() => {
    if (!effectiveUid) {
      setViewedCourses([]);
      setOfflineDeck(null);
      return;
    }
    let active = true;
    Promise.all([
      getViewedOfflineCourses(effectiveUid),
      getAnyOfflineFlashcards(effectiveUid, language),
    ]).then(([courses, deck]) => {
      if (!active) return;
      setViewedCourses(courses);
      setOfflineDeck(deck);
    });
    return () => {
      active = false;
    };
  }, [effectiveUid, language, summary.lastSyncedAt, summary.viewedLessonsCount, summary.viewedRoadSignsCount]);

  const viewedQuestionsList = useMemo(() => {
    if (!vault || !summary.isQuestionsUnlocked) return [];
    const list = vault.questionIds
      .map((id) => vault.questions[id])
      .filter((q): q is OfflineVaultQuestion => Boolean(q));
    const q = questionSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) =>
      [item.question, item.option_a, item.option_b, item.option_c, item.option_d, item.explanation]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [vault, summary.isQuestionsUnlocked, questionSearch]);

  const handleRetry = () => {
    window.location.reload();
  };

  const handleStartQuiz = async (limit?: number) => {
    if (!effectiveUid || !summary.isQuestionsUnlocked) return;
    let qs = await getOfflineRepeatQuestions(effectiveUid, {
      limit,
      onlyGradable: true,
    });
    if (qs.length === 0) {
      qs = await getOfflineRepeatQuestions(effectiveUid, {
        limit,
        onlyGradable: false,
      });
    }
    if (qs.length === 0) return;
    setQuizQuestions(qs);
    setQuizIndex(0);
    setQuizAnswers({});
    setQuizStartedAt(Date.now());
    setQuizResult(null);
  };

  const handleFinishQuiz = () => {
    if (!quizQuestions || quizQuestions.length === 0) return;
    let correct = 0;
    const answers = quizQuestions.map((q) => {
      const selected = quizAnswers[q.id] || null;
      const isCorrect = Boolean(selected && q.correct_answer && selected === q.correct_answer);
      if (isCorrect) correct++;
      return {
        question_id: q.id,
        selected_answer: selected,
        is_correct: isCorrect,
        time_spent_seconds: 0,
      };
    });
    const scorePct = Math.round((correct / quizQuestions.length) * 100);
    const nowIso = new Date().toISOString();
    setQuizResult({
      id: `offline-hub-quiz-${Date.now()}`,
      user_id: effectiveUid || "local",
      category_id: "offline-repeat",
      category_name: loc("Gusubiramo Ibibazo (Offline)", "Révision Hors Ligne", "Offline Repeat Quiz"),
      exam_language: language || "Kinyarwanda",
      score_percentage: scorePct,
      total_questions: quizQuestions.length,
      correct_answers: correct,
      answers,
      duration_seconds: Math.max(1, Math.floor((Date.now() - quizStartedAt) / 1000)),
      started_at: new Date(quizStartedAt).toISOString(),
      completed_at: nowIso,
      status: "completed",
      created_at: nowIso,
    });
  };

  // Sub-view 1: Offline Exam Review
  if (quizResult && quizQuestions) {
    return (
      <div className="min-h-[100dvh] bg-background px-3 sm:px-6 py-4 sm:py-6">
        <div className="max-w-3xl mx-auto space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setQuizResult(null);
                setQuizQuestions(null);
              }}
              className="gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              {loc("Subira inyuma", "Retour", "Back to Hub")}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={handleRetry} className="gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" />
              {loc("Ongera ugerageze", "Reconnecter", "Reconnect")}
            </Button>
          </div>
          <ExamReview
            examResult={quizResult}
            questions={quizQuestions as unknown as ExamQuestion[]}
            onReset={() => {
              setQuizResult(null);
              setQuizQuestions(null);
            }}
            onRetake={() => void handleStartQuiz(quizQuestions.length)}
            passingPercentage={50}
          />
        </div>
      </div>
    );
  }

  // Sub-view 2: Active Offline Quiz Runner
  if (quizQuestions && quizQuestions.length > 0) {
    const activeQ = quizQuestions[Math.min(quizIndex, quizQuestions.length - 1)];
    const selectedOpt = quizAnswers[activeQ.id];
    const rawOptions: Array<{ key: "A" | "B" | "C" | "D"; text?: string; img?: string | null }> = [
      { key: "A", text: activeQ.option_a, img: activeQ.option_a_image },
      { key: "B", text: activeQ.option_b, img: activeQ.option_b_image },
      { key: "C", text: activeQ.option_c, img: activeQ.option_c_image },
      { key: "D", text: activeQ.option_d, img: activeQ.option_d_image },
    ];
    const options = rawOptions.filter((o) => Boolean(o.text || o.img));

    return (
      <div className="min-h-[100dvh] bg-background flex flex-col">
        <header className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setQuizQuestions(null)}
              className="gap-1.5 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              {loc("Sohoka", "Quitter", "Exit")}
            </Button>
            <span className="text-xs sm:text-sm font-semibold truncate">
              {loc("Subiramo Ibibazo (Offline)", "Révision Hors Ligne", "Offline Repeat Quiz")} ·{" "}
              {quizIndex + 1}/{quizQuestions.length}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={handleFinishQuiz}
            className="bg-emerald-600 hover:bg-emerald-700 text-white shrink-0"
          >
            {loc("Ohereza", "Terminer", "Finish Quiz")}
          </Button>
        </header>

        <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-5 space-y-5">
          {activeQ.question_image && (
            <div className="rounded-xl border border-border bg-white dark:bg-zinc-950 p-3 flex items-center justify-center max-h-[260px] overflow-hidden">
              <SmartImage
                src={activeQ.question_image}
                alt="Question visual"
                className="max-h-[230px] w-auto object-contain"
              />
            </div>
          )}

          <h2 className="text-base sm:text-lg font-semibold leading-relaxed text-foreground">
            {activeQ.question}
          </h2>

          <div className="space-y-2.5">
            {options.map((opt) => {
              const isSelected = selectedOpt === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() =>
                    setQuizAnswers((prev) => ({ ...prev, [activeQ.id]: opt.key }))
                  }
                  className={cn(
                    "w-full text-left rounded-xl border p-3.5 transition-colors flex items-start gap-3 cursor-pointer",
                    isSelected
                      ? "border-emerald-500 bg-emerald-500/10 text-foreground"
                      : "border-border bg-card hover:bg-muted/50 text-foreground"
                  )}
                >
                  <span
                    className={cn(
                      "w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 border",
                      isSelected
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-muted text-muted-foreground border-border"
                    )}
                  >
                    {opt.key}
                  </span>
                  <div className="flex-1 min-w-0 space-y-2">
                    {opt.text && <p className="text-sm leading-relaxed">{opt.text}</p>}
                    {opt.img && (
                      <SmartImage
                        src={opt.img}
                        alt={`Option ${opt.key}`}
                        className="max-h-28 w-auto object-contain rounded-md"
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={quizIndex === 0}
              onClick={() => setQuizIndex((i) => Math.max(0, i - 1))}
            >
              {loc("Ibibanjirije", "Précédent", "Previous")}
            </Button>
            {quizIndex < quizQuestions.length - 1 ? (
              <Button
                type="button"
                onClick={() => setQuizIndex((i) => Math.min(quizQuestions.length - 1, i + 1))}
              >
                {loc("Ibikurikira", "Suivant", "Next")}
              </Button>
            ) : (
              <Button
                type="button"
                onClick={handleFinishQuiz}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {loc("Reba Amanota", "Voir les résultats", "Grade Quiz")}
              </Button>
            )}
          </div>
        </main>
      </div>
    );
  }

  // Sub-view 3: Viewed Road Signs Flashcards
  if (studySignsMode && offlineDeck && offlineDeck.cards.length > 0) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-background">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">
              {loc("Ibyapa Wabonye", "Panneaux Consultés", "Viewed Road Signs")} ·{" "}
              {offlineDeck.language}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-[38px]"
            onClick={handleRetry}
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            {loc("Ongera ugerageze", "Reconnecter", "Reconnect")}
          </Button>
        </div>
        <RoadSignsFlashcards
          cards={offlineDeck.cards}
          userId={effectiveUid}
          studyLanguage={offlineDeck.language}
          isOffline={true}
          onExit={() => setStudySignsMode(false)}
        />
      </div>
    );
  }

  // Sub-view 4: Viewed Course Lesson Reader (only already-viewed topics/lessons)
  if (selectedLesson) {
    const topics = selectedLesson.lesson.viewedTopicsOnly || [];
    const activeTopic = topics.length > 0 ? topics[Math.min(selectedLesson.topicIndex, topics.length - 1)] : null;
    const rawContent = activeTopic ? activeTopic.content : selectedLesson.lesson.content;
    const media = extractCourseMediaAndCleanContent(
      selectedLesson.lesson as CourseLesson,
      rawContent
    );
    const activeAudio = activeTopic?.audioUrl || (selectedLesson.lesson as unknown as { audio_url?: string }).audio_url;

    return (
      <div className="min-h-[100dvh] bg-background flex flex-col">
        <header className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSelectedLesson(null)}
              className="gap-1.5 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              {loc("Amasomo", "Cours", "Courses")}
            </Button>
            <span className="text-xs sm:text-sm font-semibold truncate">
              {selectedLesson.moduleTitle} · {selectedLesson.lesson.title}
            </span>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={handleRetry} className="shrink-0">
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            {loc("Ongera ugerageze", "Reconnecter", "Reconnect")}
          </Button>
        </header>

        <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-5 space-y-5">
          {topics.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {topics.map((tp, idx) => (
                <button
                  key={tp.id}
                  type="button"
                  onClick={() =>
                    setSelectedLesson((prev) => (prev ? { ...prev, topicIndex: idx } : null))
                  }
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer",
                    idx === selectedLesson.topicIndex
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-card text-foreground border-border hover:bg-muted"
                  )}
                >
                  {tp.title || `${loc("Ingingo", "Sujet", "Topic")} ${idx + 1}`}
                </button>
              ))}
            </div>
          )}

          {activeAudio && (
            <audio controls src={activeAudio} className="w-full" preload="none" />
          )}

          <div
            className={cn(
              "grid gap-5 items-start",
              media.images.length > 0 ? "lg:grid-cols-[minmax(0,380px)_1fr]" : "grid-cols-1"
            )}
          >
            {media.images.length > 0 && (
              <CourseImageStage
                images={media.images}
                title={activeTopic?.title || selectedLesson.lesson.title}
              />
            )}
            <div className="rounded-xl border border-border bg-card p-4 sm:p-6">
              <h2 className="text-lg font-bold text-foreground mb-3">
                {activeTopic?.title || selectedLesson.lesson.title}
              </h2>
              <LessonContentView content={media.cleanContent} />
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Main Offline Viewed Hub
  return (
    <div className="min-h-[100dvh] bg-background px-4 py-6 sm:py-10">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Header Card */}
        <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center shrink-0">
              <WifiOff className="w-6 h-6 text-amber-500" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">
                {loc(
                  "Ukoze Offline · Ibyo Wari Warabonye Gusa",
                  "Mode Hors Ligne · Contenu Déjà Consulté",
                  "Offline Viewed Hub"
                )}
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {loc(
                  "Nta interineti ihari. Ushobora gusubiramo gusa amasomo, ibyapa n'ibibazo wari warabonye mbere kuri interineti.",
                  "Aucune connexion détectée. Vous pouvez uniquement revoir les cours, panneaux et questions déjà consultés.",
                  "No internet connection detected. Only courses, road signs, and exam questions you have already viewed are accessible offline."
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button type="button" onClick={handleRetry} variant="outline" size="sm" className="gap-1.5">
              <RefreshCw className="w-3.5 h-3.5" />
              {loc("Ongera ugerageze", "Réessayer", "Retry")}
            </Button>
            <Link href="/dashboard" prefetch={false}>
              <Button type="button" variant="outline" size="sm" className="gap-1.5">
                <Home className="w-3.5 h-3.5" />
                {loc("Ahabanza", "Tableau de bord", "Dashboard")}
              </Button>
            </Link>
          </div>
        </div>

        {!effectiveUid ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/50 p-8 text-center space-y-3">
            <Lock className="w-8 h-8 text-muted-foreground mx-auto" />
            <p className="text-sm font-medium text-foreground">
              {loc(
                "Banza winjire muri konti yawe kuri interineti",
                "Connectez-vous d'abord en ligne",
                "Sign in while online first"
              )}
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              {loc(
                "Kugira ngo ubone ibyo wize offline, ugomba kubanza kwinjira muri konti yawe ufite interineti.",
                "Connectez-vous avec votre compte en ligne afin que vos cours et questions consultés soient sauvegardés pour votre accès hors ligne.",
                "Sign in to your account with internet access so your viewed courses and questions can be securely saved on this device."
              )}
            </p>
          </div>
        ) : (
          <>
            {/* Navigation Tabs */}
            <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-muted/60 border border-border">
              <button
                type="button"
                onClick={() => setActiveTab("courses")}
                className={cn(
                  "flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                  activeTab === "courses"
                    ? "bg-background text-foreground shadow-xs border border-border"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>{loc("Amasomo", "Cours", "Courses")}</span>
                <span className="text-[10px] opacity-75 tabular-nums">
                  ({viewedCourses.reduce((sum, c) => sum + c.totalViewedLessons, 0)})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("signs")}
                className={cn(
                  "flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                  activeTab === "signs"
                    ? "bg-background text-foreground shadow-xs border border-border"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Layers2 className="w-3.5 h-3.5 shrink-0" />
                <span>{loc("Ibyapa", "Panneaux", "Road Signs")}</span>
                <span className="text-[10px] opacity-75 tabular-nums">
                  ({offlineDeck?.cards.length || 0})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("questions")}
                className={cn(
                  "flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer",
                  activeTab === "questions"
                    ? "bg-background text-foreground shadow-xs border border-border"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{loc("Ibibazo", "Questions", "Questions")}</span>
                <span className="text-[10px] opacity-75 tabular-nums">
                  ({summary.viewedQuestionsCount}/{OFFLINE_MIN_VIEWED_QUESTIONS})
                </span>
              </button>
            </div>

            {/* Tab 1: Viewed Courses & Lessons */}
            {activeTab === "courses" && (
              <div className="space-y-4">
                {viewedCourses.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-card/50 p-8 text-center space-y-2">
                    <BookOpen className="w-8 h-8 text-muted-foreground mx-auto" />
                    <p className="text-sm font-medium text-foreground">
                      {loc(
                        "Nta somo wari warafunguye mbere",
                        "Aucun cours consulté pour le moment",
                        "No previously viewed lessons yet"
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto">
                      {loc(
                        "Fungura amasomo igihe ufite interineti kugira ngo ubashe kuyasubiramo offline.",
                        "Ouvrez vos leçons lorsque vous êtes en ligne afin de pouvoir les réviser hors ligne.",
                        "Open lessons while online so you can repeat them anytime offline."
                      )}
                    </p>
                  </div>
                ) : (
                  viewedCourses.map((course) => (
                    <div key={course.language} className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-3">
                        <div>
                          <h2 className="text-sm sm:text-base font-bold text-foreground">
                            {course.courseTitle}
                          </h2>
                          <p className="text-xs text-muted-foreground">
                            {course.language} · {course.totalViewedLessons}{" "}
                            {loc("amasomo wabonye", "leçons consultées", "viewed lessons")}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-3">
                        {course.modules.map((mod) => (
                          <div key={mod.id} className="space-y-1.5">
                            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                              {mod.title}
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {mod.lessons.map((lesson) => (
                                <button
                                  key={lesson.id}
                                  type="button"
                                  onClick={() =>
                                    setSelectedLesson({
                                      courseTitle: course.courseTitle,
                                      language: course.language,
                                      moduleTitle: mod.title,
                                      lesson,
                                      topicIndex: 0,
                                    })
                                  }
                                  className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background hover:bg-muted/60 px-3.5 py-2.5 text-left transition-colors cursor-pointer"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs sm:text-sm font-medium text-foreground truncate">
                                      {lesson.title}
                                    </p>
                                    {lesson.viewedTopicsOnly && lesson.viewedTopicsOnly.length > 0 && (
                                      <p className="text-[11px] text-muted-foreground tabular-nums">
                                        {lesson.viewedTopicsOnly.length}{" "}
                                        {loc("ingingo wabonye", "sujets vus", "viewed topics")}
                                      </p>
                                    )}
                                  </div>
                                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Tab 2: Viewed Road Signs Flashcards */}
            {activeTab === "signs" && (
              <div className="rounded-2xl border border-border bg-card p-6 text-center space-y-4">
                {!offlineDeck || offlineDeck.cards.length === 0 ? (
                  <>
                    <Layers2 className="w-9 h-9 text-muted-foreground mx-auto" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">
                        {loc(
                          "Nta cyapa wari wararebye mbere",
                          "Aucun panneau consulté pour le moment",
                          "No previously viewed road signs yet"
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground max-w-md mx-auto">
                        {loc(
                          "Sura ibyapa mu masomo igihe ufite interineti kugira ngo ubashe kubisubiramo offline.",
                          "Consultez les panneaux dans vos cours en ligne pour les réviser hors ligne.",
                          "View road signs in your courses while online to study them again offline."
                        )}
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <Layers2 className="w-9 h-9 text-emerald-500 mx-auto" />
                    <div className="space-y-1">
                      <h2 className="text-base font-bold text-foreground">
                        {loc("Ibyapa Wabonye", "Panneaux Consultés", "Viewed Road Signs")} ·{" "}
                        {offlineDeck.language}
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        {offlineDeck.cards.length}{" "}
                        {loc(
                          "ibyapa wari warabonye biteguye gusubirwamo.",
                          "panneaux déjà consultés prêts pour votre révision.",
                          "previously viewed road signs ready for offline review."
                        )}
                      </p>
                    </div>
                    <Button
                      type="button"
                      onClick={() => setStudySignsMode(true)}
                      className="min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white gap-2"
                    >
                      <Layers2 className="w-4 h-4" />
                      {loc(
                        `Subiramo Ibyapa (${offlineDeck.cards.length})`,
                        `Réviser les Panneaux (${offlineDeck.cards.length})`,
                        `Review Viewed Signs (${offlineDeck.cards.length})`
                      )}
                    </Button>
                  </>
                )}
              </div>
            )}

            {/* Tab 3: Viewed Exam Questions (Strictly gated at 50+) */}
            {activeTab === "questions" && (
              <div className="space-y-4">
                {!summary.isQuestionsUnlocked ? (
                  <div className="rounded-2xl border border-amber-500/35 bg-amber-500/5 dark:bg-amber-500/10 p-6 space-y-4">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                        <Lock className="w-5 h-5" />
                      </div>
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-sm sm:text-base font-bold text-foreground">
                            {loc(
                              "Ibibazo byo Offline Birafunze",
                              "Révision des Questions Verrouillée",
                              "Offline Questions Locked"
                            )}
                          </h2>
                          <span className="text-xs font-mono font-bold tabular-nums px-2 py-0.5 rounded bg-background border border-border">
                            {summary.viewedQuestionsCount} / {OFFLINE_MIN_VIEWED_QUESTIONS}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                          {loc(
                            `Ugomba kuba warabonye nibura ibibazo ${OFFLINE_MIN_VIEWED_QUESTIONS} kuri interineti mbere yo gusoma cyangwa gusubiramo ibibazo offline. Hasigaye ${summary.remainingQuestionsToUnlock}.`,
                            `Vous devez consulter au moins ${OFFLINE_MIN_VIEWED_QUESTIONS} questions en ligne avant d'y accéder hors ligne. Il vous en reste ${summary.remainingQuestionsToUnlock}.`,
                            `You must view at least ${OFFLINE_MIN_VIEWED_QUESTIONS} questions while online before viewing or repeating questions offline. ${summary.remainingQuestionsToUnlock} more needed.`
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-amber-500 transition-all duration-300"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (summary.viewedQuestionsCount / OFFLINE_MIN_VIEWED_QUESTIONS) * 100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Launch Repeat Quiz Banner */}
                    <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/5 dark:bg-emerald-500/10 p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>
                            {loc(
                              `Ibibazo ${summary.viewedQuestionsCount} Wabonye Birafunguye Offline`,
                              `${summary.viewedQuestionsCount} Questions Débloquées Hors Ligne`,
                              `${summary.viewedQuestionsCount} Viewed Questions Unlocked Offline`
                            )}
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {loc(
                          "Subiramo ibibazo wari warabonye nk'ikizamini cyangwa ubibaze hasi aha.",
                          "Répétez les questions déjà consultées sous forme de quiz ou parcourez-les ci-dessous.",
                          "Repeat previously viewed questions as a timed practice quiz or browse them below."
                        )}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void handleStartQuiz(20)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                        >
                          <Play className="w-3.5 h-3.5" />
                          {loc("Subiramo 20", "Répéter 20", "Repeat 20 Questions")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void handleStartQuiz(Math.min(50, summary.viewedQuestionsCount))}
                          className="gap-1.5"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {loc(
                            `Subiramo ${Math.min(50, summary.viewedQuestionsCount)}`,
                            `Répéter ${Math.min(50, summary.viewedQuestionsCount)}`,
                            `Repeat ${Math.min(50, summary.viewedQuestionsCount)} Questions`
                          )}
                        </Button>
                      </div>
                    </div>

                    {/* Searchable Viewed Questions Browser */}
                    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
                      <div className="relative">
                        <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={questionSearch}
                          onChange={(e) => setQuestionSearch(e.target.value)}
                          placeholder={loc(
                            "Shakisha mu bibazo wabonye...",
                            "Rechercher dans vos questions...",
                            "Search your viewed questions..."
                          )}
                          className="w-full pl-9 pr-3 py-2 rounded-lg border border-border bg-background text-xs sm:text-sm focus:outline-hidden focus:border-primary"
                        />
                      </div>

                      <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                        {viewedQuestionsList.slice(0, 60).map((item, idx) => (
                          <details
                            key={item.id}
                            className="rounded-xl border border-border/70 bg-background p-3.5 group"
                          >
                            <summary className="cursor-pointer list-none flex items-start justify-between gap-2 text-xs sm:text-sm font-medium text-foreground">
                              <span>
                                {idx + 1}. {item.question}
                              </span>
                              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 transition-transform group-open:rotate-90 mt-0.5" />
                            </summary>
                            <div className="mt-3 pt-3 border-t border-border/60 space-y-2 text-xs">
                              {item.question_image && (
                                <SmartImage
                                  src={item.question_image}
                                  alt="Question diagram"
                                  className="max-h-36 w-auto object-contain rounded-lg"
                                />
                              )}
                              {(["A", "B", "C", "D"] as const).map((opt) => {
                                const val =
                                  opt === "A"
                                    ? item.option_a
                                    : opt === "B"
                                    ? item.option_b
                                    : opt === "C"
                                    ? item.option_c
                                    : item.option_d;
                                if (!val) return null;
                                const isAns = item.correct_answer === opt;
                                return (
                                  <div
                                    key={opt}
                                    className={cn(
                                      "px-2.5 py-1.5 rounded-lg border",
                                      isAns
                                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold"
                                        : "border-border/50 text-muted-foreground"
                                    )}
                                  >
                                    {opt}. {val}
                                  </div>
                                );
                              })}
                              {item.explanation && (
                                <p className="text-muted-foreground pt-1 leading-relaxed">
                                  {item.explanation}
                                </p>
                              )}
                            </div>
                          </details>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
