"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useLanguage } from "@/lib/language-context";
import { useActivityTracker } from "@/hooks/use-activity-tracker";
import { useLoginRecorder } from "@/hooks/use-login-recorder";
import { GlobalGroupExamInvite } from "@/components/global-group-exam-invite";

import { OSSystemBar } from "@/components/os/os-system-bar";
import { OSDock } from "@/components/os/os-dock";
import { OSSpotlight } from "@/components/os/os-spotlight";
import { OSWallpaper } from "@/components/os/os-wallpaper";
import { useHashRouter } from "@/hooks/use-hash-router";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isRTL } = useLanguage();
  const { view: activeView, navigate } = useHashRouter();

  const [isExamActive, setIsExamActive] = useState(false);
  const [isGroupCreationActive, setIsGroupCreationActive] = useState(false);
  const [isChatActive, setIsChatActive] = useState(false);
  const [isFullBleedView, setIsFullBleedView] = useState(false);
  const [isSpotlightOpen, setIsSpotlightOpen] = useState(false);

  // Check if current route is a full-bleed chat/classmates view
  useEffect(() => {
    const syncFullBleed = () => {
      if (typeof window === "undefined") return;
      const rawHash = window.location.hash.replace(/^#/, "").split("?")[0];
      const active = rawHash || "home";
      setIsFullBleedView(
        pathname === "/dashboard" &&
          (active === "classmates" || active === "chat/conversation")
      );
    };
    syncFullBleed();
    window.addEventListener("hashchange", syncFullBleed);
    window.addEventListener("popstate", syncFullBleed);
    window.addEventListener("navo-hash-route-change", syncFullBleed);
    return () => {
      window.removeEventListener("hashchange", syncFullBleed);
      window.removeEventListener("popstate", syncFullBleed);
      window.removeEventListener("navo-hash-route-change", syncFullBleed);
    };
  }, [pathname]);

  // Check if exam is active (to hide dock nav and headers during active exam)
  useEffect(() => {
    const checkExamActive = () => {
      if (typeof window === "undefined") return;
      const rawHash = window.location.hash.replace(/^#/, "").split("?")[0];
      if (rawHash && rawHash !== "exam" && rawHash !== "exams") {
        if (sessionStorage.getItem("exam-active") === "true") {
          sessionStorage.removeItem("exam-active");
        }
        if (sessionStorage.getItem("group-creation-active") === "true") {
          sessionStorage.removeItem("group-creation-active");
        }
        setIsExamActive(false);
        setIsGroupCreationActive(false);
        return;
      }
      setIsExamActive(sessionStorage.getItem("exam-active") === "true");
      setIsGroupCreationActive(sessionStorage.getItem("group-creation-active") === "true");
    };
    checkExamActive();
    const handleExamStateChange = () => checkExamActive();
    window.addEventListener("exam-state-change", handleExamStateChange);
    window.addEventListener("group-creation-state-change", handleExamStateChange);
    window.addEventListener("hashchange", checkExamActive);
    window.addEventListener("popstate", checkExamActive);
    window.addEventListener("navo-hash-route-change", checkExamActive);
    window.addEventListener("storage", handleExamStateChange);
    return () => {
      window.removeEventListener("exam-state-change", handleExamStateChange);
      window.removeEventListener("group-creation-state-change", handleExamStateChange);
      window.removeEventListener("hashchange", checkExamActive);
      window.removeEventListener("popstate", checkExamActive);
      window.removeEventListener("navo-hash-route-change", checkExamActive);
      window.removeEventListener("storage", handleExamStateChange);
    };
  }, [pathname]);

  // Check if chat is active (to hide dock nav during chat on small devices)
  useEffect(() => {
    const checkChatActive = () => {
      const isChatting =
        sessionStorage.getItem("chat-active") === "true" ||
        sessionStorage.getItem("student-chat-active") === "true";
      setIsChatActive(isChatting);
    };
    checkChatActive();
    const handleChatStateChange = () => checkChatActive();
    window.addEventListener("chat-state-change", handleChatStateChange);
    window.addEventListener("student-chat-state-change", handleChatStateChange);
    window.addEventListener("storage", handleChatStateChange);
    return () => {
      window.removeEventListener("chat-state-change", handleChatStateChange);
      window.removeEventListener("student-chat-state-change", handleChatStateChange);
      window.removeEventListener("storage", handleChatStateChange);
    };
  }, []);

  // Track user activity for real-time online status
  useActivityTracker();
  useLoginRecorder();

  // Allow opening Spotlight from nested components such as OSContextMenu
  useEffect(() => {
    const handleOpenSpotlight = () => {
      if (!isExamActive) {
        setIsSpotlightOpen(true);
      }
    };
    window.addEventListener("navo:open-spotlight", handleOpenSpotlight);
    return () => {
      window.removeEventListener("navo:open-spotlight", handleOpenSpotlight);
    };
  }, [isExamActive]);

  // Allow guest and student preview access without redirecting to old landing page
  const isExamInProgress = isExamActive;

  return (
    <div
      className="relative h-screen h-[100dvh] w-full flex flex-col bg-cover bg-center bg-no-repeat text-foreground overflow-hidden selection:bg-emerald-500/30"
      dir={isRTL ? "rtl" : "ltr"}
    >
      {/* High-aesthetic OS Desktop Wallpaper */}
      <OSWallpaper />

      <GlobalGroupExamInvite />

      {/* OS Top Global Menu Bar */}
      <OSSystemBar
        activeView={activeView}
        navigate={navigate}
        onOpenSpotlight={() => {
          if (!isExamInProgress) setIsSpotlightOpen(true);
        }}
      />

      {/* Main OS Stage / Desktop (Strictly bounded between top bar & floating dock) */}
      <main
        className={`flex-1 min-h-0 w-full min-w-0 flex flex-col overflow-hidden ${
          isExamInProgress
            ? "p-0"
            : isFullBleedView
            ? "pt-9 pb-[88px] px-1 sm:px-2"
            : "pt-10 pb-[88px] px-2 sm:px-4"
        }`}
      >
        {children}
      </main>

      {/* Classic Centered Floating Dock */}
      {!isExamInProgress && !isGroupCreationActive && !isChatActive && (
        <OSDock
          activeView={activeView}
          navigate={navigate}
          onOpenSpotlight={() => setIsSpotlightOpen(true)}
        />
      )}

      {/* Global Spotlight Search Overlay (⌘K) - Completely unmounted during exam */}
      {!isExamInProgress && (
        <OSSpotlight
          isOpen={isSpotlightOpen}
          onClose={() => setIsSpotlightOpen(false)}
          navigate={navigate}
        />
      )}
    </div>
  );
}
