"use client";

import React from "react";

interface AppIconProps {
  className?: string;
  size?: number;
  variant?: "app" | "glyph";
}

export function AgoraIcon({
  className = "w-6 h-6",
  variant = "app",
}: AppIconProps) {
  const isGlyph = variant === "glyph";
  return (
    <span
      className={`relative inline-flex items-center justify-center overflow-hidden bg-[#1E3B56] select-none ${
        isGlyph ? "rounded-md" : ""
      } ${className}`}
    >
      <img
        src="/assets/aistudio/agora-icon-160.webp"
        alt="Agora"
        width={64}
        height={64}
        loading="eager"
        decoding="sync"
        fetchPriority="high"
        draggable={false}
        className="w-full h-full object-cover object-center scale-[1.40] pointer-events-none select-none"
      />
    </span>
  );
}

export function CoursesIcon({
  className = "w-6 h-6",
  variant = "app",
}: AppIconProps) {
  const isGlyph = variant === "glyph";
  return (
    <span
      className={`relative inline-flex items-center justify-center overflow-hidden bg-white select-none ${
        isGlyph ? "rounded-md ring-1 ring-black/10 dark:ring-white/15" : ""
      } ${className}`}
    >
      <img
        src="/assets/aistudio/courses-icon-160.webp"
        alt="Courses"
        width={64}
        height={64}
        loading="eager"
        decoding="sync"
        fetchPriority="high"
        draggable={false}
        className="w-full h-full object-cover object-center scale-[1.60] pointer-events-none select-none"
      />
    </span>
  );
}

export function ResultsIcon({
  className = "w-6 h-6",
  variant = "app",
}: AppIconProps) {
  const isGlyph = variant === "glyph";
  return (
    <span
      className={`relative inline-flex items-center justify-center overflow-hidden bg-[#2D6846] select-none ${
        isGlyph ? "rounded-md" : ""
      } ${className}`}
    >
      <img
        src="/assets/aistudio/results-icon-160.webp"
        alt="Results"
        width={64}
        height={64}
        loading="eager"
        decoding="sync"
        fetchPriority="high"
        draggable={false}
        className="w-full h-full object-cover object-center scale-[1.48] pointer-events-none select-none"
      />
    </span>
  );
}

export function ExamCenterIcon({
  className = "w-6 h-6",
  variant = "app",
}: AppIconProps) {
  const isGlyph = variant === "glyph";
  return (
    <span
      className={`relative inline-flex items-center justify-center overflow-hidden bg-[#E6EEF5] select-none ${
        isGlyph ? "rounded-md ring-1 ring-black/10 dark:ring-white/15" : ""
      } ${className}`}
    >
      <img
        src="/assets/aistudio/exam-center-icon-160.webp"
        alt="Exam Center"
        width={64}
        height={64}
        loading="eager"
        decoding="sync"
        fetchPriority="high"
        draggable={false}
        className="w-full h-full object-cover object-center scale-[1.12] pointer-events-none select-none"
      />
    </span>
  );
}

export function RoadSignsIcon({
  className = "w-6 h-6",
  variant = "app",
}: AppIconProps) {
  const isGlyph = variant === "glyph";
  return (
    <span
      className={`relative inline-flex items-center justify-center overflow-hidden bg-[#12729D] select-none ${
        isGlyph ? "rounded-md" : ""
      } ${className}`}
    >
      <img
        src="/assets/aistudio/road-signs-icon-160.webp"
        alt="Road Signs"
        width={64}
        height={64}
        loading="eager"
        decoding="sync"
        fetchPriority="high"
        draggable={false}
        className="w-full h-full object-cover object-center scale-[1.15] pointer-events-none select-none"
      />
    </span>
  );
}

export default AgoraIcon;
