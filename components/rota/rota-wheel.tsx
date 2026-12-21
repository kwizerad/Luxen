"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { RotaPlayer, RotaSpinState } from "@/lib/rota/types";
import { rotaAudio } from "@/lib/rota/audio";
import { RotaAvatar } from "./rota-avatar";
import { Sparkles, RotateCw } from "lucide-react";

interface RotaWheelProps {
  players: RotaPlayer[];
  spin: RotaSpinState | null;
  activePlayerId: string | null;
  isSpinningPhase: boolean;
  canSpin: boolean;
  spinLabel: string;
  spinningLabel: string;
  waitingLabel: string;
  onSpin: () => void;
  onSpinComplete: (nonce: number) => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeSlice(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? "0" : "1";
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`;
}

function shortName(name: string): string {
  const clean = name.replace(/\s*\(Bot\)$/i, "").trim();
  if (clean.length <= 12) return clean;
  return `${clean.slice(0, 10)}…`;
}

// Dramatic game-show curve: tiny anticipation pullback -> explosive surge -> tense quartic coast
function dramaticSpinEase(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (t < 0.07) {
    const p = t / 0.07;
    return -0.018 * Math.sin(p * Math.PI);
  }
  const u = (t - 0.07) / 0.93;
  return 1 - Math.pow(1 - u, 4);
}

export function RotaWheel({
  players,
  spin,
  activePlayerId,
  isSpinningPhase,
  canSpin,
  spinLabel,
  spinningLabel,
  waitingLabel,
  onSpin,
  onSpinComplete,
}: RotaWheelProps) {
  const prefersReduced = useReducedMotion();
  const spinNonce = spin?.nonce ?? null;
  const spinTargetAngle = spin?.targetAngle ?? 0;
  const spinDurationMs = spin?.durationMs ?? 4200;

  const wheelElRef = useRef<HTMLDivElement | null>(null);
  const clapperElRef = useRef<HTMLDivElement | null>(null);
  const currentAngleRef = useRef<number>(
    isSpinningPhase && spinNonce !== null ? spinTargetAngle - 1980 : spinTargetAngle
  );
  // Track completed nonce separately so React 18 StrictMode double-mount NEVER permanently kills a spin!
  const completedNonceRef = useRef<number | null>(null);
  const activeRafRef = useRef<number>(0);
  const completeTimerRef = useRef<number>(0);
  const lastPegRef = useRef<number>(-1);
  const clapperTiltRef = useRef<number>(0);
  const playersCountRef = useRef<number>(players.length);
  playersCountRef.current = players.length;
  const onSpinCompleteRef = useRef(onSpinComplete);
  onSpinCompleteRef.current = onSpinComplete;

  const [animating, setAnimating] = useState(Boolean(isSpinningPhase && spinNonce !== null));
  const [landedPulse, setLandedPulse] = useState(false);
  const [lightStep, setLightStep] = useState(0);

  const slices = useMemo(() => {
    const count = Math.max(1, players.length);
    const sliceAngle = 360 / count;
    return players.map((player, idx) => ({
      player,
      idx,
      startAngle: idx * sliceAngle,
      endAngle: (idx + 1) * sliceAngle,
      midAngle: idx * sliceAngle + sliceAngle / 2,
      path: describeSlice(170, 170, 146, idx * sliceAngle, (idx + 1) * sliceAngle),
    }));
  }, [players]);

  const pegs = useMemo(() => {
    const pegCount = Math.max(10, players.length * 4);
    const step = 360 / pegCount;
    return Array.from({ length: pegCount }, (_, i) => ({
      ...polarToCartesian(170, 170, 152, i * step),
      idx: i,
    }));
  }, [players.length]);

  const rimBulbs = useMemo(() => {
    const count = 16;
    const step = 360 / count;
    return Array.from({ length: count }, (_, i) => ({
      ...polarToCartesian(170, 170, 161, i * step),
      idx: i,
    }));
  }, []);

  // Gentle sequential chase lights while spinning
  useEffect(() => {
    if (!animating) return;
    const id = window.setInterval(() => {
      setLightStep((s) => (s + 1) % 4);
    }, 110);
    return () => window.clearInterval(id);
  }, [animating]);

  // StrictMode-safe, poll-proof wheel animation loop mutating DOM transform directly at 60-120fps
  useEffect(() => {
    if (spinNonce === null || !isSpinningPhase) {
      if (wheelElRef.current) {
        wheelElRef.current.style.transform = `rotate(${spinTargetAngle}deg)`;
      }
      currentAngleRef.current = spinTargetAngle;
      setAnimating(false);
      return;
    }

    if (completedNonceRef.current === spinNonce) {
      if (wheelElRef.current) {
        wheelElRef.current.style.transform = `rotate(${spinTargetAngle}deg)`;
      }
      currentAngleRef.current = spinTargetAngle;
      setAnimating(false);
      return;
    }

    const startAngle = spinTargetAngle - 1980; // Always 5.5 dramatic full spins forward
    const targetAngle = spinTargetAngle;
    const durationMs = prefersReduced ? 1600 : Math.max(2800, spinDurationMs);
    const startTime = performance.now();
    const pegCount = Math.max(10, playersCountRef.current * 4);
    const pegStep = 360 / pegCount;
    let cancelled = false;

    currentAngleRef.current = startAngle;
    lastPegRef.current = -1;
    clapperTiltRef.current = 0;

    if (wheelElRef.current) {
      wheelElRef.current.style.transform = `rotate(${startAngle}deg)`;
    }

    setAnimating(true);
    setLandedPulse(false);

    const tick = (now: number) => {
      if (cancelled) return;
      const elapsed = now - startTime;
      const t = Math.max(0, Math.min(1, elapsed / durationMs));
      const eased = dramaticSpinEase(t);
      const nextAngle = startAngle + (targetAngle - startAngle) * eased;
      currentAngleRef.current = nextAngle;

      if (wheelElRef.current) {
        wheelElRef.current.style.transform = `rotate(${nextAngle}deg)`;
      }

      const peg = Math.floor(nextAngle / pegStep);
      if (peg !== lastPegRef.current && t > 0.07 && t < 0.99) {
        lastPegRef.current = peg;
        if (!prefersReduced) {
          rotaAudio.playTick();
          const speedFactor = Math.max(0.32, 1 - t);
          clapperTiltRef.current = -22 * speedFactor - 6;
        }
      } else {
        clapperTiltRef.current =
          Math.abs(clapperTiltRef.current) < 0.4 ? 0 : clapperTiltRef.current * 0.72;
      }

      if (clapperElRef.current) {
        clapperElRef.current.style.transform = `translateX(-50%) rotate(${clapperTiltRef.current}deg)`;
      }

      if (t < 1) {
        activeRafRef.current = requestAnimationFrame(tick);
      } else {
        activeRafRef.current = 0;
        completedNonceRef.current = spinNonce;
        currentAngleRef.current = targetAngle;
        if (wheelElRef.current) {
          wheelElRef.current.style.transform = `rotate(${targetAngle}deg)`;
        }
        if (clapperElRef.current) {
          clapperElRef.current.style.transform = "translateX(-50%) rotate(0deg)";
        }
        setAnimating(false);
        setLandedPulse(true);
        rotaAudio.playLand();
        completeTimerRef.current = window.setTimeout(() => {
          completeTimerRef.current = 0;
          if (!cancelled) {
            onSpinCompleteRef.current(spinNonce);
          }
        }, prefersReduced ? 280 : 650);
      }
    };

    activeRafRef.current = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (activeRafRef.current) {
        cancelAnimationFrame(activeRafRef.current);
        activeRafRef.current = 0;
      }
      if (completeTimerRef.current) {
        window.clearTimeout(completeTimerRef.current);
        completeTimerRef.current = 0;
      }
    };
  }, [spinNonce, spinTargetAngle, spinDurationMs, isSpinningPhase, prefersReduced]);

  const highlightedPlayer = players.find((p) => p.id === activePlayerId);

  return (
    <div className="flex flex-col items-center justify-center gap-6 w-full py-2">
      <motion.div
        animate={landedPulse && !prefersReduced ? { scale: [1, 1.045, 1] } : { scale: 1 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-[300px] sm:w-[360px] md:w-[388px] aspect-square select-none"
      >
        {/* Grounded spotlight shadow directly underneath the wheel */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-3 left-1/2 -translate-x-1/2 w-[72%] h-7 rounded-full bg-black/40 dark:bg-black/70 blur-xl"
        />

        {/* Stationary game-show marquee frame + alternating chase bulbs */}
        <svg
          viewBox="0 0 340 340"
          className="pointer-events-none absolute inset-0 w-full h-full z-10"
          aria-hidden="true"
        >
          <circle
            cx="170"
            cy="170"
            r="167"
            fill="none"
            stroke="#09090B"
            strokeWidth="5"
          />
          <circle
            cx="170"
            cy="170"
            r="161"
            fill="none"
            stroke="#27272A"
            strokeWidth="12"
          />
          <circle
            cx="170"
            cy="170"
            r="154"
            fill="none"
            stroke="#52525B"
            strokeWidth="2"
            opacity="0.85"
          />
          {rimBulbs.map((b) => {
            const lit = animating ? b.idx % 4 === lightStep : b.idx % 2 === 0;
            return (
              <circle
                key={b.idx}
                cx={b.x}
                cy={b.y}
                r={lit ? 3.8 : 2.8}
                fill={lit ? "#F4F4F5" : "#52525B"}
                opacity={lit ? 0.95 : 0.55}
              />
            );
          })}
        </svg>

        {/* Spring-loaded matte clapper pointer */}
        <div
          ref={clapperElRef}
          className="absolute -top-3 left-1/2 z-30 pointer-events-none origin-[50%_10px]"
          style={{ transform: "translateX(-50%) rotate(0deg)" }}
          aria-hidden="true"
        >
          <svg
            width="42"
            height="46"
            viewBox="0 0 42 46"
            className="drop-shadow-[0_6px_10px_rgba(0,0,0,0.45)]"
          >
            <polygon
              points="21,43 5,8 37,8"
              fill="#F4F4F5"
              stroke="#09090B"
              strokeWidth="3.5"
              strokeLinejoin="round"
            />
            <circle cx="21" cy="11" r="4" fill="#09090B" />
          </svg>
        </div>

        {/* GPU-composited rotating wheel layer (mutated directly in rAF for zero-jank spinning) */}
        <div
          ref={wheelElRef}
          className="absolute inset-0 w-full h-full will-change-transform"
          style={{
            transform: `rotate(${currentAngleRef.current}deg)`,
            transformOrigin: "50% 50%",
          }}
        >
          <svg
            viewBox="0 0 340 340"
            className="w-full h-full block drop-shadow-[0_12px_24px_rgba(0,0,0,0.38)]"
            role="img"
            aria-label="Rota player selection wheel"
          >
            {/* Dark rim base */}
            <circle cx="170" cy="170" r="151" fill="#09090B" />

            {/* Player slices */}
            {slices.map(({ player, path, midAngle }) => {
              const labelPos = polarToCartesian(170, 170, 96, midAngle);
              const isSelected = !animating && activePlayerId === player.id;
              return (
                <g key={player.id}>
                  <path
                    d={path}
                    fill={player.color}
                    opacity={!animating && activePlayerId && !isSelected ? 0.78 : 1}
                    stroke={isSelected ? "#F4F4F5" : "#09090B"}
                    strokeWidth={isSelected ? 4.5 : 3}
                  />
                  {/* Subtle inner glossy slice highlight */}
                  <g transform={`translate(${labelPos.x}, ${labelPos.y}) rotate(${midAngle - 90})`}>
                    <text
                      x="0"
                      y="5"
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize={players.length > 6 ? "12" : "15"}
                      fontWeight="800"
                      fontFamily="system-ui, sans-serif"
                      style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,0.45)", strokeWidth: "3px" }}
                    >
                      {shortName(player.name)}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Rim pegs */}
            {pegs.map((pt) => (
              <circle
                key={pt.idx}
                cx={pt.x}
                cy={pt.y}
                r="3.2"
                fill="#F8FAFC"
                stroke="#0F172A"
                strokeWidth="1.2"
              />
            ))}
          </svg>
        </div>

        {/* Stationary center matte ROTA hub medallion */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-full bg-zinc-950 border-[3px] border-zinc-200 shadow-[0_6px_16px_rgba(0,0,0,0.55),inset_0_2px_4px_rgba(255,255,255,0.14)] flex items-center justify-center"
        >
          <span className="text-[11px] sm:text-xs font-black tracking-[0.16em] text-zinc-100">
            ROTA
          </span>
        </div>
      </motion.div>

      {/* Turn banner / Spin action control */}
      <div className="flex flex-col items-center gap-3 min-h-[48px]">
        <AnimatePresence mode="wait">
          {!animating && highlightedPlayer && (
            <motion.div
              key={highlightedPlayer.id}
              initial={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92 }}
              transition={{ type: "spring", stiffness: 400, damping: 22 }}
              className="inline-flex items-center gap-2.5 rounded-full border-2 border-b-[4px] border-border bg-card text-foreground pl-2 pr-5 py-1.5 shadow-sm"
            >
              <RotaAvatar
                name={highlightedPlayer.name}
                avatarUrl={highlightedPlayer.avatarUrl}
                color={highlightedPlayer.color}
                isBot={highlightedPlayer.isBot}
                size="sm"
              />
              <Sparkles className="w-4 h-4 text-primary shrink-0" />
              <span className="text-sm sm:text-base font-extrabold tracking-tight tabular-nums">
                {highlightedPlayer.name}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {canSpin && !isSpinningPhase ? (
          <motion.button
            type="button"
            whileHover={prefersReduced ? undefined : { y: -3, scale: 1.04 }}
            whileTap={prefersReduced ? undefined : { y: 3, scale: 0.96 }}
            onClick={onSpin}
            className="min-h-[48px] px-9 rounded-full bg-primary text-primary-foreground border-b-[4px] border-emerald-800/70 font-extrabold text-sm sm:text-base tracking-wide inline-flex items-center gap-2 shadow-[0_10px_20px_-8px_rgba(34,197,94,0.4)] cursor-pointer"
          >
            <RotateCw className="w-4 h-4" />
            <span>{spinLabel}</span>
          </motion.button>
        ) : isSpinningPhase || animating ? (
          <div className="inline-flex items-center gap-2 rounded-full bg-primary/10 border border-primary/35 px-5 py-2 text-sm font-bold tracking-wide text-primary">
            <span className="w-2 h-2 rounded-full bg-primary animate-ping" />
            <span>{spinningLabel}</span>
          </div>
        ) : (
          <p className="text-sm font-medium text-muted-foreground">{waitingLabel}</p>
        )}
      </div>
    </div>
  );
}
