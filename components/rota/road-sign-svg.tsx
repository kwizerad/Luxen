"use client";

import React from "react";
import { motion, useReducedMotion } from "framer-motion";

export function RotaAppIcon({ className = "w-9 h-9" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="14" fill="#18181B" />
      <circle cx="32" cy="34" r="26.5" fill="#18181B" stroke="#52525B" strokeWidth="2.5" />
      <path d="M32 7.5 A26.5 26.5 0 0 1 54.95 20.75 L32 34 Z" fill="#22C55E" />
      <path d="M54.95 20.75 A26.5 26.5 0 0 1 54.95 47.25 L32 34 Z" fill="#3B6E8C" />
      <path d="M54.95 47.25 A26.5 26.5 0 0 1 32 60.5 L32 34 Z" fill="#F59E0B" />
      <path d="M32 60.5 A26.5 26.5 0 0 1 9.05 47.25 L32 34 Z" fill="#8C4A4A" />
      <path d="M9.05 47.25 A26.5 26.5 0 0 1 9.05 20.75 L32 34 Z" fill="#6B5B95" />
      <path d="M9.05 20.75 A26.5 26.5 0 0 1 32 7.5 L32 34 Z" fill="#2F7B7B" />
      <circle cx="32" cy="34" r="9" fill="#09090B" stroke="#F4F4F5" strokeWidth="2.5" />
      <polygon points="32,14 25,3 39,3" fill="#F4F4F5" stroke="#09090B" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

export function RoadSignSvg({
  signId,
  className = "w-24 h-24",
}: {
  signId: string;
  className?: string;
}) {
  switch (signId) {
    case "stop":
      return (
        <svg viewBox="0 0 100 100" className={className} role="img" aria-label="Stop road sign">
          <polygon
            points="31,8 69,8 92,31 92,69 69,92 31,92 8,69 8,31"
            fill="#DC2626"
            stroke="#F4F4F5"
            strokeWidth="4"
          />
          <text
            x="50"
            y="57"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="24"
            fontWeight="800"
            fontFamily="system-ui, sans-serif"
            letterSpacing="1"
          >
            STOP
          </text>
        </svg>
      );

    case "yield":
      return (
        <svg viewBox="0 0 100 100" className={className} role="img" aria-label="Yield road sign">
          <polygon
            points="10,16 90,16 50,88"
            fill="#F8FAFC"
            stroke="#DC2626"
            strokeWidth="10"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "no_entry":
      return (
        <svg viewBox="0 0 100 100" className={className} role="img" aria-label="No entry road sign">
          <circle cx="50" cy="50" r="42" fill="#DC2626" stroke="#F4F4F5" strokeWidth="3" />
          <rect x="20" y="42" width="60" height="16" rx="2" fill="#FFFFFF" />
        </svg>
      );

    case "speed_50":
    case "speed_30": {
      const val = signId === "speed_30" ? "30" : "50";
      return (
        <svg viewBox="0 0 100 100" className={className} role="img" aria-label={`Speed limit ${val} sign`}>
          <circle cx="50" cy="50" r="41" fill="#F8FAFC" stroke="#DC2626" strokeWidth="10" />
          <text
            x="50"
            y="60"
            textAnchor="middle"
            fill="#0F172A"
            fontSize="34"
            fontWeight="800"
            fontFamily="system-ui, sans-serif"
          >
            {val}
          </text>
        </svg>
      );
    }

    case "no_overtaking":
      return (
        <svg viewBox="0 0 100 100" className={className} role="img" aria-label="No overtaking road sign">
          <circle cx="50" cy="50" r="41" fill="#F8FAFC" stroke="#DC2626" strokeWidth="10" />
          {/* Left red car */}
          <rect x="25" y="46" width="21" height="14" rx="3" fill="#DC2626" />
          <path d="M28 46 L31 38 L40 38 L43 46 Z" fill="#DC2626" />
          <rect x="27" y="60" width="4" height="5" rx="1" fill="#DC2626" />
          <rect x="40" y="60" width="4" height="5" rx="1" fill="#DC2626" />
          {/* Right black car */}
          <rect x="54" y="46" width="21" height="14" rx="3" fill="#0F172A" />
          <path d="M57 46 L60 38 L69 38 L72 46 Z" fill="#0F172A" />
          <rect x="56" y="60" width="4" height="5" rx="1" fill="#0F172A" />
          <rect x="69" y="60" width="4" height="5" rx="1" fill="#0F172A" />
        </svg>
      );

    case "pedestrian":
      return (
        <svg viewBox="0 0 100 100" className={className} role="img" aria-label="Pedestrian crossing sign">
          <polygon
            points="50,12 90,84 10,84"
            fill="#F8FAFC"
            stroke="#DC2626"
            strokeWidth="8"
            strokeLinejoin="round"
          />
          <circle cx="50" cy="40" r="4.5" fill="#0F172A" />
          <path d="M50 45 L50 60 M50 48 L41 56 M50 48 L59 55 M50 60 L43 72 M50 60 L58 72" stroke="#0F172A" strokeWidth="4" strokeLinecap="round" />
          <rect x="31" y="75" width="7" height="3" fill="#0F172A" />
          <rect x="43" y="75" width="7" height="3" fill="#0F172A" />
          <rect x="55" y="75" width="7" height="3" fill="#0F172A" />
          <rect x="67" y="75" width="7" height="3" fill="#0F172A" />
        </svg>
      );

    case "roundabout":
      return (
        <svg viewBox="0 0 100 100" className={className} role="img" aria-label="Roundabout mandatory sign">
          <circle cx="50" cy="50" r="42" fill="#2563EB" stroke="#F8FAFC" strokeWidth="3" />
          <path d="M50 26 A24 24 0 0 1 72 44" fill="none" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
          <polygon points="75,49 66,42 77,39" fill="#FFFFFF" />
          <path d="M69 63 A24 24 0 0 1 36 70" fill="none" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
          <polygon points="31,66 42,67 35,76" fill="#FFFFFF" />
          <path d="M27 52 A24 24 0 0 1 42 28" fill="none" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
          <polygon points="48,25 40,33 38,22" fill="#FFFFFF" />
        </svg>
      );

    case "slippery":
      return (
        <svg viewBox="0 0 100 100" className={className} role="img" aria-label="Slippery road warning sign">
          <polygon
            points="50,12 90,84 10,84"
            fill="#F8FAFC"
            stroke="#DC2626"
            strokeWidth="8"
            strokeLinejoin="round"
          />
          <rect x="37" y="46" width="26" height="12" rx="3" fill="#0F172A" />
          <path d="M41 46 L44 38 L56 38 L59 46 Z" fill="#0F172A" />
          <path d="M38 62 Q43 66 39 70 T40 77" fill="none" stroke="#0F172A" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M58 62 Q63 66 59 70 T60 77" fill="none" stroke="#0F172A" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      );

    case "traffic_lights":
      return (
        <svg viewBox="0 0 100 100" className={className} role="img" aria-label="Traffic lights ahead sign">
          <polygon
            points="50,12 90,84 10,84"
            fill="#F8FAFC"
            stroke="#DC2626"
            strokeWidth="8"
            strokeLinejoin="round"
          />
          <rect x="40" y="34" width="20" height="42" rx="4" fill="#0F172A" />
          <circle cx="50" cy="43" r="4.8" fill="#DC2626" />
          <circle cx="50" cy="55" r="4.8" fill="#F59E0B" />
          <circle cx="50" cy="67" r="4.8" fill="#22C55E" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 100 100" className={className} role="img" aria-label="Road sign">
          <polygon
            points="50,12 90,84 10,84"
            fill="#F8FAFC"
            stroke="#DC2626"
            strokeWidth="8"
            strokeLinejoin="round"
          />
          <rect x="46" y="38" width="8" height="24" rx="2" fill="#0F172A" />
          <circle cx="50" cy="71" r="4.5" fill="#0F172A" />
        </svg>
      );
  }
}

export function SpeedLimitTimerSign({
  seconds,
  maxSeconds = 30,
  size = "md",
  className = "w-14 h-14",
}: {
  seconds: number;
  maxSeconds?: number;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  const safeSeconds = Math.max(0, Math.ceil(seconds));
  const safeMax = Math.max(1, maxSeconds);
  const ratio = Math.max(0, Math.min(1, safeSeconds / safeMax));
  const urgent = safeSeconds <= 5 && safeSeconds > 0;
  const critical = safeSeconds <= 3;

  // Inner progress arc sitting neatly inside the red ring
  const arcRadius = 35.5;
  const circumference = 2 * Math.PI * arcRadius;
  const dashOffset = circumference * (1 - ratio);

  // Dead-center HTML typography sizing tuned for 1, 2, or 3 digits
  const digitCount = String(safeSeconds).length;
  const digitSizeClass =
    size === "sm"
      ? digitCount >= 3
        ? "text-[13px]"
        : digitCount === 2
        ? "text-[18px]"
        : "text-[21px]"
      : size === "lg"
      ? digitCount >= 3
        ? "text-[20px]"
        : digitCount === 2
        ? "text-[28px]"
        : "text-[34px]"
      : digitCount >= 3
      ? "text-[16px] sm:text-[18px]"
      : digitCount === 2
      ? "text-[22px] sm:text-[26px]"
      : "text-[26px] sm:text-[30px]";

  return (
    <motion.div
      animate={
        urgent && !prefersReduced
          ? { scale: [1, 1.07, 1], rotate: [0, -2, 2, 0] }
          : { scale: 1, rotate: 0 }
      }
      transition={
        urgent && !prefersReduced
          ? { duration: 0.75, ease: "easeInOut", repeat: Infinity }
          : { duration: 0.18 }
      }
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      role="timer"
      aria-live="polite"
      aria-label={`${safeSeconds} seconds remaining`}
    >
      <svg
        viewBox="0 0 100 100"
        className="w-full h-full block drop-shadow-[0_4px_10px_rgba(0,0,0,0.38)]"
        aria-hidden="true"
      >
        {/* Outer thin black sign border */}
        <circle cx="50" cy="50" r="49" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.8" />
        {/* Crisp white outer safety margin */}
        <circle cx="50" cy="50" r="46.5" fill="#FFFFFF" />
        {/* Thick regulatory speed-limit red ring */}
        <circle
          cx="50"
          cy="50"
          r="40.5"
          fill="#FFFFFF"
          stroke={critical ? "#EF4444" : "#DC2626"}
          strokeWidth="11.5"
          className="transition-[stroke] duration-200"
        />
        {/* Subtle draining gauge arc along the inner edge of the red ring */}
        <circle
          cx="50"
          cy="50"
          r={arcRadius}
          fill="none"
          stroke="rgba(15, 23, 42, 0.14)"
          strokeWidth="2.6"
        />
        <circle
          cx="50"
          cy="50"
          r={arcRadius}
          fill="none"
          stroke={critical ? "#B91C1C" : "#0F172A"}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform="rotate(-90 50 50)"
          className="transition-[stroke-dashoffset,stroke] duration-200 ease-linear"
          opacity={ratio < 1 ? 0.55 : 0.25}
        />
        {/* Glossy enamel top reflection */}
        <path
          d="M 20 34 A 34 34 0 0 1 80 34 A 42 22 0 0 0 20 34 Z"
          fill="rgba(255,255,255,0.42)"
        />
      </svg>

      {/* Pixel-perfect centered countdown numeral across all browsers & OS fonts */}
      <span
        className={`pointer-events-none absolute inset-0 flex items-center justify-center font-black leading-none tracking-tight tabular-nums transition-colors duration-200 ${digitSizeClass} ${
          critical ? "text-red-600" : "text-slate-950"
        }`}
        aria-hidden="true"
      >
        {safeSeconds}
      </span>
    </motion.div>
  );
}

/**
 * Blue circular mandatory road sign matching Playroom:
 * three rotating roundabout arrows around a crisp white open-room keyhole hub.
 */
export function PlayroomRoadSign({ className = "w-full h-full" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      role="img"
      aria-label="Playroom roundabout traffic sign with key hub"
    >
      <defs>
        <radialGradient id="rotaPlayroomBlue" cx="45%" cy="32%" r="72%">
          <stop offset="0%" stopColor="#0C68C8" />
          <stop offset="100%" stopColor="#004494" />
        </radialGradient>
      </defs>
      {/* Thin dark sign rim & white safety border */}
      <circle cx="50" cy="50" r="49" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.6" />
      {/* Highway blue mandatory sign face */}
      <circle cx="50" cy="50" r="44.5" fill="url(#rotaPlayroomBlue)" />

      {/* Three bold white rotating roundabout arrows */}
      <g fill="none" stroke="#FFFFFF" strokeWidth="5.4" strokeLinecap="butt">
        <path d="M 38.5 19.8 A 32 32 0 0 1 73.8 29.8" />
        <path d="M 79.4 40.2 A 32 32 0 0 1 60.5 80.2" />
        <path d="M 48.2 81.9 A 32 32 0 0 1 18.8 46.8" />
      </g>
      <g fill="#FFFFFF">
        {/* Top-right arrow head */}
        <polygon points="78.8,37.8 66.2,32.2 77.4,24.4" />
        {/* Bottom arrow head */}
        <polygon points="53.6,81.8 64.2,71.2 66.8,84.4" />
        {/* Left-top arrow head */}
        <polygon points="19.6,39.2 12.2,51.6 25.8,50.8" />
      </g>

      {/* Center room / keyhole emblem */}
      <g fill="#FFFFFF">
        <circle cx="50" cy="44" r="9.5" />
        <path d="M 43.2 49.5 L 56.8 49.5 L 59.5 64.5 Q 59.8 66.5 57.6 66.5 L 42.4 66.5 Q 40.2 66.5 40.5 64.5 Z" />
      </g>
      <circle cx="50" cy="44" r="3.4" fill="#00499E" />
      <rect x="48.5" y="45.5" width="3" height="10" rx="1.2" fill="#00499E" />

      {/* Glossy enamel top reflection */}
      <path
        d="M 16 36 A 38 38 0 0 1 84 36 A 48 24 0 0 0 16 36 Z"
        fill="rgba(255,255,255,0.16)"
      />
    </svg>
  );
}

/**
 * Red-ring white regulatory circular road sign matching Play with Friends:
 * classic geometric black road-sign people standing together side-by-side.
 */
export function FriendsRoadSign({ className = "w-full h-full" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      role="img"
      aria-label="Play with Friends circular road sign with people pictogram"
    >
      {/* Thin dark sign rim & crisp white safety border */}
      <circle cx="50" cy="50" r="49" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.6" />
      {/* Thick regulatory traffic-red ring */}
      <circle cx="50" cy="50" r="40.5" fill="#FFFFFF" stroke="#DC2626" strokeWidth="11" />

      {/* Classic flat-black road-sign friend silhouettes */}
      <g fill="#0F172A">
        {/* Left friend (standing facing forward) */}
        <circle cx="37.5" cy="34.5" r="5.6" />
        <path d="M 31.2 42.2 Q 37.5 40.4 43.8 42.2 L 45.2 55.8 Q 45.3 58 43.1 58 L 42.1 58 L 42.1 70.6 Q 42.1 73 39.7 73 Q 37.6 73 37.6 70.6 L 37.6 60.2 L 37.4 60.2 L 37.4 70.6 Q 37.4 73 35.2 73 Q 32.9 73 32.9 70.6 L 32.9 58 L 31.9 58 Q 29.7 58 29.8 55.8 Z" />
        {/* Friendly arm link between the two figures */}
        <path
          d="M 31 44.5 Q 27.5 49.5 28.8 56"
          fill="none"
          stroke="#0F172A"
          strokeWidth="4.2"
          strokeLinecap="round"
        />

        {/* Right friend (slightly taller, waving arm) */}
        <circle cx="62" cy="32.5" r="6" />
        <path d="M 55.2 40.6 Q 62 38.8 68.8 40.6 L 69.8 56 Q 69.8 58 67.6 58 L 66.8 58 L 66.8 70.6 Q 66.8 73 64.4 73 Q 62.2 73 62.2 70.6 L 62.2 60 L 61.8 60 L 61.8 70.6 Q 61.8 73 59.5 73 Q 57.2 73 57.2 70.6 L 57.2 58 L 56.4 58 Q 54.2 58 54.2 56 Z" />
        {/* Raised welcoming wave arm */}
        <path
          d="M 67.8 43.8 Q 73.2 40.8 75.5 34.5"
          fill="none"
          stroke="#0F172A"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        {/* Connecting shoulder arm in the middle */}
        <path
          d="M 43.6 45 Q 49.8 48.2 55.6 43.5"
          fill="none"
          stroke="#0F172A"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </g>

      {/* Glossy enamel top reflection */}
      <path
        d="M 19 34 A 35 35 0 0 1 81 34 A 42 22 0 0 0 19 34 Z"
        fill="rgba(255,255,255,0.34)"
      />
    </svg>
  );
}

/**
 * Red-border white warning triangle road sign matching Solo vs Bot (Sofia):
 * classic triangular warning sign shape housing a bold geometric robot pictogram.
 */
export function BotRoadSign({ className = "w-full h-full" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 94"
      className={className}
      role="img"
      aria-label="Bot warning triangle road sign"
    >
      {/* Outer thin dark rim */}
      <path
        d="M 45.2 6.8 Q 50 -0.8 54.8 6.8 L 96.4 81.2 Q 100.4 89 91.5 89 L 8.5 89 Q -0.4 89 3.6 81.2 Z"
        fill="#FFFFFF"
        stroke="#0F172A"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {/* Classic traffic-red warning triangle border */}
      <path
        d="M 50 11 L 90.5 82.5 L 9.5 82.5 Z"
        fill="#FFFFFF"
        stroke="#DC2626"
        strokeWidth="9.5"
        strokeLinejoin="round"
      />

      {/* Geometric road-sign style friendly Bot pictogram */}
      <g fill="#0F172A">
        {/* Antenna stem + ball */}
        <rect x="48.3" y="34" width="3.4" height="7" rx="1.5" />
        <circle cx="50" cy="31.5" r="3.4" />
        {/* Side audio ears */}
        <rect x="31.5" y="45.5" width="4" height="9" rx="2" />
        <rect x="64.5" y="45.5" width="4" height="9" rx="2" />
        {/* Rounded robot head */}
        <rect x="35" y="40.5" width="30" height="20" rx="5.5" />
        {/* White visor eyes & clean speaker smile */}
        <circle cx="43.8" cy="48.2" r="3.1" fill="#FFFFFF" />
        <circle cx="56.2" cy="48.2" r="3.1" fill="#FFFFFF" />
        <path
          d="M 43.2 54.8 Q 50 57.6 56.8 54.8"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        {/* Neck */}
        <rect x="46.2" y="60.5" width="7.6" height="3.8" />
        {/* Compact robot shoulders/torso */}
        <path d="M 33 74.5 Q 33 64 43 64 L 57 64 Q 67 64 67 74.5 L 67 76.2 Q 67 77.5 65.4 77.5 L 34.6 77.5 Q 33 77.5 33 76.2 Z" />
        {/* Chest dial detail */}
        <circle cx="50" cy="70.5" r="2.6" fill="#FFFFFF" />
        <circle cx="42" cy="70.5" r="1.4" fill="#FFFFFF" opacity="0.85" />
        <circle cx="58" cy="70.5" r="1.4" fill="#FFFFFF" opacity="0.85" />
      </g>
    </svg>
  );
}

export function RotaCarBadge({
  color = "#3B6E8C",
  className = "w-8 h-4",
}: {
  color?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 64 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Shadow */}
      <ellipse cx="32" cy="28" rx="26" ry="2.6" fill="rgba(0,0,0,0.28)" />
      {/* Body */}
      <path
        d="M6 21 C6 17 8 15 13 14 L20 7.5 C22 5.8 25 5 30 5 L41 5 C45 5 48 7 51 11 L57 13 C60 14 61 16 61 19 L61 22 C61 23.5 59.8 24.5 58 24.5 L8 24.5 C6.8 24.5 6 23.5 6 22 Z"
        fill={color}
        stroke="#0F172A"
        strokeWidth="1.8"
      />
      {/* Cabin glass */}
      <path
        d="M21.5 13 L25.5 8 L40.5 8 L45.5 13 Z"
        fill="#E2E8F0"
        stroke="#0F172A"
        strokeWidth="1.2"
      />
      {/* Headlight */}
      <rect x="57" y="15.5" width="3.5" height="3" rx="1" fill="#FBBF24" />
      {/* Wheels */}
      <circle cx="17" cy="24.5" r="5" fill="#18181B" stroke="#F8FAFC" strokeWidth="1.5" />
      <circle cx="17" cy="24.5" r="1.8" fill="#94A3B8" />
      <circle cx="48" cy="24.5" r="5" fill="#18181B" stroke="#F8FAFC" strokeWidth="1.5" />
      <circle cx="48" cy="24.5" r="1.8" fill="#94A3B8" />
    </svg>
  );
}

export function CheckeredFlagIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="4" y="4" width="2.8" height="24" rx="1.4" fill="currentColor" />
      <g transform="translate(8,5)">
        <rect x="0" y="0" width="5" height="4.5" fill="#0F172A" />
        <rect x="5" y="0" width="5" height="4.5" fill="#F8FAFC" />
        <rect x="10" y="0" width="5" height="4.5" fill="#0F172A" />
        <rect x="15" y="0" width="5" height="4.5" fill="#F8FAFC" />

        <rect x="0" y="4.5" width="5" height="4.5" fill="#F8FAFC" />
        <rect x="5" y="4.5" width="5" height="4.5" fill="#0F172A" />
        <rect x="10" y="4.5" width="5" height="4.5" fill="#F8FAFC" />
        <rect x="15" y="4.5" width="5" height="4.5" fill="#0F172A" />

        <rect x="0" y="9" width="5" height="4.5" fill="#0F172A" />
        <rect x="5" y="9" width="5" height="4.5" fill="#F8FAFC" />
        <rect x="10" y="9" width="5" height="4.5" fill="#0F172A" />
        <rect x="15" y="9" width="5" height="4.5" fill="#F8FAFC" />
        <rect
          x="0"
          y="0"
          width="20"
          height="13.5"
          rx="1.5"
          fill="none"
          stroke="#475569"
          strokeWidth="1.2"
        />
      </g>
    </svg>
  );
}


