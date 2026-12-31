"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Settings,
  ArrowRight,
  Play,
  CheckCircle2,
  Trophy,
  Users,
  FileText,
  GraduationCap,
  Clock,
  Target,
  Award,
  TrendingUp,
  ShieldCheck,
  Sun,
  SunMedium,
  Moon,
  ChevronRight,
  RotateCcw,
  AlertCircle,
  Check,
  X,
  Loader2,
  Flame,
  UserCheck,
  Compass,
  BarChart3,
  Phone,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth-context";
import { isPromptInCooldown, setPromptCooldown } from "@/lib/skip-cooldown";
import { useLanguage } from "@/lib/language-context";
import { useBrandingConfig } from "@/lib/branding-config";
import { useNavigationVisibility } from "@/hooks/use-navigation-visibility";
import {
  getDashboardData,
  type ContinueLearningData,
  type DashboardStats,
} from "@/app/dashboard/actions/course";
import { isStandaloneExamEnabled } from "@/lib/supabase/queries";
import { getCachedServicesConfig } from "@/lib/feature-flags";
import { createClient } from "@/lib/supabase/client";
import { HomeViewSkeleton } from "@/components/skeletons";
import { studentCache } from "@/lib/student-cache";
import { getBrowserExamAttemptsAsync } from "@/lib/browser-exam-history";
import {
  getExamLanguageBadgeMeta,
  getExamResultLanguageName,
  resolveExplicitExamLanguage,
} from "@/lib/exam-settings";
import { formatDistanceToNow } from "date-fns";
import type { UserProfile } from "@/lib/database.types";
import { VerifyIdModal } from "@/components/verify-id-modal";
import { StudentPhoneModal } from "@/components/student-phone-modal";
import { SetPasswordModal } from "@/components/set-password-modal";
import { checkAndDispatchPasswordReminder } from "@/lib/password-reminder-service";
import { usePendingFriendRequests } from "@/hooks/usePendingFriendRequests";

interface HomeViewProps {
  navigate: (view: string, params?: Record<string, string>) => void;
}

interface FullExamAttempt {
  id: string;
  category_id?: string;
  category_name?: string;
  exam_language?: string | null;
  score?: number;
  correct_answers?: number;
  total_questions?: number;
  score_percentage?: number;
  duration_seconds?: number;
  status?: string;
  created_at?: string;
  started_at?: string;
  completed_at?: string;
  is_passed?: boolean;
  passed?: boolean;
  answers?: any[];
  exam_type?: string;
  submission_reason?: string;
}

function normalizeHomeAttempts(list: FullExamAttempt[]): FullExamAttempt[] {
  return (list || []).map((att) => {
    const isMod =
      att.exam_type === "module" ||
      att.exam_type === "midterm" ||
      att.exam_type === "final";
    if (isMod) {
      const explicitModLang = resolveExplicitExamLanguage({
        exam_language: att.exam_language,
        is_module: true,
      });
      return {
        ...att,
        exam_language: explicitModLang || null,
      };
    }
    const explicitLang = resolveExplicitExamLanguage({
      exam_language: att.exam_language,
      category_name: att.category_name,
      is_module: false,
    });
    const langName = getExamResultLanguageName({
      exam_language: att.exam_language,
      category_name: att.category_name,
      is_module: false,
    });
    return {
      ...att,
      category_name: langName,
      exam_language: explicitLang || null,
    };
  });
}

interface CategoryPerformance {
  categoryId: string;
  categoryName: string;
  attemptsCount: number;
  avgScorePercent: number;
  bestScorePercent: number;
  isWeak: boolean;
  status: "mastered" | "on_track" | "needs_focus";
}

const DRIVING_TIPS_BY_LANG: Record<string, Array<{ title: string; desc: string; category: string }>> = {
  Kinyarwanda: [
    {
      title: "Ihame ry'Amasegonda 2 yo Gukurikira",
      desc: "Siga intera ya nibura amasegonda 2 hagati yawe n'ikinyabiziga kiri imbere mu bihe bisanzwe; uyikube kabiri ibe amasegonda 4 mu mvura cyangwa igihu.",
      category: "Umutekano",
    },
    {
      title: "Uburenganzira mu Masangano Azunguruka",
      desc: "Buri gihe ha inzira ibinyabiziga byamaze kwinjira mu masangano azunguruka biturutse ibumoso bwawe keretse hari ibyapa bibitegeka ukundi.",
      category: "Uburenganzira",
    },
    {
      title: "Kureba Ahantu Hihishe",
      desc: "Buri gihe kebuka urebe ahantu hihishe mu rubavu mbere yo guhindura icyerekezo cyangwa kwinjira mu wundi murongo, uretse kureba mu ndorerwamo gusa.",
      category: "Kwitegereza",
    },
    {
      title: "Kwirinda Kunyerera ku Mazi",
      desc: "Ikinyabiziga nigitangira kunyerera ku muhanda utose, rekeraho gukanda agiselerateri buhoro utahise ukanda feri cyane.",
      category: "Kwirinda Impanuka",
    },
    {
      title: "Ahantu Abanyamaguru Bambukira",
      desc: "Gabanya umuvuduko kandi witegure guhagarara burundu igihe cyose wegereye imirongo y'abanyamaguru cyangwa hafi y'amashuri.",
      category: "Amategeko",
    },
  ],
  French: [
    {
      title: "La règle des 2 secondes",
      desc: "Maintenez au moins 2 secondes de distance avec le véhicule qui vous précède par temps normal ; doublez à 4 secondes sous la pluie ou le brouillard.",
      category: "Sécurité",
    },
    {
      title: "Priorité au rond-point",
      desc: "Cédez toujours le passage aux véhicules déjà engagés dans l'anneau venant de votre gauche, sauf indication contraire des panneaux.",
      category: "Priorité",
    },
    {
      title: "Contrôle des angles morts",
      desc: "Vérifiez toujours votre angle mort d'un coup d'œil par-dessus l'épaule avant de changer de voie ou de vous insérer, en plus des rétroviseurs.",
      category: "Observation",
    },
    {
      title: "Réaction à l'aquaplanage",
      desc: "Si votre véhicule commence à glisser sur chaussée mouillée, levez doucement le pied de l'accélérateur sans freiner brusquement.",
      category: "Maîtrise",
    },
    {
      title: "Passages piétons",
      desc: "Ralentissez et soyez prêt à vous arrêter complètement à l'approche des passages pour piétons ou des zones scolaires.",
      category: "Règlementation",
    },
  ],
  English: [
    {
      title: "The 2-Second Following Rule",
      desc: "Maintain at least a 2-second distance from the vehicle ahead in normal conditions; double it to 4 seconds during rain or low visibility.",
      category: "Safety",
    },
    {
      title: "Roundabout Priority",
      desc: "Always yield to vehicles already circulating inside the roundabout from your left unless traffic signs state otherwise.",
      category: "Priority",
    },
    {
      title: "Blind Spot Observation",
      desc: "Always physically check your shoulder blind spot before changing lanes or merging, in addition to using all three mirrors.",
      category: "Observation",
    },
    {
      title: "Hydroplaning Recovery",
      desc: "If your vehicle starts hydroplaning on wet asphalt, ease off the accelerator smoothly without slamming on the brakes.",
      category: "Hazard Control",
    },
    {
      title: "Pedestrian Crossings",
      desc: "Slow down and be prepared to stop completely whenever approaching marked zebra crossings or school zones.",
      category: "Regulations",
    },
  ],
};

interface DashboardCacheBundle {
  continueData: ContinueLearningData | null;
  stats: DashboardStats | null;
  allAttempts: FullExamAttempt[];
  standaloneExamEnabled: boolean;
  servicesPageEnabled: boolean;
  userProfile: UserProfile | null;
  battleStats: { totalBattles: number; wins: number };
  groupChallenges: any[];
}

export function HomeView({ navigate }: HomeViewProps) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { t, language: interfaceLanguage } = useLanguage();
  const { config } = useBrandingConfig();
  const { isCourseVisible, isNavItemVisible } = useNavigationVisibility(false);

  const dashCacheKey = `dashboard_bundle_v2_${interfaceLanguage || "Kinyarwanda"}`;
  const hotDash = user?.id
    ? studentCache.getHot<DashboardCacheBundle>(dashCacheKey, { tier: "private", userId: user.id })
    : null;

  const [continueData, setContinueData] = useState<ContinueLearningData | null>(hotDash?.continueData ?? null);
  const [stats, setStats] = useState<DashboardStats | null>(hotDash?.stats ?? null);
  const [allAttempts, setAllAttempts] = useState<FullExamAttempt[]>(
    normalizeHomeAttempts(hotDash?.allAttempts ?? [])
  );
  const [loadingData, setLoadingData] = useState(!hotDash);
  const [standaloneExamEnabled, setStandaloneExamEnabled] = useState<boolean>(hotDash?.standaloneExamEnabled ?? true);
  const [servicesPageEnabled, setServicesPageEnabled] = useState<boolean>(hotDash?.servicesPageEnabled ?? true);
  const [tipIndex, setTipIndex] = useState(0);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(hotDash?.userProfile ?? null);
  const [groupChallenges, setGroupChallenges] = useState<any[]>(hotDash?.groupChallenges ?? []);
  const [battleStats, setBattleStats] = useState<{ totalBattles: number; wins: number }>(
    hotDash?.battleStats ?? {
      totalBattles: 0,
      wins: 0,
    }
  );
  const [actionLoadingKey, setActionLoadingKey] = useState<string | null>(null);
  const [showVerifyIdModal, setShowVerifyIdModal] = useState(false);
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [phonePromptDismissedForever, setPhonePromptDismissedForever] = useState(false);
  const [showSetPasswordModal, setShowSetPasswordModal] = useState(false);

  useEffect(() => {
    if (!user?.id || typeof window === "undefined") return;
    setPhonePromptDismissedForever(
      localStorage.getItem(`navo_phone_prompt_never_${user.id}`) === "true" ||
        isPromptInCooldown(`navo_phone_prompt_cooldown_${user.id}`)
    );
  }, [user?.id]);
  const pendingFriendRequests = usePendingFriendRequests();
  const [now, setNow] = useState(Date.now());
  const [localLastTopic, setLocalLastTopic] = useState<{
    language?: string;
    moduleId?: string;
    moduleTitle?: string;
    lessonId?: string;
    lessonTitle?: string;
    topicId?: string;
    topicTitle?: string;
    topicIndex?: number;
    topicCount?: number;
  } | null>(null);

  const storedCourseLang =
    typeof window !== "undefined" ? localStorage.getItem("luxen_course_lang") : null;
  const userCourseLang =
    storedCourseLang && ["English", "French", "Kinyarwanda"].includes(storedCourseLang)
      ? storedCourseLang
      : userProfile?.learning_language &&
        ["English", "French", "Kinyarwanda"].includes(userProfile.learning_language)
      ? userProfile.learning_language
      : null;
  const courseBtnLabel = userCourseLang
    ? userCourseLang === "French"
      ? "Continuer en Français"
      : userCourseLang === "English"
      ? "Continue in English"
      : "Komeza mu Kinyarwanda"
    : interfaceLanguage === "French"
    ? "Commencer à apprendre"
    : interfaceLanguage === "English"
    ? "Start Learning"
    : "Tangira Kwiga";

  useEffect(() => {
    const readLocalLastTopic = () => {
      try {
        const raw =
          (userCourseLang ? localStorage.getItem(`luxen_last_topic_${userCourseLang}`) : null) ||
          localStorage.getItem("luxen_last_topic_global") ||
          (interfaceLanguage ? localStorage.getItem(`luxen_last_topic_${interfaceLanguage}`) : null);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") {
            setLocalLastTopic(parsed);
          }
        }
      } catch {}
    };

    readLocalLastTopic();
    window.addEventListener("focus", readLocalLastTopic);
    return () => window.removeEventListener("focus", readLocalLastTopic);
  }, [interfaceLanguage, userCourseLang]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchGroupChallenges = useCallback(async () => {
    try {
      const res = await fetch("/api/exam-challenges");
      if (!res.ok) return null;
      const data = await res.json();
      const list = data.challenges || [];
      setGroupChallenges(list);
      return list as any[];
    } catch {
      return null;
    }
  }, []);

  const handleRespondToInvitation = async (challengeId: string, categoryId: string, accept: boolean) => {
    const actionKey = `${challengeId}-${accept ? "join" : "deny"}`;
    setActionLoadingKey(actionKey);
    try {
      const endpoint = accept ? `/api/exam-challenges/${challengeId}/join` : `/api/exam-challenges/${challengeId}/deny`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(
          data.error ||
            (interfaceLanguage === "French"
              ? "Impossible de répondre à l'invitation"
              : interfaceLanguage === "English"
              ? "Failed to respond to invitation"
              : "Ntibyakunze gusubiza ubutumire")
        );
        return;
      }
      if (accept) {
        toast.success(t("invitationAccepted") || "Invitation accepted! Joining exam room.");
        navigate("exam", { challenge_id: challengeId, category_id: categoryId, from: "dashboard" });
      } else {
        toast.info(t("invitationDeclined") || "Invitation declined.");
        fetchGroupChallenges();
      }
    } catch (err) {
      console.error(err);
      toast.error(
        interfaceLanguage === "French"
          ? "Impossible de répondre à l'invitation"
          : interfaceLanguage === "English"
          ? "Failed to respond to invitation"
          : "Ntibyakunze gusubiza ubutumire"
      );
    } finally {
      setActionLoadingKey(null);
    }
  };

  const handleCancelChallenge = async (challengeId: string) => {
    const actionKey = `${challengeId}-cancel`;
    setActionLoadingKey(actionKey);
    try {
      const res = await fetch(`/api/exam-challenges/${challengeId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        toast.success(t("examCancelledSuccess") || "Exam cancelled successfully.");
        await fetchGroupChallenges();
      } else {
        const data = await res.json();
        toast.error(
          data.error ||
            (interfaceLanguage === "French"
              ? "Impossible d'annuler le défi d'examen"
              : interfaceLanguage === "English"
              ? "Failed to cancel exam challenge"
              : "Ntibyakunze guhagarika ikizamini cy'itsinda")
        );
      }
    } catch (err) {
      console.error(err);
      toast.error(
        interfaceLanguage === "French"
          ? "Impossible d'annuler le défi d'examen"
          : interfaceLanguage === "English"
          ? "Failed to cancel exam challenge"
          : "Ntibyakunze guhagarika ikizamini cy'itsinda"
      );
    } finally {
      setActionLoadingKey(null);
    }
  };

  const handleLeaveChallenge = async (challengeId: string) => {
    const actionKey = `${challengeId}-leave`;
    setActionLoadingKey(actionKey);
    try {
      const res = await fetch(`/api/exam-challenges/${challengeId}/deny`, {
        method: "POST",
      });
      if (res.ok) {
        toast.success(t("examLeftSuccess") || "You left the exam room.");
        await fetchGroupChallenges();
      } else {
        const data = await res.json();
        toast.error(
          data.error ||
            (interfaceLanguage === "French"
              ? "Impossible de quitter la salle d'examen"
              : interfaceLanguage === "English"
              ? "Failed to leave exam room"
              : "Ntibyakunze gusohoka mu cyumba cy'ikizamini")
        );
      }
    } catch (err) {
      console.error(err);
      toast.error(
        interfaceLanguage === "French"
          ? "Impossible de quitter la salle d'examen"
          : interfaceLanguage === "English"
          ? "Failed to leave exam room"
          : "Ntibyakunze gusohoka mu cyumba cy'ikizamini"
      );
    } finally {
      setActionLoadingKey(null);
    }
  };

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      fetchGroupChallenges();
      const supabase = createClient();

      // Fetch user profile (explicit columns)
      const fetchProfile = async () => {
        try {
          const { data } = await supabase
            .from("user_profiles")
            .select("id, full_name, first_name, last_name, username, email, role, avatar_url, national_id, id_verified, learning_language, phone_number, birthdate, gender, nationality, last_seen")
            .eq("id", user.id)
            .maybeSingle();
          return data;
        } catch {
          return null;
        }
      };

      // Fetch recent exam attempts (summary columns only — excludes large answers JSONB blobs)
      const fetchAttempts = async () => {
        try {
          // Fetch from standard mock / category exam_attempts
          const examPromise = supabase
            .from("exam_attempts")
            .select("id, user_id, category_id, category_name, exam_language, total_questions, correct_answers, score_percentage, duration_seconds, status, started_at, completed_at, created_at, hidden_from_user, submission_reason")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(50);

          // Fetch from module / curriculum course exam_attempts
          const modulePromise = supabase
            .from("module_exam_attempts")
            .select("id, user_id, module_id, module_title, exam_type, total_questions, correct_answers, score_percentage, passed, duration_seconds, status, started_at, completed_at, created_at, submission_reason")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(50);

          const [examRes, moduleRes] = await Promise.allSettled([examPromise, modulePromise]);

          const standardAttempts: FullExamAttempt[] =
            examRes.status === "fulfilled" && examRes.value.data
              ? examRes.value.data
                  .filter((att: any) => att.hidden_from_user !== true)
                  .map((att: any) => {
                  let correct = att.correct_answers;
                  let scorePct = att.score_percentage;
                  const total = att.total_questions || 20;

                  // If correct answers not set but answers array has entries
                  if ((correct === null || correct === undefined || correct === 0) && Array.isArray(att.answers) && att.answers.length > 0) {
                    const count = att.answers.filter((a: any) => a.is_correct).length;
                    if (count > 0) {
                      correct = count;
                    }
                  }

                  if (scorePct === null || scorePct === undefined) {
                    scorePct = correct !== null && correct !== undefined ? Math.round((correct / total) * 100) : 0;
                  } else if ((correct === null || correct === undefined || correct === 0) && scorePct > 0) {
                    correct = Math.round((scorePct / 100) * total);
                  }

                  const isPassed = scorePct >= 50;

                  const explicitLang = resolveExplicitExamLanguage({
                    exam_language: att.exam_language,
                    category_name: att.category_name,
                    is_module: false,
                  });
                  const resolvedLangName = getExamResultLanguageName({
                    exam_language: att.exam_language,
                    category_name: att.category_name,
                    is_module: false,
                  });

                  return {
                    id: att.id,
                    category_id: att.category_id,
                    category_name: resolvedLangName,
                    exam_language: explicitLang || null,
                    total_questions: total,
                    correct_answers: correct ?? 0,
                    score_percentage: scorePct ?? 0,
                    duration_seconds: att.duration_seconds || 0,
                    status: att.status || "completed",
                    started_at: att.started_at,
                    completed_at: att.completed_at || att.created_at || att.started_at,
                    created_at: att.created_at,
                    is_passed: isPassed,
                    answers: att.answers,
                    submission_reason: att.submission_reason,
                    exam_type: "mock",
                  };
                })
              : [];

          const moduleAttempts: FullExamAttempt[] =
            moduleRes.status === "fulfilled" && moduleRes.value.data
              ? moduleRes.value.data.map((att: any) => {
                  let correct = att.correct_answers;
                  let scorePct = att.score_percentage;
                  const total = att.total_questions || 20;

                  if ((correct === null || correct === undefined || correct === 0) && Array.isArray(att.answers) && att.answers.length > 0) {
                    const count = att.answers.filter((a: any) => a.is_correct).length;
                    if (count > 0) {
                      correct = count;
                    }
                  }

                  if (scorePct === null || scorePct === undefined) {
                    scorePct = correct !== null && correct !== undefined ? Math.round((correct / total) * 100) : 0;
                  } else if ((correct === null || correct === undefined || correct === 0) && scorePct > 0) {
                    correct = Math.round((scorePct / 100) * total);
                  }

                  const examTypeLabel =
                    att.exam_type === "final"
                      ? interfaceLanguage === "French"
                        ? "Examen Final Complet"
                        : interfaceLanguage === "English"
                        ? "Final Comprehensive Exam"
                        : "Ikizamini Gisoza Cyuzuye"
                      : att.exam_type === "midterm"
                      ? interfaceLanguage === "French"
                        ? "Examen Intermédiaire"
                        : interfaceLanguage === "English"
                        ? "Midterm Exam"
                        : "Ikizamini cyo Hagati"
                      : att.module_title
                      ? `${att.module_title} (${
                          interfaceLanguage === "French"
                            ? "Examen du module"
                            : interfaceLanguage === "English"
                            ? "Module Exam"
                            : "Ikizamini cy'isomo"
                        })`
                      : interfaceLanguage === "French"
                      ? "Examen du module"
                      : interfaceLanguage === "English"
                      ? "Module Exam"
                      : "Ikizamini cy'isomo";

                  const explicitModuleLang = resolveExplicitExamLanguage({
                    exam_language: att.exam_language,
                    language: att.language,
                    is_module: true,
                  });

                  return {
                    id: att.id,
                    category_id: att.module_id || "module",
                    category_name: examTypeLabel,
                    exam_language: explicitModuleLang || null,
                    total_questions: total,
                    correct_answers: correct ?? 0,
                    score_percentage: scorePct ?? 0,
                    duration_seconds: att.duration_seconds || 0,
                    status: att.status || "completed",
                    started_at: att.started_at,
                    completed_at: att.completed_at || att.created_at || att.started_at,
                    created_at: att.created_at,
                    passed: att.passed,
                    is_passed: att.passed !== undefined ? att.passed : scorePct >= 60,
                    answers: att.answers,
                    exam_type: att.exam_type || "module",
                  };
                })
              : [];

          const browserRaw = await getBrowserExamAttemptsAsync(user.id).catch(() => []);
          const browserMapped: FullExamAttempt[] = (browserRaw || []).map((att) => {
            const pct = att.score_percentage ?? 0;
            const isMod = Boolean(att.is_module);
            const explicitLang = resolveExplicitExamLanguage({
              exam_language: att.exam_language,
              category_name: att.category_name,
              is_module: isMod,
            });
            const resolvedLangName = isMod
              ? att.category_name
              : getExamResultLanguageName({
                  exam_language: att.exam_language,
                  category_name: att.category_name,
                  is_module: isMod,
                });
            return {
              id: att.id,
              category_id: att.category_id,
              category_name: resolvedLangName,
              exam_language: explicitLang || null,
              total_questions: att.total_questions || 20,
              correct_answers: att.correct_answers ?? 0,
              score_percentage: pct,
              duration_seconds: att.duration_seconds || 0,
              status: att.status || "completed",
              started_at: att.started_at,
              completed_at: att.completed_at || att.created_at || att.started_at,
              created_at: att.created_at,
              passed: att.passed,
              is_passed: att.passed !== undefined ? att.passed : pct >= (isMod ? 60 : 50),
              answers: att.answers,
              submission_reason: att.submission_reason || undefined,
              exam_type: isMod ? (att.exam_type || "module") : "mock",
            };
          });

          const dedupedById = new Map<string, FullExamAttempt>();
          for (const item of [...browserMapped, ...standardAttempts, ...moduleAttempts]) {
            if (!dedupedById.has(item.id)) {
              dedupedById.set(item.id, item);
            }
          }

          // Combine and sort by date descending (most recent first)
          const all = Array.from(dedupedById.values()).sort((a, b) => {
            const dateA = new Date(a.completed_at || a.created_at || a.started_at || 0).getTime();
            const dateB = new Date(b.completed_at || b.created_at || b.started_at || 0).getTime();
            return dateB - dateA;
          });

          return all;
        } catch (err) {
          console.error("Failed to fetch user exam attempts:", err);
          return [];
        }
      };

      // Fetch group battle stats (exclude solo attempts where only 1 person attempted)
      const fetchBattleStats = async () => {
        try {
          const { data } = await supabase
            .from("exam_challenge_participants")
            .select("id, challenge_id, status, exam_attempt_id")
            .eq("user_id", user.id);
          if (!data || data.length === 0) return { totalBattles: 0, wins: 0 };

          const challengeIds = data.map((p) => p.challenge_id).filter(Boolean);
          const { data: allParts } = await supabase
            .from("exam_challenge_participants")
            .select("challenge_id, status, exam_attempt_id")
            .in("challenge_id", challengeIds);

          const attemptCounts = new Map<string, number>();
          (allParts || []).forEach((p: any) => {
            if (p.status === "completed" || p.status === "in_progress" || Boolean(p.exam_attempt_id)) {
              attemptCounts.set(p.challenge_id, (attemptCounts.get(p.challenge_id) || 0) + 1);
            }
          });

          const realGroupBattles = data.filter((p) => (attemptCounts.get(p.challenge_id) || 0) > 1);
          return { totalBattles: realGroupBattles.length, wins: 0 };
        } catch {
          return { totalBattles: 0, wins: 0 };
        }
      };

      const [
        challengesList,
        dashResult,
        attemptsData,
        examEnabledResult,
        servicesConfigResult,
        profileData,
        battlesData,
      ] = await Promise.allSettled([
        fetchGroupChallenges(),
        Promise.race([
          getDashboardData(userCourseLang || interfaceLanguage),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("Dashboard timeout")), 5000)
          ),
        ]),
        fetchAttempts(),
        isStandaloneExamEnabled().catch(() => true),
        getCachedServicesConfig().catch(() => ({ pageEnabled: true, services: {} })),
        fetchProfile(),
        fetchBattleStats(),
      ]);

      const existingBundle = studentCache.getHot<DashboardCacheBundle>(dashCacheKey, {
        tier: "private",
        userId: user.id,
      });

      let nextContinue = existingBundle?.continueData ?? null;
      let nextStats = existingBundle?.stats ?? null;
      let nextAttempts = normalizeHomeAttempts(existingBundle?.allAttempts ?? []);
      let nextStandalone = existingBundle?.standaloneExamEnabled ?? true;
      let nextServicesEnabled = existingBundle?.servicesPageEnabled ?? true;
      let nextProfile = existingBundle?.userProfile ?? null;
      let nextBattles = existingBundle?.battleStats ?? { totalBattles: 0, wins: 0 };
      let nextChallenges = existingBundle?.groupChallenges ?? [];

      if (challengesList.status === "fulfilled" && Array.isArray(challengesList.value)) {
        nextChallenges = challengesList.value;
      }
      if (dashResult.status === "fulfilled" && dashResult.value) {
        nextContinue = dashResult.value.continueLearning;
        nextStats = dashResult.value.stats;
        setContinueData(nextContinue);
        setStats(nextStats);
      }
      if (attemptsData.status === "fulfilled") {
        nextAttempts = attemptsData.value as unknown as FullExamAttempt[];
        setAllAttempts(nextAttempts);
      }
      if (examEnabledResult.status === "fulfilled") {
        nextStandalone = examEnabledResult.value;
        setStandaloneExamEnabled(nextStandalone);
      }
      if (servicesConfigResult.status === "fulfilled") {
        nextServicesEnabled = servicesConfigResult.value.pageEnabled;
        setServicesPageEnabled(nextServicesEnabled);
      }
      if (profileData.status === "fulfilled" && profileData.value) {
        const prof = profileData.value as unknown as UserProfile;
        nextProfile = prof;
        setUserProfile(prof);

        // Check if hash requests set password modal
        const isHashTriggered = typeof window !== "undefined" && window.location.hash === "#set-password";
        const pwdInCooldown =
          typeof window !== "undefined" && isPromptInCooldown(`luxen_pwd_skipped_cooldown_${user.id}`);

        if (prof?.national_id && !prof?.has_custom_password) {
          if (isHashTriggered || !pwdInCooldown) {
            setShowSetPasswordModal(true);
          }
          // Dispatch 2x/week background reminder notification
          void checkAndDispatchPasswordReminder(user, prof);
        }
      }
      if (battlesData.status === "fulfilled") {
        nextBattles = battlesData.value;
        setBattleStats(nextBattles);
      }

      if (nextStats) {
        void studentCache.write<DashboardCacheBundle>(
          dashCacheKey,
          {
            continueData: nextContinue,
            stats: nextStats,
            allAttempts: nextAttempts,
            standaloneExamEnabled: nextStandalone,
            servicesPageEnabled: nextServicesEnabled,
            userProfile: nextProfile,
            battleStats: nextBattles,
            groupChallenges: nextChallenges,
          },
          { tier: "private", userId: user.id, category: "dashboard" }
        );
      }
    } catch (err) {
      console.error("Failed to load student dashboard data:", err);
    } finally {
      setLoadingData(false);
    }
  }, [user, interfaceLanguage, userCourseLang, dashCacheKey, fetchGroupChallenges]);

  useEffect(() => {
    if (authLoading || !user) return;
    let mounted = true;

    if (typeof window !== "undefined") {
      setPhonePromptDismissedForever(
        localStorage.getItem(`navo_phone_prompt_never_${user.id}`) === "true" ||
          isPromptInCooldown(`navo_phone_prompt_cooldown_${user.id}`)
      );
    }

    const hydrateAndSync = async () => {
      const persisted = await studentCache.read<DashboardCacheBundle>(dashCacheKey, {
        tier: "private",
        userId: user.id,
        maxAgeMs: 5 * 60 * 1000,
      });

      if (mounted && persisted?.data) {
        const d = persisted.data;
        setContinueData(d.continueData);
        setStats(d.stats);
        setAllAttempts(normalizeHomeAttempts(d.allAttempts || []));
        setStandaloneExamEnabled(d.standaloneExamEnabled ?? true);
        setServicesPageEnabled(d.servicesPageEnabled ?? true);
        if (d.userProfile) setUserProfile(d.userProfile);
        if (d.battleStats) setBattleStats(d.battleStats);
        if (Array.isArray(d.groupChallenges)) setGroupChallenges(d.groupChallenges);
        setLoadingData(false);
      }

      if (mounted) {
        void loadData();
      }
    };

    void hydrateAndSync();

    const handleCacheInvalidated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (
        detail?.scope === "dashboard" ||
        detail?.scope === "exam_history" ||
        detail?.scope === "course_progress"
      ) {
        void loadData();
      }
    };

    const handlePhoneUpdated = (e: Event) => {
      const nextPhone = (e as CustomEvent<{ phoneNumber?: string }>)?.detail?.phoneNumber;
      if (nextPhone) {
        setUserProfile((prev) => (prev ? { ...prev, phone_number: nextPhone } : prev));
      }
    };

    window.addEventListener("navo-cache-invalidated", handleCacheInvalidated);
    window.addEventListener("navo-phone-updated", handlePhoneUpdated);
    return () => {
      mounted = false;
      window.removeEventListener("navo-cache-invalidated", handleCacheInvalidated);
      window.removeEventListener("navo-phone-updated", handlePhoneUpdated);
    };
  }, [authLoading, user, dashCacheKey, loadData]);

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return { text: t("goodMorning") || "Good morning", icon: Sun };
    if (hour < 17) return { text: t("goodAfternoon") || "Good afternoon", icon: SunMedium };
    return { text: t("goodEvening") || "Good evening", icon: Moon };
  }, [t]);

  const getDisplayName = useCallback(() => {
    if (userProfile?.full_name) return userProfile.full_name;
    const meta = user?.user_metadata;
    if (meta?.full_name) return meta.full_name;
    if (meta?.first_name && meta?.last_name) return `${meta.first_name} ${meta.last_name}`;
    if (meta?.username) return meta.username;
    return user?.email?.split("@")[0] || t("student") || "Student";
  }, [userProfile, user, t]);

  const displayAvatar = userProfile?.avatar_url || user?.user_metadata?.avatar_url || user?.user_metadata?.google_avatar_url || user?.user_metadata?.picture;

  const getInitials = useCallback(() => {
    const name = getDisplayName();
    return name
      .split(" ")
      .map((n: string) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  }, [getDisplayName]);

  // Profile completeness calculation
  const profileCompleteness = useMemo(() => {
    let score = 25; // Has email/account
    if (userProfile?.full_name || user?.user_metadata?.full_name) score += 25;
    if (displayAvatar) score += 20;
    if (userProfile?.birthdate || userProfile?.nationality) score += 15;
    if (userProfile?.national_id) score += 15;
    return Math.min(100, score);
  }, [userProfile, user, displayAvatar]);

  // Exam analytics from real attempts
  const examStats = useMemo(() => {
    // Filter out empty in-progress drafts if user has actual attempts
    const validAttempts = allAttempts.filter(
      (a) => (a.status !== "abandoned" && a.status !== "in_progress") || (a.correct_answers !== undefined && a.correct_answers > 0) || (a.score_percentage !== undefined && a.score_percentage > 0)
    );
    const attemptsToUse = validAttempts.length > 0 ? validAttempts : allAttempts;
    const total = attemptsToUse.length;
    if (total === 0) {
      return {
        total: 0,
        passed: 0,
        passRate: 0,
        avgScore: 0,
        bestScore: 0,
        totalStudySeconds: 0,
        avgDurationSeconds: 0,
      };
    }

    let passedCount = 0;
    let sumScorePct = 0;
    let bestScorePct = 0;
    let totalSeconds = 0;

    for (const att of attemptsToUse) {
      const qCount = att.total_questions || 20;
      let score = att.correct_answers ?? att.score ?? 0;
      let pct = att.score_percentage;
      if (pct === undefined || pct === null) {
        pct = Math.round((score / qCount) * 100);
      } else if (score === 0 && pct > 0) {
        score = Math.round((pct / 100) * qCount);
      }
      const isPassed = att.is_passed ?? att.passed ?? (pct >= 60);

      if (isPassed) passedCount++;
      sumScorePct += pct;
      if (pct > bestScorePct) bestScorePct = pct;
      totalSeconds += att.duration_seconds || 0;
    }

    const avgScore = Math.round(sumScorePct / total);
    const passRate = Math.round((passedCount / total) * 100);
    const avgDurationSeconds = Math.round(totalSeconds / total);

    return {
      total,
      passed: passedCount,
      passRate,
      avgScore,
      bestScore: bestScorePct,
      totalStudySeconds: totalSeconds,
      avgDurationSeconds,
    };
  }, [allAttempts]);

  // Total formatted study time
  const formattedStudyTime = useMemo(() => {
    const totalSecs = examStats.totalStudySeconds;
    if (totalSecs === 0) return "0 min";
    const hours = Math.floor(totalSecs / 3600);
    const minutes = Math.floor((totalSecs % 3600) / 60);
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes} min`;
  }, [examStats.totalStudySeconds]);

  // Average time per exam
  const formattedAvgDuration = useMemo(() => {
    const secs = examStats.avgDurationSeconds;
    if (secs === 0) return "—";
    const mins = Math.floor(secs / 60);
    const remainingSecs = secs % 60;
    return `${mins}m ${remainingSecs}s`;
  }, [examStats.avgDurationSeconds]);

  // Activity Streak calculation
  const streakDays = useMemo(() => {
    if (allAttempts.length === 0) return 0;
    const uniqueDates = Array.from(
      new Set(
        allAttempts
          .map((a) => {
            const dateStr = a.completed_at || a.created_at || a.started_at;
            return dateStr ? new Date(dateStr).toDateString() : null;
          })
          .filter(Boolean)
      )
    ).sort((a: any, b: any) => new Date(b).getTime() - new Date(a).getTime());

    if (uniqueDates.length === 0) return 0;

    let streak = 1;
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();

    const lastActive = uniqueDates[0];
    if (lastActive !== today && lastActive !== yesterday) {
      return 0;
    }

    for (let i = 0; i < uniqueDates.length - 1; i++) {
      const curr = new Date(uniqueDates[i] as string).getTime();
      const next = new Date(uniqueDates[i + 1] as string).getTime();
      const diffDays = Math.round((curr - next) / 86400000);
      if (diffDays === 1) {
        streak++;
      } else {
        break;
      }
    }
    return streak;
  }, [allAttempts]);

  // Category breakdown & Weakness detection
  const categoryPerformances = useMemo<CategoryPerformance[]>(() => {
    if (allAttempts.length === 0) return [];

    const map = new Map<
      string,
      { categoryName: string; totalPct: number; count: number; bestPct: number }
    >();

    for (const att of allAttempts) {
      const isMod =
        att.exam_type === "module" ||
        att.exam_type === "midterm" ||
        att.exam_type === "final";
      const catName = isMod
        ? att.category_name || t("moduleExam") || "Module Exam"
        : getExamResultLanguageName({
            exam_language: att.exam_language,
            category_name: att.category_name,
            is_module: false,
          });
      const catId = isMod ? att.category_id || `mod:${catName}` : `lang:${catName}`;
      const qCount = att.total_questions || 20;
      let score = att.correct_answers ?? att.score ?? 0;
      let pct = att.score_percentage;
      if (pct === undefined || pct === null) {
        pct = Math.round((score / qCount) * 100);
      } else if (score === 0 && pct > 0) {
        score = Math.round((pct / 100) * qCount);
      }

      const existing = map.get(catId) || {
        categoryName: catName,
        totalPct: 0,
        count: 0,
        bestPct: 0,
      };

      existing.totalPct += pct;
      existing.count += 1;
      if (pct > existing.bestPct) existing.bestPct = pct;
      map.set(catId, existing);
    }

    const list: CategoryPerformance[] = [];
    map.forEach((val, key) => {
      const avg = Math.round(val.totalPct / val.count);
      let status: "mastered" | "on_track" | "needs_focus" = "needs_focus";
      if (avg >= 80 && val.count >= 2) status = "mastered";
      else if (avg >= 60) status = "on_track";

      list.push({
        categoryId: key,
        categoryName: val.categoryName,
        attemptsCount: val.count,
        avgScorePercent: avg,
        bestScorePercent: val.bestPct,
        isWeak: avg < 70,
        status,
      });
    });

    return list.sort((a, b) => b.attemptsCount - a.attemptsCount);
  }, [allAttempts, t]);

  // Weakest category needing practice
  const weakestCategory = useMemo(() => {
    const weakList = categoryPerformances.filter((c) => c.isWeak);
    if (weakList.length === 0) return null;
    return weakList.sort((a, b) => a.avgScorePercent - b.avgScorePercent)[0];
  }, [categoryPerformances]);

  // Overall Theory Readiness score computation
  const readinessScore = useMemo(() => {
    const lessonProgress = stats?.progressPercent || 0;
    const examScoreAvg = examStats.avgScore || 0;

    if (examStats.total === 0) {
      return Math.min(100, Math.round(lessonProgress * 0.85));
    }
    return Math.min(100, Math.round(lessonProgress * 0.4 + examScoreAvg * 0.6));
  }, [stats, examStats]);

  const activeGroupChallenges = useMemo(() => {
    if (!user) return [];
    return groupChallenges.filter((c) => {
      if (!c.created_at) return false;
      if (c.status === "cancelled" || c.status === "completed") return false;

      const age = now - new Date(c.created_at).getTime();
      const isCreator = c.creator_id === user.id;
      const myParticipation = c.participants?.find((p: any) => p.user_id === user.id);
      if (!isCreator && !myParticipation) return false;

      if (
        myParticipation?.status === "abandoned" ||
        myParticipation?.status === "declined" ||
        myParticipation?.status === "rejected" ||
        myParticipation?.status === "completed" ||
        Boolean(myParticipation?.exam_attempt_id)
      ) {
        return false;
      }

      if (c.status === "pending") {
        if (isCreator) return age <= 60 * 1000;
        if (myParticipation?.status === "pending") return age <= 30 * 1000;
        if (myParticipation?.status === "joined" || myParticipation?.status === "ready") return age <= 60 * 1000;
        return false;
      }

      if (c.status === "active") {
        return age <= 30 * 60 * 1000;
      }

      return false;
    });
  }, [groupChallenges, user, now]);

  const hasCourses = isCourseVisible && (stats?.totalLessons ?? 0) > 0;
  const progressPercent = stats?.progressPercent ?? 0;

  const activeDrivingTips = DRIVING_TIPS_BY_LANG[interfaceLanguage] || DRIVING_TIPS_BY_LANG.Kinyarwanda;

  const handleNextTip = () => {
    setTipIndex((prev) => (prev + 1) % activeDrivingTips.length);
  };

  if (authLoading || (loadingData && !stats)) {
    return <HomeViewSkeleton />;
  }

  const GreetingIcon = greeting.icon;

  return (
    <div className="w-full max-w-6xl mx-auto space-y-6 pb-24 px-4 sm:px-6 animate-in fade-in duration-300">
      {/* Active Group Exam Space (ONLY shown if user is invited or is the creator) */}
      {activeGroupChallenges.length > 0 && (
        <section className="space-y-3">
          {activeGroupChallenges.map((challenge) => {
            const isCreator = challenge.creator_id === user?.id;
            const myParticipation = challenge.participants?.find((p: any) => p.user_id === user?.id);
            const hasCompleted =
              myParticipation?.status === "completed" ||
              Boolean(myParticipation?.exam_attempt_id) ||
              challenge.status === "completed";
            const isPendingInvite = myParticipation?.status === "pending" && !isCreator && !hasCompleted;
            const createdAt = challenge.created_at ? new Date(challenge.created_at).getTime() : Date.now();
            const secondsLeft = Math.max(0, 30 - Math.floor((now - createdAt) / 1000));
            const isExpired = isPendingInvite && secondsLeft <= 0;

            if (isExpired) return null;

            const joinedParticipants = (challenge.participants || []).filter(
              (p: any) => p.status === "joined" || p.status === "ready" || p.status === "completed" || p.status === "in_progress"
            );

            return (
              <div
                key={challenge.id}
                className="relative overflow-hidden rounded-lg border border-primary/30 bg-primary/5 p-4 sm:p-5 animate-in fade-in slide-in-from-top-2 duration-300"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  {/* Left: Info */}
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {hasCompleted ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{t("youCompletedThisExam") || "Completed"}</span>
                          </span>
                        ) : isPendingInvite ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                            {t("groupExamInvitation") || "Exam Invitation"}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-primary">
                            {t("activeGroupExam") || "Active Group Session"}
                          </span>
                        )}

                        {isPendingInvite && (
                          <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                            · {secondsLeft}s {t("left") || "left"}
                          </span>
                        )}

                        {!hasCompleted && challenge.status === "active" && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-ping" />
                            {t("ongoing") || "In Progress"}
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm sm:text-base font-semibold tracking-tight text-foreground truncate">
                        {getExamResultLanguageName({
                          language: (challenge as any).language,
                          category_name: challenge.category_name,
                        })}
                      </h3>

                      <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                        <span>
                          {isCreator
                            ? (t("youCreatedThisExam") || "Organized by you")
                            : `${t("invitedBy") || "Organized by"}: ${challenge.creator_profile?.full_name || challenge.creator_profile?.username || "Classmate"}`}
                        </span>
                        <span>•</span>
                        <span>
                          {joinedParticipants.length} {t("joined") || "participants joined"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Actions */}
                  <div className="flex items-center gap-2 shrink-0 pt-1 sm:pt-0">
                    {hasCompleted ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          navigate("classmates/group-results", { id: challenge.id });
                        }}
                        className="h-8 rounded-md text-xs font-semibold px-3.5 hover:bg-primary/10 hover:text-primary hover:border-primary/40 transition-colors"
                      >
                        <span>{t("viewDetails") || "View Report"}</span>
                      </Button>
                    ) : isPendingInvite ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={actionLoadingKey !== null}
                          onClick={() => handleRespondToInvitation(challenge.id, challenge.category_id, false)}
                          className="h-8 rounded-md text-xs font-semibold text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive gap-1 px-3"
                        >
                          {actionLoadingKey === `${challenge.id}-deny` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <X className="h-3.5 w-3.5" />
                              <span>{t("decline") || "Decline"}</span>
                            </>
                          )}
                        </Button>

                        <Button
                          size="sm"
                          disabled={actionLoadingKey !== null}
                          onClick={() => handleRespondToInvitation(challenge.id, challenge.category_id, true)}
                          className="h-8 rounded-md text-xs font-semibold bg-primary hover:bg-primary/90 text-primary-foreground gap-1 px-3.5"
                        >
                          {actionLoadingKey === `${challenge.id}-join` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              <span>{t("acceptAndJoin") || "Accept & Enter"}</span>
                            </>
                          )}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={actionLoadingKey !== null}
                          onClick={() => (isCreator ? handleCancelChallenge(challenge.id) : handleLeaveChallenge(challenge.id))}
                          className="h-8 rounded-md text-xs font-semibold text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive gap-1 px-3"
                        >
                          {actionLoadingKey === `${challenge.id}-cancel` || actionLoadingKey === `${challenge.id}-leave` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <X className="h-3.5 w-3.5" />
                              <span>{isCreator ? t("cancelExam") : t("leaveExam")}</span>
                            </>
                          )}
                        </Button>

                        <Button
                          size="sm"
                          onClick={() => {
                            navigate("exam", {
                              challenge_id: challenge.id,
                              category_id: challenge.category_id,
                              from: "dashboard",
                            });
                          }}
                          className="h-8 rounded-md text-xs font-semibold bg-primary text-primary-foreground gap-1.5 px-3.5"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>{t("enterWaitingRoom")}</span>
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Comprehensive Student Profile Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-border/60 bg-gradient-to-br from-card via-card/90 to-muted/20 p-5 sm:p-6 shadow-sm backdrop-blur-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center gap-4 sm:gap-5 min-w-0">
            {/* Student Avatar */}
            <div className="relative">
              {displayAvatar ? (
                <div className="relative h-14 w-14 sm:h-16 sm:w-16 rounded-2xl overflow-hidden border-2 border-primary/20 shadow-sm shrink-0 bg-muted">
                  <img
                    src={displayAvatar}
                    alt={getDisplayName()}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : (
                <div className="h-14 w-14 sm:h-16 sm:w-16 rounded-2xl bg-gradient-to-br from-primary/20 to-primary/5 border-2 border-primary/30 flex items-center justify-center text-primary font-bold text-lg sm:text-xl shadow-sm shrink-0">
                  {getInitials()}
                </div>
              )}
              {streakDays > 0 && (
                <div className="absolute -bottom-1 -right-1 bg-amber-500 text-white p-1 rounded-full shadow-md border-2 border-card flex items-center justify-center">
                  <Flame className="h-3 w-3 fill-white" />
                </div>
              )}
            </div>

            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary bg-primary/10 px-2.5 py-0.5 rounded-full">
                  <GreetingIcon className="w-3.5 h-3.5" />
                  {greeting.text}
                </span>

                {streakDays > 0 && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2.5 py-0.5 rounded-full">
                    <Flame className="w-3.5 h-3.5" />
                    {streakDays} {t("studyStreak") || "Day Streak"}
                  </span>
                )}

                {userProfile?.national_id ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary-readable bg-primary/10 border border-primary/20 px-2.5 py-0.5 rounded-full">
                    <UserCheck className="w-3.5 h-3.5" />
                    {userProfile.provision_category ? `Cat ${userProfile.provision_category}` : "ID Verified"}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowVerifyIdModal(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground bg-muted/60 px-2.5 py-0.5 rounded-full transition-colors"
                  >
                    + {t("unverifiedCandidate") || "Add National ID"}
                  </button>
                )}

                {userProfile?.phone_number ? (
                  <button
                    type="button"
                    onClick={() => setShowPhoneModal(true)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-0.5 rounded-full hover:bg-emerald-500/15 transition-colors tabular-nums"
                  >
                    <Phone className="w-3 h-3" />
                    {userProfile.phone_number}
                  </button>
                ) : !phonePromptDismissedForever ? (
                  <button
                    type="button"
                    onClick={() => setShowPhoneModal(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:bg-primary/15 bg-primary/10 border border-primary/20 px-2.5 py-0.5 rounded-full transition-colors"
                  >
                    <Phone className="w-3 h-3" />+ {t("addPhoneNumber") || "Add Phone Number"}
                  </button>
                ) : null}
              </div>

              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
                {getDisplayName()}
              </h1>

              <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                <span>{user?.email}</span>
                <span>•</span>
                <span>{userProfile?.nationality || "Rwanda"}</span>
                {profileCompleteness < 100 && (
                  <>
                    <span>•</span>
                    <button
                      type="button"
                      onClick={() => navigate("settings")}
                      className="text-primary hover:underline font-medium"
                    >
                      {profileCompleteness}% complete
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Quick Direct Actions on Banner */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate("exam")}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-xs sm:text-sm font-semibold shadow-xs hover:shadow transition-all"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{t("takeExam") || "Take Exam"}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                navigate("course", userCourseLang ? { language: userCourseLang } : undefined)
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border bg-card hover:bg-muted/60 text-foreground text-xs sm:text-sm font-semibold shadow-xs transition-all"
            >
              <BookOpen className="w-3.5 h-3.5 text-primary" />
              <span>{courseBtnLabel}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Primary Hero Row: Practice Exam Card + Theory Curriculum Card (Identical Balanced Sizing, No Stats Cards) */}
      {(standaloneExamEnabled || hasCourses) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
          {/* Card 1: Theory Course */}
          {hasCourses && (
            <div className="h-full">
              <div className="h-full rounded-2xl sm:rounded-3xl border border-border/70 hover:border-primary/40 bg-card p-6 sm:p-7 shadow-sm hover:shadow-md transition-all flex flex-col justify-between group">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3.5">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-primary/10 text-primary border border-primary/20">
                      <BookOpen className="w-3.5 h-3.5" />
                      {t("theoryCurriculum") || "Theory Curriculum"}
                    </span>
                    <span className="text-xs font-bold text-foreground bg-muted px-2.5 py-0.5 rounded-full border border-border/60">
                      {progressPercent}% {t("completed") || "Completed"}
                    </span>
                  </div>

                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground mb-2 group-hover:text-primary transition-colors">
                    {localLastTopic?.moduleTitle || continueData?.moduleTitle || t("theoryCourse") || "Theory Course"}
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground mb-5 leading-relaxed">
                    {t("learnModules") || "Master national road regulations, traffic signs, and driving safety principles across comprehensive syllabus modules."}
                  </p>

                  {/* Progress Bar & Current Topic Info */}
                  <div className="space-y-3 p-4 rounded-xl bg-muted/40 border border-border/50 mb-6">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                        {t("courseProgress") || "Course Progress"}
                      </span>
                      <span className="text-xs font-bold text-foreground">
                        {stats ? `${stats.lessonsCompleted} / ${stats.totalLessons} ${t("lessons") || "Lessons"}` : `${progressPercent}%`}
                      </span>
                    </div>

                    <div className="w-full bg-muted rounded-full h-2 overflow-hidden shadow-inner">
                      <div
                        className="bg-primary h-2 rounded-full transition-all duration-700"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>

                    <div className="pt-1 flex items-center justify-between text-xs text-muted-foreground">
                      <span className="truncate max-w-[220px] font-medium text-foreground">
                        {localLastTopic?.topicTitle || continueData?.topicTitle || localLastTopic?.lessonTitle || "Road Code & Priority"}
                      </span>
                      <span className="shrink-0 text-[11px] text-primary font-semibold">
                        {localLastTopic?.topicIndex !== undefined ? `Topic ${localLastTopic.topicIndex + 1}` : "Ready"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const matchesCourseLang =
                        !localLastTopic?.language ||
                        !userCourseLang ||
                        localLastTopic.language === userCourseLang;
                      const targetLessonId =
                        (matchesCourseLang ? localLastTopic?.lessonId : undefined) ||
                        continueData?.lessonId;
                      const targetTopicId =
                        (matchesCourseLang ? localLastTopic?.topicId : undefined) ||
                        continueData?.topicId;
                      const targetModuleId =
                        (matchesCourseLang ? localLastTopic?.moduleId : undefined) ||
                        continueData?.moduleId;

                      const navParams: Record<string, string> = {};
                      if (userCourseLang) navParams.language = userCourseLang;
                      if (targetLessonId) navParams.lesson = targetLessonId;
                      if (targetTopicId) navParams.topic = targetTopicId;
                      if (targetModuleId) navParams.module = targetModuleId;

                      if (Object.keys(navParams).length > 0) {
                        navigate("course", navParams);
                      } else {
                        navigate("course");
                      }
                    }}
                    className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl bg-primary hover:bg-primary/90 active:scale-[0.98] text-primary-foreground font-semibold text-sm shadow-sm hover:shadow transition-all"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>{courseBtnLabel}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Card 2: Take Exam Card (Same dimensions and structure as Course Card) */}
          {standaloneExamEnabled && (
            <div className="h-full">
              <div className="h-full rounded-2xl sm:rounded-3xl border border-border/70 hover:border-primary/40 bg-card p-6 sm:p-7 shadow-sm hover:shadow-md transition-all flex flex-col justify-between group">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3.5">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-muted text-foreground border border-border">
                      <Award className="w-3.5 h-3.5 text-primary" />
                      {t("officialSimulation") || "Official Simulation"}
                    </span>
                    <span className="text-xs font-semibold text-muted-foreground bg-muted/60 px-2.5 py-0.5 rounded-full border border-border/60">
                      20 Questions · Timed
                    </span>
                  </div>

                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground mb-2 group-hover:text-primary transition-colors">
                    {t("takeExam") || "Take exam"}
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground mb-5 leading-relaxed">
                    {t("examSimulationDesc") || "Test your understanding of national traffic regulations, road signs, and right-of-way priorities under timed exam conditions."}
                  </p>

                  {/* Clean Exam Simulation Info (No stats cards) */}
                  <div className="space-y-3 p-4 rounded-xl bg-muted/40 border border-border/50 mb-6">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                        {t("examFormat") || "Assessment Standard"}
                      </span>
                      <span className="text-xs font-bold text-foreground">
                        Official Rwanda Traffic Code
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <Clock className="w-3.5 h-3.5 text-primary" />
                        <span>20 {t("minutes") || "Minutes"}</span>
                      </div>
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <Target className="w-3.5 h-3.5 text-emerald-500" />
                        <span>60% (12/20) {t("passMark") || "Pass mark"}</span>
                      </div>
                    </div>

                    <div className="pt-1 flex items-center justify-between text-xs text-muted-foreground border-t border-border/40">
                      <span>{t("languagesAvailable") || "Languages"}: 🇷🇼 Kinyarwanda · 🇬🇧 English · 🇫🇷 Français</span>
                    </div>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigate("exam");
                    }}
                    className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl bg-primary hover:bg-primary/90 active:scale-[0.98] text-primary-foreground font-semibold text-sm shadow-sm hover:shadow transition-all"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>{t("takeExam") || "Take exam"}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick Action Matrix */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
          {t("quickActions") || "System Navigation"}
        </h2>
        <div className={`grid grid-cols-2 sm:grid-cols-3 ${hasCourses ? "lg:grid-cols-5" : "lg:grid-cols-4"} gap-3.5`}>
          {/* Action 1: Theory Course */}
          {hasCourses && (
            <button
              type="button"
              onClick={() => navigate("course")}
              className="flex flex-col items-start p-4 rounded-2xl border border-border/60 bg-card hover:border-primary/50 hover:shadow-md transition-all text-left group"
            >
              <div className="p-2.5 rounded-xl bg-primary/10 text-primary mb-2.5 group-hover:scale-105 transition-transform">
                <BookOpen className="w-5 h-5" />
              </div>
              <span className="text-sm font-bold text-foreground line-clamp-1">{t("theoryCourse") || "Theory Course"}</span>
              <span className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{t("learnModules") || "Study signs & rules"}</span>
            </button>
          )}

          {/* Action 2: Services */}
          {servicesPageEnabled && (
            <button
              type="button"
              onClick={() => navigate("services")}
              className="flex flex-col items-start p-4 rounded-2xl border border-border/60 bg-card hover:border-primary/50 hover:shadow-md transition-all text-left group"
            >
              <div className="p-2.5 rounded-xl bg-primary/10 text-primary mb-2.5 group-hover:scale-105 transition-transform">
                <Compass className="w-5 h-5" />
              </div>
              <span className="text-sm font-bold text-foreground line-clamp-1">{t("services") || "Services"}</span>
              <span className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{t("allServicesDesc") || "Official services & tools"}</span>
            </button>
          )}

          {/* Action 3: Chat / Friends */}
          <button
            type="button"
            onClick={() => navigate("classmates")}
            className="relative flex flex-col items-start p-4 rounded-2xl border border-border/60 bg-card hover:border-primary/50 hover:shadow-md transition-all text-left group"
          >
            {pendingFriendRequests > 0 && (
              <span className="absolute top-3 right-3 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-bold leading-none shadow-xs tabular-nums">
                {pendingFriendRequests > 99 ? "99+" : pendingFriendRequests}
              </span>
            )}
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary mb-2.5 group-hover:scale-105 transition-transform">
              <Users className="w-5 h-5" />
            </div>
            <span className="text-sm font-bold text-foreground line-clamp-1">{t("chat") || "Chat"}</span>
            <span className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{t("chatAndChallenges") || "Live challenges"}</span>
          </button>

          {/* Action 4: Exam Results & Analytics */}
          <button
            type="button"
            onClick={() => navigate("results")}
            className="flex flex-col items-start p-4 rounded-2xl border border-border/60 bg-card hover:border-primary/50 hover:shadow-md transition-all text-left group"
          >
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary mb-2.5 group-hover:scale-105 transition-transform">
              <Trophy className="w-5 h-5" />
            </div>
            <span className="text-sm font-bold text-foreground line-clamp-1">{t("examHistory") || "Performance Log"}</span>
            <span className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{t("reviewScores") || "Past simulations"}</span>
          </button>

          {/* Action 5: Account Settings */}
          <button
            type="button"
            onClick={() => navigate("settings")}
            className="flex flex-col items-start p-4 rounded-2xl border border-border/60 bg-card hover:border-primary/50 hover:shadow-md transition-all text-left group"
          >
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary mb-2.5 group-hover:scale-105 transition-transform">
              <Settings className="w-5 h-5" />
            </div>
            <span className="text-sm font-bold text-foreground line-clamp-1">{t("settings") || "Preferences"}</span>
            <span className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{t("languageTheme") || "Profile & language"}</span>
          </button>
        </div>
      </section>

      {/* 2-Column: Recent Exam History + Highway Safety Handbook Tip */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Recent Actions & History */}
        <section className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("recentActivity") || "Recent Assessments"}
            </h2>
            {allAttempts.length > 0 && (
              <button
                type="button"
                onClick={() => navigate("results")}
                className="text-xs font-semibold text-primary hover:underline"
              >
                {t("viewAllResults") || "View All"} ({allAttempts.length})
              </button>
            )}
          </div>

          <div className="rounded-2xl border border-border/60 bg-card overflow-hidden divide-y divide-border/40 shadow-sm">
            {allAttempts.length > 0 ? (
              allAttempts.slice(0, 5).map((attempt) => {
                const total = attempt.total_questions || 20;
                let score = attempt.correct_answers ?? attempt.score ?? 0;
                let percent = attempt.score_percentage;
                if (percent === undefined || percent === null) {
                  percent = Math.round((score / total) * 100);
                } else if (score === 0 && percent > 0) {
                  score = Math.round((percent / 100) * total);
                }
                const isPassed = attempt.is_passed ?? attempt.passed ?? (percent >= 60);
                const attemptDate = attempt.completed_at || attempt.created_at || attempt.started_at;
                const isAbandoned = attempt.status === "abandoned";
                const isInProgress = attempt.status === "in_progress";

                const isModule = attempt.exam_type === "module" || attempt.exam_type === "midterm" || attempt.exam_type === "final";
                const langMeta = getExamLanguageBadgeMeta({
                  exam_language: attempt.exam_language,
                  category_name: attempt.category_name,
                  is_module: isModule,
                });

                return (
                  <div
                    key={attempt.id}
                    className="p-4 flex items-center justify-between gap-4 hover:bg-muted/30 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-foreground truncate">
                          {isModule
                            ? attempt.category_name || t("moduleExam") || "Module Exam"
                            : getExamResultLanguageName({
                                exam_language: attempt.exam_language,
                                category_name: attempt.category_name,
                                is_module: false,
                              })}
                        </p>
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold border shrink-0 ${
                            langMeta.isExplicit && langMeta.label
                              ? "border-primary/30 bg-primary/10 text-primary"
                              : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                          }`}
                        >
                          {langMeta.isExplicit && langMeta.label
                            ? `${langMeta.code} · ${langMeta.label}`
                            : interfaceLanguage === "French"
                            ? "Langue non précisée"
                            : interfaceLanguage === "English"
                            ? "Unlabeled"
                            : "Nta rurimi"}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {attemptDate ? formatDistanceToNow(new Date(attemptDate), { addSuffix: true }) : t("completed")}
                        {attempt.duration_seconds ? ` · ${Math.floor(attempt.duration_seconds / 60)}m ${attempt.duration_seconds % 60}s` : ""}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="text-sm font-bold text-foreground">
                          {score} / {total}
                        </div>
                        <div
                          className={`text-[11px] font-semibold uppercase tracking-wider ${
                            isPassed
                              ? "text-emerald-600 dark:text-emerald-400"
                              : isAbandoned
                              ? "text-amber-600 dark:text-amber-400"
                              : isInProgress
                              ? "text-blue-600 dark:text-blue-400"
                              : "text-red-600 dark:text-red-400"
                          }`}
                        >
                          {percent}% · {isPassed ? (t("passed") || "Passed") : isAbandoned ? (t("incomplete") || "Incomplete") : isInProgress ? (t("inProgress") || "In Progress") : (t("failed") || "Failed")}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate("results", { attemptId: attempt.id })}
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                        title={t("viewDetails") || "View Details"}
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-foreground">
                  {t("noRecentActivity") || "No recorded assessments"}
                </p>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  {t("startLessonOrExamHint") || "Complete your theory modules or begin a timed simulation to track your progress."}
                </p>
                <div className="pt-2">
                  <Button
                    size="sm"
                    onClick={() => navigate("exam")}
                    className="rounded-xl font-semibold text-xs gap-1.5 shadow-sm"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{t("startExamNow") || "Begin Practice"}</span>
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Highway Safety Tip Card */}
        <section className="lg:col-span-1 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("drivingHandbookTip") || "Safety Reference"}
            </h2>
            <button
              type="button"
              onClick={handleNextTip}
              className="text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t("nextTip") || "Cycle"}</span>
            </button>
          </div>

          <div className="rounded-2xl border border-border/60 bg-gradient-to-br from-card via-card to-primary/5 p-5 space-y-2.5 shadow-sm">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-primary bg-primary/10 px-2.5 py-0.5 rounded-full">
              <ShieldCheck className="w-3 h-3" />
              {activeDrivingTips[tipIndex].category}
            </span>
            <h3 className="text-sm sm:text-base font-bold text-foreground">
              {activeDrivingTips[tipIndex].title}
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {activeDrivingTips[tipIndex].desc}
            </p>
          </div>
        </section>
      </div>

      {/* ID Verification Modal */}
      <VerifyIdModal
        open={showVerifyIdModal}
        onOpenChange={setShowVerifyIdModal}
        initialNationalId={userProfile?.national_id || ""}
        onSuccess={(citizen) => {
          if (userProfile) {
            setUserProfile({
              ...userProfile,
              national_id: citizen.nationalId,
              first_name: citizen.firstName || userProfile.first_name,
              last_name: citizen.lastName || userProfile.last_name,
              full_name: citizen.fullName || userProfile.full_name,
              birthdate: citizen.dateOfBirth || userProfile.birthdate,
              avatar_url: citizen.photoUrl || userProfile.avatar_url,
            });
          }
        }}
      />

      {/* Student Phone Number Modal (always informs student before entry) */}
      <StudentPhoneModal
        open={showPhoneModal}
        onOpenChange={setShowPhoneModal}
        initialPhone={userProfile?.phone_number || ""}
        onSaved={(savedPhone) => {
          if (userProfile) {
            setUserProfile({ ...userProfile, phone_number: savedPhone });
          }
        }}
        onSkip={(permanent) => {
          if (permanent && user?.id && typeof window !== "undefined") {
            localStorage.setItem(`navo_phone_prompt_never_${user.id}`, "true");
            setPhonePromptDismissedForever(true);
          } else if (user?.id && typeof window !== "undefined") {
            setPromptCooldown(`navo_phone_prompt_cooldown_${user.id}`);
            setPhonePromptDismissedForever(true);
          }
        }}
      />

      {/* Set Password Modal for National ID Accounts */}
      <SetPasswordModal
        open={showSetPasswordModal}
        onOpenChange={setShowSetPasswordModal}
        onSuccess={() => {
          setShowSetPasswordModal(false);
          if (userProfile) {
            setUserProfile({ ...userProfile, has_custom_password: true });
          }
        }}
        onSkip={() => {
          setShowSetPasswordModal(false);
          if (user?.id && typeof window !== "undefined") {
            setPromptCooldown(`luxen_pwd_skipped_cooldown_${user.id}`);
          }
        }}
      />
    </div>
  );
}
