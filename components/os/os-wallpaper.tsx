"use client";

import React from "react";

interface OSWallpaperProps {
  className?: string;
}

export function OSWallpaper({ className = "" }: OSWallpaperProps) {
  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 h-full w-full pointer-events-none -z-20 overflow-hidden select-none bg-background transition-colors duration-300 ${className}`}
    >
      {/* Centered "Navo OS" Wordmark (Clean Solid Palette, No Gradient) */}
      <div className="absolute inset-0 flex items-center justify-center px-4 pointer-events-none select-none">
        <div className="inline-flex items-baseline gap-2.5 sm:gap-3.5 text-4xl sm:text-6xl md:text-7xl lg:text-8xl tracking-tight leading-none">
          <span className="font-bold text-zinc-900/20 dark:text-white/20">
            Navo
          </span>
          <span className="font-light text-emerald-600/35 dark:text-emerald-400/30">
            OS
          </span>
        </div>
      </div>
    </div>
  );
}
