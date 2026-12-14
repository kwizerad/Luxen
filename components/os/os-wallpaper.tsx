"use client";

import React from "react";
import { useThemeConfig } from "@/lib/theme-config";

interface OSWallpaperProps {
  className?: string;
}

export function OSWallpaper({ className = "" }: OSWallpaperProps) {
  const { config } = useThemeConfig();
  const effectsEnabled = config.backgroundEnabled !== false;

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 h-full w-full pointer-events-none -z-20 overflow-hidden select-none transition-colors duration-500 ${className}`}
    >
      {/* Classic Navo OS Base Canvas (Instant fallback while wallpaper decodes) */}
      <div className="absolute inset-0 bg-[#EEF3F6] dark:bg-[#050811] transition-colors duration-500" />

      {/* Generated Light & Dark Navo OS Wave Wallpapers */}
      <img
        src="/assets/aistudio/navo-wallpaper-light.webp"
        alt=""
        decoding="async"
        fetchPriority="high"
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover object-center block dark:hidden opacity-95"
      />
      <img
        src="/assets/aistudio/navo-wallpaper-dark.webp"
        alt=""
        decoding="async"
        fetchPriority="high"
        referrerPolicy="no-referrer"
        className="absolute inset-0 h-full w-full object-cover object-center hidden dark:block opacity-95"
      />

      {effectsEnabled && (
        <>
          {/* Light Mode Ambient Glow */}
          <div className="absolute inset-0 block dark:hidden">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_115%_85%_at_16%_10%,rgba(16,185,129,0.12),transparent_60%)]" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_95%_75%_at_85%_18%,rgba(14,165,233,0.10),transparent_58%)]" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_100%_70%_at_50%_95%,rgba(16,185,129,0.08),transparent_65%)]" />
          </div>

          {/* Dark Mode Deep Obsidian & Emerald Horizon */}
          <div className="absolute inset-0 hidden dark:block">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_95%_70%_at_18%_8%,rgba(16,185,129,0.12),transparent_62%)]" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_85%_65%_at_85%_18%,rgba(6,182,212,0.10),transparent_60%)]" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_90%_60%_at_50%_98%,rgba(16,185,129,0.06),transparent_65%)]" />
          </div>
        </>
      )}

      {/* Centered "Navo OS" Wordmark Harmonized with Wallpaper Colors */}
      <div className="absolute inset-0 flex items-center justify-center px-4 pointer-events-none select-none">
        <div className="inline-flex items-baseline gap-2.5 sm:gap-3.5 text-4xl sm:text-6xl md:text-7xl lg:text-8xl tracking-tight leading-none">
          <span className="font-bold bg-gradient-to-r from-[#0284C7]/50 via-[#2563EB]/45 to-[#7C3AED]/50 dark:from-[#22D3EE]/45 dark:via-[#E0F2FE]/45 dark:to-[#C084FC]/45 bg-clip-text text-transparent drop-shadow-[0_2px_16px_rgba(14,165,233,0.14)] dark:drop-shadow-[0_2px_22px_rgba(34,211,238,0.18)]">
            Navo
          </span>
          <span className="font-light bg-gradient-to-r from-[#2563EB]/45 via-[#6366F1]/40 to-[#9333EA]/45 dark:from-[#7DD3FC]/40 dark:via-[#C084FC]/40 dark:to-[#E879F9]/45 bg-clip-text text-transparent drop-shadow-[0_2px_16px_rgba(124,58,237,0.12)] dark:drop-shadow-[0_2px_22px_rgba(192,132,252,0.16)]">
            OS
          </span>
        </div>
      </div>
    </div>
  );
}
