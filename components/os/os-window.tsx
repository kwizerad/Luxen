"use client";

import { useState, useEffect, useCallback } from "react";
import { X, Minus, Maximize2, Minimize2, Compass } from "lucide-react";
import { useLanguage } from "@/lib/language-context";

export interface OSWindowProps {
  title: string;
  subtitle?: string;
  icon?: React.ComponentType<{ className?: string }>;
  fullBleedIcon?: boolean;
  onClose?: () => void;
  onMinimize?: () => void;
  children: React.ReactNode;
  toolbarRight?: React.ReactNode;
  className?: string;
}

export function OSWindow({
  title,
  subtitle,
  icon: Icon = Compass,
  fullBleedIcon = false,
  onClose,
  onMinimize,
  children,
  toolbarRight,
  className = "",
}: OSWindowProps) {
  const { isRTL } = useLanguage();
  const [isMaximized, setIsMaximized] = useState(false);
  const [isExamActive, setIsExamActive] = useState(false);

  const checkExamState = useCallback(() => {
    if (typeof window === "undefined") return;
    setIsExamActive(sessionStorage.getItem("exam-active") === "true");
  }, []);

  useEffect(() => {
    checkExamState();
    window.addEventListener("exam-state-change", checkExamState);
    window.addEventListener("storage", checkExamState);
    return () => {
      window.removeEventListener("exam-state-change", checkExamState);
      window.removeEventListener("storage", checkExamState);
    };
  }, [checkExamState]);

  const isExamSessionActive = isExamActive;

  return (
    <div
      className={`flex flex-col transition-all duration-200 ${
        isExamSessionActive
          ? `fixed inset-0 z-50 w-screen h-[100dvh] max-w-none m-0 rounded-none border-0 bg-background dark:bg-zinc-950 overflow-hidden ${className}`
          : isMaximized
          ? `border border-border/80 dark:border-white/12 bg-card/95 dark:bg-[#0B0E14]/94 backdrop-blur-2xl shadow-2xl overflow-hidden w-full max-w-none flex-1 min-h-0 h-full rounded-xl sm:rounded-2xl z-30 ${className}`
          : `border border-border/80 dark:border-white/12 bg-card/95 dark:bg-[#0B0E14]/94 backdrop-blur-2xl shadow-2xl overflow-hidden rounded-xl sm:rounded-2xl w-full max-w-[1320px] mx-auto flex-1 min-h-0 h-full z-30 ${className}`
      }`}
    >
      {/* Classic Navo OS Titlebar with Traffic Lights */}
      {!isExamSessionActive && (
        <div
          dir={isRTL ? "rtl" : "ltr"}
          className="h-10 sm:h-11 px-3 sm:px-4 border-b border-border/70 dark:border-white/10 bg-muted/50 dark:bg-white/[0.03] backdrop-blur-md flex items-center justify-between gap-2 select-none shrink-0 relative z-20"
        >
          {/* Left: App Icon + Title / Subtitle */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            {fullBleedIcon ? (
              <div className="w-6 h-6 rounded-md overflow-hidden shrink-0 ring-1 ring-black/10 dark:ring-white/15">
                <Icon className="w-full h-full" />
              </div>
            ) : (
              <div className="w-6 h-6 rounded-md bg-emerald-500/15 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Icon className="w-3.5 h-3.5" />
              </div>
            )}
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="font-bold text-xs sm:text-[13px] text-foreground tracking-tight truncate">
                {title}
              </span>
              {subtitle && (
                <>
                  <span className="text-muted-foreground/40 text-xs hidden sm:inline">/</span>
                  <span className="text-[11px] text-muted-foreground truncate hidden md:inline">
                    {subtitle}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Right: Optional Toolbar + Classic Colored Traffic-Light Dots */}
          <div className="flex items-center justify-end gap-1.5 sm:gap-2.5 shrink-0">
            {toolbarRight}

            <div className="flex items-center gap-1.5 sm:gap-2 pl-2 sm:pl-2.5 border-l border-border/60 dark:border-white/10">
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (isMaximized) setIsMaximized(false);
                  (onMinimize || onClose)?.();
                }}
                title="Minimize Window"
                aria-label="Minimize Window"
                className="group w-3.5 h-3.5 rounded-full bg-amber-400 hover:bg-amber-300 flex items-center justify-center transition-transform hover:scale-110 cursor-pointer ring-1 ring-black/15"
              >
                <Minus className="w-2.5 h-2.5 text-amber-950 opacity-0 group-hover:opacity-100 transition-opacity stroke-[3]" />
              </button>

              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsMaximized((prev) => !prev);
                }}
                title={isMaximized ? "Restore Window" : "Maximize Window"}
                aria-label={isMaximized ? "Restore Window" : "Maximize Window"}
                className="group w-3.5 h-3.5 rounded-full bg-emerald-500 hover:bg-emerald-400 flex items-center justify-center transition-transform hover:scale-110 cursor-pointer ring-1 ring-black/15"
              >
                {isMaximized ? (
                  <Minimize2 className="w-2 h-2 text-emerald-950 opacity-0 group-hover:opacity-100 transition-opacity stroke-[3]" />
                ) : (
                  <Maximize2 className="w-2 h-2 text-emerald-950 opacity-0 group-hover:opacity-100 transition-opacity stroke-[3]" />
                )}
              </button>

              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (isMaximized) setIsMaximized(false);
                  onClose?.();
                }}
                title="Close Window"
                aria-label="Close Window"
                className="group w-3.5 h-3.5 rounded-full bg-rose-500 hover:bg-rose-400 flex items-center justify-center transition-transform hover:scale-110 cursor-pointer ring-1 ring-black/15"
              >
                <X className="w-2.5 h-2.5 text-rose-950 opacity-0 group-hover:opacity-100 transition-opacity stroke-[3]" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Window Body Canvas */}
      <div className="flex-1 min-h-0 flex flex-col overflow-y-auto overflow-x-hidden relative">
        {children}
      </div>
    </div>
  );
}

export default OSWindow;
