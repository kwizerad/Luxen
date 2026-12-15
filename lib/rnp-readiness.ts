"use client";

import type { ExamAttempt } from "@/lib/database.types";
import { studentCache } from "@/lib/student-cache";

export type ReadinessTier = "not_ready" | "building" | "nearly_ready" | "exam_ready";

export interface RnpReadinessReport {
  readinessScore: number; // 0..100 composite readiness index
  passProbability: number; // 0..99 calibrated probability of scoring >= 12/20 (60%)
  predictedScoreOutOf20: number; // 0..20
  tier: ReadinessTier;
  tierLabel: string;
  tierSummary: string;
  nextAction: string;
  validAttemptCount: number;
  weightedRecentAvgPct: number;
  bestScorePct: number;
  passRatePct: number; // % of valid attempts >= 60% (RNP pass bar)
  consistencyPct: number;
  curriculumPct: number;
  unresolvedMistakes: number;
  avgMinutesPerExam: number;
  trendDelta: number; // +/- percentage pts comparing last 3 vs previous 3
  rnpPassingThresholdPct: number;
  factors: Array<{
    key: "accuracy" | "consistency" | "curriculum" | "mistakes";
    label: string;
    valueLabel: string;
    scorePct: number;
  }>;
}

export interface ComputeReadinessInput {
  attempts: Array<
    ExamAttempt & {
      is_module?: boolean;
      answers?: Array<{ selected_answer?: string | null }>;
    }
  >;
  unresolvedMistakes?: number;
  curriculumPct?: number;
  language?: string;
}

const RNP_PASS_THRESHOLD_PCT = 60; // Official Rwanda Provisional Exam benchmark (12/20)

/**
 * Estimates total course completion % directly from cached course catalogs & progress
 * when Exam Center / Results don't already have CourseView mounted.
 */
export async function estimateCurriculumCoveragePct(
  userId?: string | null
): Promise<number> {
  if (!userId || typeof window === "undefined") return 0;

  const langs = ["Kinyarwanda", "English", "French"];
  let bestPct = 0;

  for (const lang of langs) {
    try {
      const [catalogRes, progressRes] = await Promise.all([
        studentCache.read<{ course?: { modules?: Array<{ lessons?: Array<{ id: string }> }> } }>(
          `course_catalog_${lang}`,
          { tier: "public", maxAgeMs: 14 * 24 * 60 * 60 * 1000 }
        ),
        studentCache.read<{ lessonProgress?: Array<[string, { completed?: boolean }]> }>(
          `course_progress_${lang}`,
          { tier: "private", userId, maxAgeMs: 14 * 24 * 60 * 60 * 1000 }
        ),
      ]);

      const modules = catalogRes?.data?.course?.modules || [];
      const totalLessons = modules.reduce((sum, m) => sum + (m.lessons?.length || 0), 0);
      if (totalLessons === 0) continue;

      const completedCount = (progressRes?.data?.lessonProgress || []).filter(
        ([, lp]) => Boolean(lp?.completed)
      ).length;

      const pct = Math.min(100, Math.round((completedCount / totalLessons) * 100));
      if (pct > bestPct) bestPct = pct;
    } catch {}
  }

  return bestPct;
}

export function computeRnpReadiness({
  attempts,
  unresolvedMistakes = 0,
  curriculumPct = 0,
  language = "English",
}: ComputeReadinessInput): RnpReadinessReport {
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en);

  // Keep genuine completed attempts (skip void 0-answer quits & local missed-practice drills)
  const validAttempts = (attempts || [])
    .filter((a) => {
      if (!a || a.category_id === "missed-practice") return false;
      if (a.status === "abandoned") return false;
      if (a.score_percentage === null || a.score_percentage === undefined) return false;
      if (Array.isArray(a.answers) && a.answers.length > 0) {
        const answeredCount = a.answers.filter((ans) => Boolean(ans?.selected_answer)).length;
        if (answeredCount === 0) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const tA = new Date(a.completed_at || a.created_at || a.started_at || 0).getTime();
      const tB = new Date(b.completed_at || b.created_at || b.started_at || 0).getTime();
      return tB - tA; // newest first
    });

  const clampedCurriculum = Math.max(0, Math.min(100, Math.round(curriculumPct)));
  const validAttemptCount = validAttempts.length;

  if (validAttemptCount === 0) {
    const baseProb = Math.min(35, Math.round(clampedCurriculum * 0.32));
    return {
      readinessScore: Math.min(35, Math.round(clampedCurriculum * 0.35)),
      passProbability: Math.max(5, baseProb),
      predictedScoreOutOf20: Math.round((clampedCurriculum / 100) * 8),
      tier: "not_ready",
      tierLabel: loc("Ntabwo Aratangira", "Aucune donnée d'examen", "No Mock Exams Yet"),
      tierSummary: loc(
        "Kora nibura ikizamini kimwe cy'imyitozo kugira ngo tubare amahirwe yawe yo gutsinda ikizamini cya Polisi.",
        "Passez au moins un examen blanc pour calibrer votre prédiction de réussite RNP.",
        "Complete at least one mock exam so we can calibrate your RNP pass prediction."
      ),
      nextAction: loc(
        "Tangira ikizamini cya mbere cy'ibibazo 20.",
        "Commencez votre premier examen blanc de 20 questions.",
        "Take your first 20-question mock exam."
      ),
      validAttemptCount: 0,
      weightedRecentAvgPct: 0,
      bestScorePct: 0,
      passRatePct: 0,
      consistencyPct: 0,
      curriculumPct: clampedCurriculum,
      unresolvedMistakes,
      avgMinutesPerExam: 0,
      trendDelta: 0,
      rnpPassingThresholdPct: RNP_PASS_THRESHOLD_PCT,
      factors: [
        {
          key: "accuracy",
          label: loc("Amanota y'Ibizamini", "Précision récente", "Recent Mock Accuracy"),
          valueLabel: "—",
          scorePct: 0,
        },
        {
          key: "consistency",
          label: loc("Ubudahwema", "Régularité", "Score Consistency"),
          valueLabel: "—",
          scorePct: 0,
        },
        {
          key: "curriculum",
          label: loc("Amasomo & Ibyapa", "Cours & Panneaux", "Lessons & Signs"),
          valueLabel: `${clampedCurriculum}%`,
          scorePct: clampedCurriculum,
        },
        {
          key: "mistakes",
          label: loc("Ibibazo Byakugoye", "Banque d'erreurs", "Mistake Bank Control"),
          valueLabel: `${unresolvedMistakes} ${loc("bisigaye", "actives", "open")}`,
          scorePct: unresolvedMistakes === 0 ? 100 : Math.max(20, 100 - unresolvedMistakes * 4),
        },
      ],
    };
  }

  // 1. Exponentially weighted accuracy across up to 8 most recent exams
  const recentWindow = validAttempts.slice(0, 8);
  let weightSum = 0;
  let weightedScoreSum = 0;
  recentWindow.forEach((att, idx) => {
    const w = Math.pow(0.82, idx);
    weightSum += w;
    weightedScoreSum += (att.score_percentage || 0) * w;
  });
  const weightedRecentAvgPct = Math.round(weightedScoreSum / Math.max(1e-6, weightSum));

  const bestScorePct = Math.round(
    Math.max(...validAttempts.map((a) => a.score_percentage || 0))
  );

  // 2. Pass Rate & Consistency
  const passedRnpCount = validAttempts.filter(
    (a) => (a.score_percentage || 0) >= RNP_PASS_THRESHOLD_PCT
  ).length;
  const passRatePct = Math.round((passedRnpCount / validAttemptCount) * 100);

  const recent5 = validAttempts.slice(0, 5).map((a) => a.score_percentage || 0);
  const mean5 = recent5.reduce((s, x) => s + x, 0) / recent5.length;
  const variance5 =
    recent5.reduce((s, x) => s + Math.pow(x - mean5, 2), 0) / recent5.length;
  const stdDev = Math.sqrt(variance5);
  // Lower variance + higher RNP pass rate = stronger consistency score
  const stabilityScore = Math.max(0, Math.min(100, Math.round(100 - stdDev * 1.8)));
  const experienceBoost = Math.min(1, validAttemptCount / 4); // Full confidence at 4+ exams
  const consistencyPct = Math.round(
    (passRatePct * 0.55 + stabilityScore * 0.45) * (0.65 + 0.35 * experienceBoost)
  );

  // 3. Trend Delta (last 3 vs previous 3)
  let trendDelta = 0;
  if (validAttempts.length >= 4) {
    const newest3 = validAttempts.slice(0, 3);
    const older3 = validAttempts.slice(3, 6);
    const avgNew = newest3.reduce((s, a) => s + (a.score_percentage || 0), 0) / newest3.length;
    const avgOld = older3.reduce((s, a) => s + (a.score_percentage || 0), 0) / older3.length;
    trendDelta = Math.round(avgNew - avgOld);
  }

  // 4. Average duration
  const timedAttempts = validAttempts.filter((a) => (a.duration_seconds || 0) > 15);
  const avgMinutesPerExam =
    timedAttempts.length > 0
      ? Math.max(
          1,
          Math.round(
            timedAttempts.reduce((s, a) => s + (a.duration_seconds || 0), 0) /
              timedAttempts.length /
              60
          )
        )
      : 0;

  // 5. Mistake Bank score (0 unresolved = 100%, 25+ unresolved pulls down)
  const mistakeControlScore = Math.max(
    15,
    Math.min(100, Math.round(100 - unresolvedMistakes * 3.2))
  );

  // 6. Composite Readiness Score (0..100)
  const effectiveCurriculum =
    clampedCurriculum > 0
      ? clampedCurriculum
      : Math.min(75, Math.round(weightedRecentAvgPct * 0.85));

  const rawReadiness =
    weightedRecentAvgPct * 0.52 +
    consistencyPct * 0.2 +
    effectiveCurriculum * 0.14 +
    mistakeControlScore * 0.14;

  // Dampen slightly if student has only taken 1 or 2 exams
  const sampleConfidenceFactor =
    validAttemptCount === 1 ? 0.86 : validAttemptCount === 2 ? 0.94 : 1;

  const readinessScore = Math.max(
    5,
    Math.min(99, Math.round(rawReadiness * sampleConfidenceFactor))
  );

  // 7. Calibrated RNP Pass Probability (12/20 = 60% threshold, logistic curve)
  // At weightedRecentAvgPct == 60% with decent consistency -> ~58% probability
  // At 75%+ consistent mock avg -> ~85–95% probability
  const effectiveMargin =
    weightedRecentAvgPct -
    RNP_PASS_THRESHOLD_PCT +
    (consistencyPct - 50) * 0.12 -
    Math.min(12, unresolvedMistakes * 0.45) +
    Math.min(5, Math.max(-5, trendDelta * 0.25));

  const rawProb = 1 / (1 + Math.exp(-0.115 * effectiveMargin));
  const passProbability = Math.max(
    5,
    Math.min(98, Math.round(rawProb * 100 * (validAttemptCount === 1 ? 0.9 : 1)))
  );

  const predictedScoreOutOf20 = Math.max(
    1,
    Math.min(20, Math.round((weightedRecentAvgPct / 100) * 20))
  );

  let tier: ReadinessTier = "not_ready";
  if (readinessScore >= 78 && weightedRecentAvgPct >= 68 && validAttemptCount >= 2) {
    tier = "exam_ready";
  } else if (readinessScore >= 62 && weightedRecentAvgPct >= 55) {
    tier = "nearly_ready";
  } else if (readinessScore >= 40) {
    tier = "building";
  }

  const tierLabel =
    tier === "exam_ready"
      ? loc("Witeguye Ikizamini", "Prêt pour l'examen", "Exam Ready")
      : tier === "nearly_ready"
      ? loc("Ugeze Hafi", "Presque prêt", "Nearly Ready")
      : tier === "building"
      ? loc("Urimo Kwiyubaka", "En progression", "Building Momentum")
      : loc("Uracyakeneye Imyitozo", "Préparation requise", "Needs Practice");

  const tierSummary =
    tier === "exam_ready"
      ? loc(
          `Amanota yawe aheruka ari hejuru y'igipimo cya RNP (12/20). Komeza gusubiramo ibyapa bike bisigaye.`,
          `Vos scores dépassent le seuil RNP (12/20) avec constance. Maintenez votre rythme.`,
          `Your recent scores consistently beat the RNP 12/20 benchmark. Keep sharpening edge cases.`
        )
      : tier === "nearly_ready"
      ? loc(
          `Ugeze hafi yo gutsinda!akosora ibibazo bike byakugoye ubone amanota arenze 75%.`,
          `Vous approchez du niveau requis ! Corrigez vos erreurs ciblées pour sécuriser ≥75%.`,
          `Close to exam-ready! Clearing your missed questions can push you safely above 75%.`
        )
      : tier === "building"
      ? loc(
          `Ufite intambwe nziza. Kora ibizamini byinshi by'imyitozo kandi wige ibyapa byo ku muhanda.`,
          `Bonne progression. Multipliez les examens blancs et révisez les panneaux routiers.`,
          `Steady start. Complete more mock exams and review Road Signs flashcards to cross 60%.`
        )
      : loc(
          `Banza usome amasomo y'amategeko y'umuhanda kandi ukore imyitozo y'ibibazo byakugoye.`,
          `Commencez par revoir les leçons et votre banque d'erreurs avant de retenter l'examen.`,
          `Focus on foundational lessons and Mistake Bank drills before taking official-style mocks.`
        );

  let nextAction: string;
  if (unresolvedMistakes >= 5) {
    nextAction = loc(
      `Subiramo ibibazo ${unresolvedMistakes} byakugoye kugira ngo wongere amahirwe yawe.`,
      `Révisez vos ${unresolvedMistakes} erreurs actives pour augmenter votre score.`,
      `Drill your ${unresolvedMistakes} active missed questions to unlock quick score gains.`
    );
  } else if (clampedCurriculum < 50) {
    nextAction = loc(
      "Reka wige amasomo n'ibyapa nibura bigere kuri 50%.",
      "Complétez au moins 50% des leçons et panneaux de signalisation.",
      "Raise your lesson & road-sign coverage above 50%."
    );
  } else if (validAttemptCount < 3) {
    nextAction = loc(
      `Kora ibindi bizamini ${3 - validAttemptCount} kugira ngo ibarura rinoze neza.`,
      `Passez encore ${3 - validAttemptCount} examen(s) blanc(s) pour confirmer votre niveau.`,
      `Take ${3 - validAttemptCount} more mock exam(s) to lock in your readiness confidence.`
    );
  } else if (weightedRecentAvgPct < 70) {
    nextAction = loc(
      "Intego: Gira nibura 14/20 (70%) mu bizamini bibiri bikurikirana.",
      "Objectif : obtenir au moins 14/20 (70%) sur deux examens consécutifs.",
      "Target 14/20 (70%+) across two consecutive mock exams for a safe RNP margin."
    );
  } else {
    nextAction = loc(
      "Kora ikizamini cy'umwitozo kimwe ku munsi kugira ngo ugumane umuvuduko.",
      "Maintenez 1 examen blanc par jour pour rester au top jusqu'au jour J.",
      "Keep sharp with 1 timed mock exam and a quick Road Signs flashcard sweep."
    );
  }

  return {
    readinessScore,
    passProbability,
    predictedScoreOutOf20,
    tier,
    tierLabel,
    tierSummary,
    nextAction,
    validAttemptCount,
    weightedRecentAvgPct,
    bestScorePct,
    passRatePct,
    consistencyPct,
    curriculumPct: clampedCurriculum,
    unresolvedMistakes,
    avgMinutesPerExam,
    trendDelta,
    rnpPassingThresholdPct: RNP_PASS_THRESHOLD_PCT,
    factors: [
      {
        key: "accuracy",
        label: loc("Amanota Aheruka", "Précision récente", "Weighted Mock Score"),
        valueLabel: `${weightedRecentAvgPct}% (${predictedScoreOutOf20}/20)`,
        scorePct: weightedRecentAvgPct,
      },
      {
        key: "consistency",
        label: loc("Ubudahwema", "Régularité", "Consistency & Pass Rate"),
        valueLabel: `${passRatePct}% ${loc("byatsinzwe", "réussis", "passed")}`,
        scorePct: consistencyPct,
      },
      {
        key: "curriculum",
        label: loc("Amasomo & Ibyapa", "Cours & Panneaux", "Lessons & Road Signs"),
        valueLabel: `${effectiveCurriculum}%`,
        scorePct: effectiveCurriculum,
      },
      {
        key: "mistakes",
        label: loc("Ibyakugoye", "Banque d'erreurs", "Mistake Bank Control"),
        valueLabel:
          unresolvedMistakes === 0
            ? loc("Byose byakemutse", "Tout maîtrisé", "All clear")
            : `${unresolvedMistakes} ${loc("bisigaye", "actives", "open")}`,
        scorePct: mistakeControlScore,
      },
    ],
  };
}
