"use client";

import React from "react";

interface AgoraIconProps {
  className?: string;
  size?: number;
  variant?: "app" | "glyph";
}

export function AgoraIcon({
  className = "w-6 h-6",
  size = 24,
  variant = "app",
}: AgoraIconProps) {
  if (variant === "glyph") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
      >
        <defs>
          <linearGradient id="agoraWaveGrad" x1="2" y1="4" x2="22" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#2DD4BF" />
          </linearGradient>
        </defs>
        <path
          d="M4.5 11.5C4.5 7.36 7.86 4 12 4C16.14 4 19.5 7.36 19.5 11.5C19.5 15.64 16.14 19 12 19C10.52 19 9.14 18.57 7.98 17.83L4.5 19.5L5.7 16.1C4.94 14.81 4.5 13.21 4.5 11.5Z"
          stroke="url(#agoraWaveGrad)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M3 11.5H6.5L8.2 8.5L10.3 14.5L12 7.5L13.9 14L15.8 9.2L17.3 11.5H21"
          stroke="url(#agoraWaveGrad)"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <span
      className={`relative inline-flex items-center justify-center overflow-hidden bg-[#121D36] select-none ${className}`}
    >
      <img
        src="/assets/aistudio/Gemini_Generated_Image_6d6c0075.jpeg"
        alt="Agora"
        draggable={false}
        className="w-full h-full object-cover object-center scale-[1.38] pointer-events-none select-none"
      />
    </span>
  );
}

export default AgoraIcon;
