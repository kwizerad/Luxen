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
        src="/assets/aistudio/Gemini_Generated_Image_owwfqcowwfqcowwf_37fd5879.jpeg"
        alt="Agora"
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
        src="/assets/aistudio/Gemini_Generated_Image_4oyncb4oyncb4oyn_2d44c498.jpeg"
        alt="Courses"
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
        src="/assets/aistudio/Gemini_Generated_Image_vgp90bvgp90bvgp9_bcbb455f.jpeg"
        alt="Results"
        draggable={false}
        className="w-full h-full object-cover object-center scale-[1.48] pointer-events-none select-none"
      />
    </span>
  );
}

export default AgoraIcon;
