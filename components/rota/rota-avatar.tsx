"use client";

import React, { useState } from "react";
import { isValidImageUrl } from "@/lib/rota/types";

interface RotaAvatarProps {
  name: string;
  avatarUrl?: string | null;
  color?: string;
  isBot?: boolean;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<RotaAvatarProps["size"]>, string> = {
  xs: "w-6 h-6",
  sm: "w-7 h-7",
  md: "w-9 h-9",
  lg: "w-12 h-12",
};

interface AvatarLook {
  bg: string;
  skin: string;
  hair: string;
  shirt: string;
  hairStyle: "bob" | "short" | "fade" | "ponytail" | "afro" | "parted" | "bun";
  glasses?: boolean;
  headset?: boolean;
  accent?: string;
}

const BOT_LOOKS: Record<string, AvatarLook> = {
  sofia: {
    bg: "#0F766E",
    skin: "#C68B59",
    hair: "#1E1B18",
    shirt: "#115E59",
    hairStyle: "bob",
    headset: true,
    accent: "#34D399",
  },
  kagabo: {
    bg: "#3B6E8C",
    skin: "#8D5524",
    hair: "#18181B",
    shirt: "#1E3A5F",
    hairStyle: "fade",
    glasses: true,
    headset: true,
    accent: "#38BDF8",
  },
  keza: {
    bg: "#6B5B95",
    skin: "#B57347",
    hair: "#271A15",
    shirt: "#4C3B78",
    hairStyle: "ponytail",
    headset: true,
    accent: "#C084FC",
  },
  mutoni: {
    bg: "#8C4A4A",
    skin: "#A66A3E",
    hair: "#1A1412",
    shirt: "#642E2E",
    hairStyle: "bun",
    headset: true,
    accent: "#FB7185",
  },
  eric: {
    bg: "#3F7D58",
    skin: "#7A4722",
    hair: "#18181B",
    shirt: "#245438",
    hairStyle: "short",
    headset: true,
    accent: "#4ADE80",
  },
  grace: {
    bg: "#2F7B7B",
    skin: "#C99265",
    hair: "#261B16",
    shirt: "#1B5252",
    hairStyle: "afro",
    glasses: true,
    headset: true,
    accent: "#2DD4BF",
  },
  patrick: {
    bg: "#54657A",
    skin: "#9C6136",
    hair: "#1C1917",
    shirt: "#334155",
    hairStyle: "parted",
    headset: true,
    accent: "#94A3B8",
  },
  claudine: {
    bg: "#9E6B32",
    skin: "#B97D4F",
    hair: "#1F1612",
    shirt: "#6B451B",
    hairStyle: "bob",
    glasses: true,
    headset: true,
    accent: "#FBBF24",
  },
};

const SKIN_TONES = ["#8D5524", "#A66A3E", "#C68B59", "#B57347", "#7A4722", "#D4A373"];
const HAIR_TONES = ["#18181B", "#271A15", "#1F1612", "#2C221E", "#111827"];
const SHIRT_TONES = ["#1E293B", "#14532D", "#1E3A5F", "#3F3F46", "#312E81", "#44403C"];
const HAIR_STYLES: AvatarLook["hairStyle"][] = [
  "short",
  "bob",
  "fade",
  "ponytail",
  "afro",
  "parted",
  "bun",
];

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function getAvatarLook(name: string, color?: string, isBot?: boolean): AvatarLook {
  const clean = name.replace(/\s*\(Bot\)$/i, "").trim().toLowerCase();
  if (BOT_LOOKS[clean]) {
    return {
      ...BOT_LOOKS[clean],
      bg: BOT_LOOKS[clean].bg,
      headset: Boolean(isBot || clean === "sofia"),
    };
  }
  const h = hashString(clean || "driver");
  return {
    bg: color || "#3B6E8C",
    skin: SKIN_TONES[h % SKIN_TONES.length],
    hair: HAIR_TONES[(h >> 3) % HAIR_TONES.length],
    shirt: SHIRT_TONES[(h >> 5) % SHIRT_TONES.length],
    hairStyle: HAIR_STYLES[(h >> 7) % HAIR_STYLES.length],
    glasses: (h >> 9) % 4 === 0,
    headset: Boolean(isBot),
    accent: isBot ? "#34D399" : undefined,
  };
}

function renderHairBack(look: AvatarLook) {
  switch (look.hairStyle) {
    case "bob":
      return (
        <path
          d="M 18 33 C 18 16, 46 16, 46 33 L 48 45 C 48 49, 43 49, 42 46 L 42 35 L 22 35 L 22 46 C 21 49, 16 49, 16 45 Z"
          fill={look.hair}
        />
      );
    case "ponytail":
      return (
        <>
          <circle cx="47" cy="24" r="6.5" fill={look.hair} />
          <path d="M 44 26 Q 53 33 49 44 Q 44 42 43 32 Z" fill={look.hair} />
        </>
      );
    case "bun":
      return <circle cx="32" cy="14.5" r="7.5" fill={look.hair} />;
    case "afro":
      return <circle cx="32" cy="26" r="16.5" fill={look.hair} />;
    default:
      return null;
  }
}

function renderHairFront(look: AvatarLook) {
  switch (look.hairStyle) {
    case "bob":
      return (
        <path
          d="M 19 29 C 19 16, 45 16, 45 29 C 43 22, 37 21, 31 23 C 26 24, 22 25, 19 29 Z"
          fill={look.hair}
        />
      );
    case "fade":
      return (
        <path
          d="M 20 27 C 20 17, 44 17, 44 27 L 43 24 C 39 20, 25 20, 21 24 Z"
          fill={look.hair}
        />
      );
    case "parted":
      return (
        <path
          d="M 19 29 C 18 16, 46 15, 45 29 C 43 24, 38 22, 33 22 C 28 22, 23 24, 19 29 Z"
          fill={look.hair}
        />
      );
    case "afro":
      return (
        <path
          d="M 19 27 C 20 18, 44 18, 45 27 C 40 22, 24 22, 19 27 Z"
          fill={look.hair}
        />
      );
    case "ponytail":
    case "bun":
      return (
        <path
          d="M 20 29 C 20 18, 44 18, 44 29 C 40 22, 24 22, 20 29 Z"
          fill={look.hair}
        />
      );
    case "short":
    default:
      return (
        <path
          d="M 20 28 C 20 16.5, 44 16.5, 44 28 C 41 23, 23 23, 20 28 Z"
          fill={look.hair}
        />
      );
  }
}

export function RotaAvatar({
  name,
  avatarUrl,
  color,
  isBot = false,
  size = "md",
  className = "",
}: RotaAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const validUrl = !imgFailed ? isValidImageUrl(avatarUrl) : null;
  const sizeCls = SIZE_CLASSES[size];
  const look = getAvatarLook(name, color, isBot);

  if (validUrl) {
    return (
      <div
        className={`relative rounded-full overflow-hidden shrink-0 border border-border bg-muted ${sizeCls} ${className}`}
      >
        <img
          src={validUrl}
          alt={name}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
          loading="lazy"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative rounded-full overflow-hidden shrink-0 ring-1 ring-black/15 dark:ring-white/15 ${sizeCls} ${className}`}
      style={{ backgroundColor: look.bg }}
      aria-label={name}
      title={name}
    >
      <svg
        viewBox="0 0 64 64"
        className="w-full h-full block"
        aria-hidden="true"
      >
        {/* Soft studio vignette */}
        <circle cx="32" cy="32" r="32" fill={look.bg} />
        <circle cx="32" cy="20" r="24" fill="#FFFFFF" opacity="0.09" />

        {/* Back hair layer */}
        {renderHairBack(look)}

        {/* Shoulders / collar */}
        <path
          d="M 11 64 C 13 49, 22 45, 32 45 C 42 45, 51 49, 53 64 Z"
          fill={look.shirt}
        />
        <path
          d="M 25 45.5 Q 32 51 39 45.5 L 36 41.5 L 28 41.5 Z"
          fill="#FFFFFF"
          opacity="0.18"
        />

        {/* Neck */}
        <rect x="27.5" y="38.5" width="9" height="8" rx="3.5" fill={look.skin} />
        <path d="M 27.5 39 Q 32 43 36.5 39 Z" fill="#000000" opacity="0.14" />

        {/* Ears */}
        <circle cx="19.5" cy="31.5" r="3.2" fill={look.skin} />
        <circle cx="44.5" cy="31.5" r="3.2" fill={look.skin} />

        {/* Face */}
        <ellipse cx="32" cy="30.5" rx="12.2" ry="13.2" fill={look.skin} />

        {/* Soft cheeks */}
        <ellipse cx="25.2" cy="34.2" rx="2.4" ry="1.3" fill="#E11D48" opacity="0.18" />
        <ellipse cx="38.8" cy="34.2" rx="2.4" ry="1.3" fill="#E11D48" opacity="0.18" />

        {/* Front hair layer */}
        {renderHairFront(look)}

        {/* Eyes & eyebrows */}
        <path
          d="M 24.5 27.6 Q 27 26.2 29.2 27.4"
          fill="none"
          stroke={look.hair}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M 34.8 27.4 Q 37 26.2 39.5 27.6"
          fill="none"
          stroke={look.hair}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="27" cy="30.8" r="1.7" fill="#18181B" />
        <circle cx="37" cy="30.8" r="1.7" fill="#18181B" />
        <circle cx="27.5" cy="30.2" r="0.55" fill="#FFFFFF" />
        <circle cx="37.5" cy="30.2" r="0.55" fill="#FFFFFF" />

        {/* Glasses if applicable */}
        {look.glasses && (
          <g fill="none" stroke="#18181B" strokeWidth="1.5">
            <rect x="22.8" y="28.3" width="7.8" height="5.4" rx="2.2" fill="rgba(255,255,255,0.12)" />
            <rect x="33.4" y="28.3" width="7.8" height="5.4" rx="2.2" fill="rgba(255,255,255,0.12)" />
            <line x1="30.6" y1="30.8" x2="33.4" y2="30.8" />
          </g>
        )}

        {/* Friendly smile */}
        <path
          d="M 28.4 36.2 Q 32 39 35.6 36.2"
          fill="none"
          stroke="#431407"
          strokeWidth="1.6"
          strokeLinecap="round"
        />

        {/* Sleek bot headset with subtle glowing indicator dot */}
        {look.headset && (
          <g>
            <path
              d="M 18 29 C 18 15, 46 15, 46 29"
              fill="none"
              stroke="#E4E4E7"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <rect x="15.5" y="28" width="4.8" height="8" rx="2.4" fill="#18181B" stroke="#E4E4E7" strokeWidth="1.2" />
            <rect x="43.7" y="28" width="4.8" height="8" rx="2.4" fill="#18181B" stroke="#E4E4E7" strokeWidth="1.2" />
            <path
              d="M 45 35 Q 42 40 36.5 39.2"
              fill="none"
              stroke="#E4E4E7"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <circle cx="35.8" cy="39.2" r="2" fill={look.accent || "#34D399"} />
          </g>
        )}
      </svg>
    </div>
  );
}
