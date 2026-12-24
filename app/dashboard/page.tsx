"use client";

export const dynamic = "force-dynamic";

import { useCallback, useEffect, useState } from "react";
import { useHashRouter } from "@/hooks/use-hash-router";
import { useAuth } from "@/lib/auth-context";
import { useNavoLeagueStudentStatus } from "@/hooks/use-navo-league-enabled";
import { useLanguage } from "@/lib/language-context";
import { ViewTransition } from "@/components/spa-views/view-transition";
import { OSWindow } from "@/components/os/os-window";
import { OSContextMenu } from "@/components/os/os-context-menu";
import {
  FileText,
  Compass,
  Car,
  Users,
  BarChart3,
  Settings,
  Trophy,
  Phone,
} from "lucide-react";
import {
  AgoraIcon,
  CoursesIcon,
  ResultsIcon,
  ExamCenterIcon,
} from "@/components/ui/agora-icon";
import { RotaAppIcon } from "@/components/rota/road-sign-svg";

const AgoraWindowGlyph = ({ className }: { className?: string }) => (
  <AgoraIcon variant="glyph" className={className} />
);
const CoursesWindowGlyph = ({ className }: { className?: string }) => (
  <CoursesIcon variant="glyph" className={className} />
);
const ResultsWindowGlyph = ({ className }: { className?: string }) => (
  <ResultsIcon variant="glyph" className={className} />
);
const ExamCenterWindowGlyph = ({ className }: { className?: string }) => (
  <ExamCenterIcon variant="glyph" className={className} />
);

import nextDynamic from "next/dynamic";
import {
  CourseViewSkeleton,
  RoadSignsSkeleton,
  ServicesViewSkeleton,
  LiveExamViewSkeleton,
  SettingsViewSkeleton,
  RequestCodeViewSkeleton,
  ExamHistorySkeleton,
  MyReportsViewSkeleton,
  ClassmatesViewSkeleton,
  GroupExamResultsSkeleton,
  GroupExamViewSkeleton,
  ChatListViewSkeleton,
  ChatConversationViewSkeleton,
} from "@/components/skeletons";

function withChunkRetry<T>(loader: () => Promise<T>): () => Promise<T> {
  return async () => {
    try {
      return await loader();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return await loader();
    }
  };
}

const OSDesktopView = nextDynamic(
  withChunkRetry(() => import("@/components/os/os-desktop-view").then((m) => m.OSDesktopView)),
  { ssr: false }
);
const ExamView = nextDynamic(
  withChunkRetry(() => import("@/components/spa-views/exam-view").then((m) => m.ExamView)),
  { ssr: false, loading: () => <LiveExamViewSkeleton /> }
);

function CourseDynamicSkeleton() {
  const isSignsRoute =
    typeof window !== "undefined" &&
    (window.location.hash.includes("module=signs") ||
      window.location.hash.includes("filter=images") ||
      window.location.search.includes("module=signs") ||
      window.location.search.includes("filter=images"));
  return isSignsRoute ? <RoadSignsSkeleton /> : <CourseViewSkeleton />;
}

const CourseView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/course-view").then(m => m.CourseView)), { ssr: false, loading: () => <CourseDynamicSkeleton /> });
const ServicesView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/services-view").then(m => m.ServicesView)), { ssr: false, loading: () => <ServicesViewSkeleton /> });
const LiveExamView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/live-exam-view").then(m => m.LiveExamView)), { ssr: false, loading: () => <LiveExamViewSkeleton /> });
const SettingsView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/settings-view").then(m => m.SettingsView)), { ssr: false, loading: () => <SettingsViewSkeleton /> });
const RequestCodeView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/request-code-view").then(m => m.RequestCodeView)), { ssr: false, loading: () => <RequestCodeViewSkeleton /> });
const ExamHistoryView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/exam-history-view").then(m => m.ExamHistoryView)), { ssr: false, loading: () => <ExamHistorySkeleton /> });
const MyReportsView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/my-reports-view").then(m => m.MyReportsView)), { ssr: false, loading: () => <MyReportsViewSkeleton /> });
const ClassmatesView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/classmates-view").then(m => m.ClassmatesView)), { ssr: false, loading: () => <ClassmatesViewSkeleton /> });
const GroupExamResultsView = nextDynamic(withChunkRetry(() => import("@/components/group-exam-results-view").then(m => m.GroupExamResultsView)), { ssr: false, loading: () => <GroupExamResultsSkeleton /> });
const GroupExamView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/group-exam-view").then(m => m.GroupExamView)), { ssr: false, loading: () => <GroupExamViewSkeleton /> });
const ChatListView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/chat-list-view").then(m => m.ChatListView)), { ssr: false, loading: () => <ChatListViewSkeleton /> });
const ChatConversationView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/chat-conversation-view").then(m => m.ChatConversationView)), { ssr: false, loading: () => <ChatConversationViewSkeleton /> });
const NavoLeagueView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/navo-league-view").then(m => m.NavoLeagueView)), { ssr: false, loading: () => <ExamHistorySkeleton /> });
const RotaView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/rota-view").then(m => m.RotaView)), { ssr: false, loading: () => <GroupExamViewSkeleton /> });
const PhoneView = nextDynamic(withChunkRetry(() => import("@/components/spa-views/phone-view").then(m => m.PhoneView)), { ssr: false, loading: () => <SettingsViewSkeleton /> });
const HardAlertGate = nextDynamic(withChunkRetry(() => import("@/components/hard-alert-gate").then(m => m.HardAlertGate)), { ssr: false });
import { registerOSViewPreloaders } from "@/components/os/os-view-preload";

export default function DashboardPage() {
  const { user } = useAuth();
  const { view, params, navigate } = useHashRouter();
  const { status: leagueStatus } = useNavoLeagueStudentStatus(user?.id);
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en);

  useEffect(() => {
    registerOSViewPreloaders({
      course: () => import("@/components/spa-views/course-view"),
      signs: () => import("@/components/spa-views/course-view"),
      "traffic-rules": () => import("@/components/spa-views/course-view"),
      terminal: () => import("@/components/spa-views/course-view"),
      services: () => import("@/components/spa-views/services-view"),
      results: () => import("@/components/spa-views/exam-history-view"),
      phone: () => import("@/components/spa-views/phone-view"),
      "navo-league": () => import("@/components/spa-views/navo-league-view"),
      rota: () => import("@/components/spa-views/rota-view"),
      agora: () => import("@/components/spa-views/classmates-view"),
      classmates: () => import("@/components/spa-views/classmates-view"),
      settings: () => import("@/components/spa-views/settings-view"),
    });
  }, []);

  // When Admin turns Navo League OFF, completely hide and block access from the student panel
  useEffect(() => {
    if (view === "navo-league" && leagueStatus.loaded && !leagueStatus.enabled) {
      navigate("home");
    }
  }, [view, leagueStatus.loaded, leagueStatus.enabled, navigate]);

  const renderAppWindow = () => {
    switch (view) {
      case "home":
        return null;

      case "exam":
      case "exams":
        return (
          <OSWindow
            title={loc("Ikigo cy'Ibizamini", "Centre d'Examen", "Exam Center")}
            subtitle={loc("Ibizamini by'Imyitozo Bifite Igihe", "Examens pratiques chronométrés", "Official Timed Practice & Quizzes")}
            icon={ExamCenterWindowGlyph}
            fullBleedIcon
            onMinimize={() => navigate("home")}
            onClose={() => {
              if (
                typeof window !== "undefined" &&
                sessionStorage.getItem("waiting-chamber-active") === "true"
              ) {
                const closeEvent = new CustomEvent("navo:window-close-request", {
                  cancelable: true,
                });
                const handled = !window.dispatchEvent(closeEvent);
                if (handled) return;
              }
              if (typeof window !== "undefined") {
                sessionStorage.removeItem("exam-active");
                sessionStorage.removeItem("waiting-chamber-active");
                window.dispatchEvent(new CustomEvent("exam-state-change"));
              }
              navigate("home");
            }}
          >
            <ExamView navigate={navigate} params={params} />
          </OSWindow>
        );

      case "course":
        return (
          <OSWindow
            title={loc("Amasomo", "Cours", "Courses")}
            subtitle={loc("Integanyanyigisho y'Amategeko y'Umuhanda", "Programme du Code de la route", "Rwanda Highway Code Curriculum")}
            icon={CoursesWindowGlyph}
            fullBleedIcon
            onMinimize={() => navigate("home")}
            onClose={() => navigate("home")}
          >
            <CourseView navigate={navigate} params={params} />
          </OSWindow>
        );

      case "services":
        return (
          <OSWindow
            title={loc("Serivisi z'Imyitozo", "Services de Conduite", "Driving Services")}
            subtitle={loc("Urutonde rwa Serivisi n'Isuzuma", "Annuaire & Examens officiels", "Hub Directory & Testing")}
            icon={Compass}
            onMinimize={() => navigate("home")}
            onClose={() => navigate("home")}
          >
            <ServicesView navigate={navigate} />
          </OSWindow>
        );

      case "services/live-exam":
        return (
          <OSWindow
            title={loc("Gusuzuma Amanota y'Ikizamini Cyemewe", "Résultats des Examens Officiels", "Official Exams Results Review")}
            subtitle={loc("Reba amanota y'ibizamini byemewe", "Consulter vos notes officielles", "Used to Review Marks from Official Exams")}
            icon={Car}
            onMinimize={() => navigate("services")}
            onClose={() => navigate("services")}
          >
            <LiveExamView navigate={navigate} />
          </OSWindow>
        );

      case "services/group-exam":
        return (
          <OSWindow
            title={loc("Ikizamini cy'Itsinda", "Session d'Examen en Groupe", "Group Exam Session")}
            subtitle={loc("Irushanwa ry'Abanyeshuri", "Défi multijoueur", "Multiplayer Challenge")}
            icon={Users}
            onMinimize={() => navigate("services")}
            onClose={() => {
              if (
                typeof window !== "undefined" &&
                sessionStorage.getItem("waiting-chamber-active") === "true"
              ) {
                const closeEvent = new CustomEvent("navo:window-close-request", {
                  cancelable: true,
                });
                const handled = !window.dispatchEvent(closeEvent);
                if (handled) return;
              }
              navigate("services");
            }}
          >
            <GroupExamView navigate={navigate} />
          </OSWindow>
        );

      case "services/request-code":
        return (
          <OSWindow
            title={loc("Saba Kode y'Ikizamini", "Demander un Code d'Examen", "Request Exam Code")}
            subtitle={loc("Kode yo Kwinjira", "Code d'accès", "Access Voucher")}
            icon={FileText}
            onMinimize={() => navigate("exams")}
            onClose={() => navigate("exams")}
          >
            <RequestCodeView navigate={navigate} />
          </OSWindow>
        );

      case "results":
        return (
          <OSWindow
            title={loc("Ibisubizo n'Isesengura", "Résultats & Analyses", "Results")}
            subtitle={loc("Amateka y'Ibizamini n'Amanota", "Relevés d'examens & Progression", "Exam Transcripts & Progress Logs")}
            icon={ResultsWindowGlyph}
            fullBleedIcon
            onMinimize={() => navigate("home")}
            onClose={() => navigate("home")}
          >
            <ExamHistoryView navigate={navigate} />
          </OSWindow>
        );

      case "my-reports":
        return (
          <OSWindow
            title={loc("Raporo Zanjye", "Mes Rapports", "My Reports")}
            subtitle={loc("Raporo z'Ibikorwa bya Buri Cyumweru", "Rapports d'activité hebdomadaires", "Weekly Activity Reports")}
            icon={BarChart3}
            onMinimize={() => navigate("home")}
            onClose={() => navigate("home")}
          >
            <MyReportsView navigate={navigate} />
          </OSWindow>
        );

      case "chat":
        return (
          <OSWindow
            title={loc("Ubutumwa", "Messages", "Messages")}
            subtitle={loc("Ibiganiro Bwite n'iby'Amatsinda", "Discussions privées & de groupe", "Direct & Group Chats")}
            icon={Users}
            onMinimize={() => navigate("home")}
            onClose={() => navigate("home")}
          >
            <ChatListView navigate={navigate} />
          </OSWindow>
        );

      case "chat/conversation":
        return (
          <OSWindow
            title={loc("Ikiganiro Kiri Gukora", "Conversation Active", "Active Chat Conversation")}
            subtitle={loc("Ibiganiro by'Abanyeshuri", "Discussion entre camarades", "Peer Discussion")}
            icon={Users}
            onMinimize={() => navigate("chat")}
            onClose={() => navigate("chat")}
          >
            <ChatConversationView navigate={navigate} params={params} />
          </OSWindow>
        );

      case "classmates":
        return (
          <OSWindow
            title={loc("Agora — Abo Mwigana n'Inshuti", "Agora — Réseau des Camarades", "Agora — Classmates Network")}
            subtitle={loc("Amatsinda yo Kwiga & Urutonde", "Cercles d'étude & Classements", "Study Circles & Leaderboards")}
            icon={AgoraWindowGlyph}
            fullBleedIcon
            onMinimize={() => navigate("home")}
            onClose={() => navigate("home")}
          >
            <ClassmatesView navigate={navigate} params={params} />
          </OSWindow>
        );

      case "classmates/group-results":
        return (
          <OSWindow
            title={loc("Ibisubizo by'Ikizamini cy'Itsinda", "Résultats de Groupe", "Group Exam Results")}
            subtitle={loc("Imyanya n'Urutonde rw'Abatsinze", "Podium & Classement", "Podium & Standings")}
            icon={Trophy}
            onMinimize={() => navigate("classmates")}
            onClose={() => navigate("classmates")}
          >
            <GroupExamResultsView navigate={navigate} params={params} />
          </OSWindow>
        );

      case "navo-league":
        if (!leagueStatus.enabled) {
          return null;
        }
        return (
          <OSWindow
            title="Navo League"
            subtitle={loc("Irushanwa ry'Abanyeshuri n'Isuzuma ry'Ubushobozi", "Compétition des Étudiants", "Student Qualification & Competition Arena")}
            icon={Trophy}
            onMinimize={() => navigate("home")}
            onClose={() => {
              if (
                typeof window !== "undefined" &&
                sessionStorage.getItem("exam-active") === "true"
              ) {
                const closeEvent = new CustomEvent("navo:window-close-request", {
                  cancelable: true,
                });
                const handled = !window.dispatchEvent(closeEvent);
                if (handled) return;
              }
              if (typeof window !== "undefined") {
                sessionStorage.removeItem("exam-active");
                window.dispatchEvent(new CustomEvent("exam-state-change"));
              }
              navigate("home");
            }}
          >
            <NavoLeagueView navigate={navigate} />
          </OSWindow>
        );

      case "rota":
        return (
          <OSWindow
            title="Rota"
            subtitle={loc(
              "Umukino w'Amategeko y'Umuhanda",
              "Jeu Multijoueur du Code de la Route",
              "Multiplayer Traffic-Rules Party Game"
            )}
            icon={RotaAppIcon}
            onMinimize={() => navigate("home")}
            onClose={() => navigate("home")}
          >
            <RotaView navigate={navigate} params={Object.fromEntries(params.entries())} />
          </OSWindow>
        );

      case "phone":
        return (
          <OSWindow
            title={loc("Contact", "Contact", "Contact")}
            subtitle={loc("Nimero yawe & Urutonde rw'Abarimu", "Votre numéro & Annuaire des instructeurs", "Your Number & Instructor Directory")}
            icon={Phone}
            onMinimize={() => navigate("home")}
            onClose={() => navigate("home")}
          >
            <PhoneView navigate={navigate} />
          </OSWindow>
        );

      case "settings":
        return (
          <OSWindow
            title={loc("Igenamiterere rya Sisitemu", "Préférences Système", "System Preferences")}
            subtitle={loc("Imigaragarire, Ururimi n'Ibanga", "Affichage, Langue & Confidentialité", "Display, Language & Privacy")}
            icon={Settings}
            onMinimize={() => navigate("home")}
            onClose={() => navigate("home")}
          >
            <SettingsView navigate={navigate} />
          </OSWindow>
        );

      default:
        return null;
    }
  };

  const appWindow = renderAppWindow();
  const isHomeView = !appWindow;
  const [desktopMounted, setDesktopMounted] = useState<boolean>(isHomeView);

  useEffect(() => {
    if (isHomeView) {
      setDesktopMounted(true);
      return;
    }
    if (!desktopMounted) {
      // Quietly pre-warm the persistent Desktop once a deep-linked app has settled
      const timer = setTimeout(() => setDesktopMounted(true), 700);
      return () => clearTimeout(timer);
    }
  }, [isHomeView, desktopMounted]);

  const openSpotlight = useCallback(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("navo:open-spotlight"));
    }
  }, []);

  return (
    <OSContextMenu navigate={navigate} onOpenSpotlight={openSpotlight}>
      {desktopMounted && (
        <div
          className={isHomeView ? "flex-1 min-h-0 flex flex-col" : "hidden"}
          aria-hidden={!isHomeView}
        >
          <OSDesktopView
            navigate={navigate}
            onOpenSpotlight={openSpotlight}
            isActive={isHomeView}
            withContextMenu={false}
          />
        </div>
      )}
      {!isHomeView && appWindow && (
        <ViewTransition viewKey={view}>
          {appWindow}
        </ViewTransition>
      )}
      <HardAlertGate />
    </OSContextMenu>
  );
}
