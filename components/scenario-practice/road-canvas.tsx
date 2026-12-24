"use client";

import React, { useMemo } from "react";
import type {
  ActorKind,
  RoadSignPlacement,
  ScenarioActor,
  ScenarioLang,
  ScenarioPuzzle,
  TrafficLightPlacement,
} from "@/lib/scenario-practice/catalog";
import { cn } from "@/lib/utils";

interface RoadCanvasProps {
  puzzle: ScenarioPuzzle;
  lang: ScenarioLang;
  selectedOrder: string[];
  isAnimating: boolean;
  activeActorId: string | null;
  passedActors: string[];
  failedActorId: string | null;
  disabled?: boolean;
  onToggleActor: (actorId: string) => void;
}

function getWaypointPosition(
  actor: ScenarioActor,
  isPassed: boolean,
  isActive: boolean
): { x: number; y: number; angle: number } {
  const path = actor.exitPath;
  if (!path || path.length === 0) {
    return { x: actor.x, y: actor.y, angle: actor.angle };
  }
  if (isPassed) {
    const last = path[path.length - 1];
    return { x: last.x, y: last.y, angle: last.angle };
  }
  if (isActive) {
    const mid = path[0];
    return { x: mid.x, y: mid.y, angle: mid.angle };
  }
  return { x: actor.x, y: actor.y, angle: actor.angle };
}

function RoadBed({ layout }: { layout: ScenarioPuzzle["layout"] }) {
  return (
    <g>
      {/* Surrounding landscape ground */}
      <rect x={0} y={0} width={600} height={420} rx={18} fill="#111827" />
      {/* Subtle terrain blocks */}
      <rect x={16} y={16} width={222} height={118} rx={12} fill="#162133" stroke="#243247" strokeWidth={1} />
      <rect x={362} y={16} width={222} height={118} rx={12} fill="#162133" stroke="#243247" strokeWidth={1} />
      <rect x={16} y={286} width={222} height={118} rx={12} fill="#162133" stroke="#243247" strokeWidth={1} />
      <rect x={362} y={286} width={222} height={118} rx={12} fill="#162133" stroke="#243247" strokeWidth={1} />

      {/* Horizontal carriageway (always East-West) */}
      <rect x={0} y={148} width={600} height={124} fill="#1E293B" />
      {/* Curb lines for horizontal road */}
      <line x1={0} y1={148} x2={600} y2={148} stroke="#64748B" strokeWidth={2.5} />
      <line x1={0} y1={272} x2={600} y2={272} stroke="#64748B" strokeWidth={2.5} />

      {/* Vertical carriageway depending on layout */}
      {layout === "four_way" && (
        <>
          <rect x={238} y={0} width={124} height={420} fill="#1E293B" />
          {/* Clear junction box curb joins */}
          <line x1={238} y1={0} x2={238} y2={148} stroke="#64748B" strokeWidth={2.5} />
          <line x1={362} y1={0} x2={362} y2={148} stroke="#64748B" strokeWidth={2.5} />
          <line x1={238} y1={272} x2={238} y2={420} stroke="#64748B" strokeWidth={2.5} />
          <line x1={362} y1={272} x2={362} y2={420} stroke="#64748B" strokeWidth={2.5} />
          <rect x={236} y={146} width={128} height={128} fill="#1E293B" />
        </>
      )}

      {layout === "t_junction" && (
        <>
          <rect x={238} y={148} width={124} height={272} fill="#1E293B" />
          <line x1={238} y1={272} x2={238} y2={420} stroke="#64748B" strokeWidth={2.5} />
          <line x1={362} y1={272} x2={362} y2={420} stroke="#64748B" strokeWidth={2.5} />
          <rect x={238} y={150} width={124} height={124} fill="#1E293B" />
        </>
      )}

      {layout === "roundabout" && (
        <>
          <rect x={238} y={0} width={124} height={420} fill="#1E293B" />
          <line x1={238} y1={0} x2={238} y2={132} stroke="#64748B" strokeWidth={2.5} />
          <line x1={362} y1={0} x2={362} y2={132} stroke="#64748B" strokeWidth={2.5} />
          <line x1={238} y1={288} x2={238} y2={420} stroke="#64748B" strokeWidth={2.5} />
          <line x1={362} y1={288} x2={362} y2={420} stroke="#64748B" strokeWidth={2.5} />
          {/* Outer circulatory asphalt */}
          <circle cx={300} cy={210} r={104} fill="#1E293B" stroke="#64748B" strokeWidth={2.5} />
          <circle
            cx={300}
            cy={210}
            r={74}
            fill="none"
            stroke="#E2E8F0"
            strokeWidth={1.5}
            strokeDasharray="8 8"
            opacity={0.45}
          />
          {/* Central landscaped island */}
          <circle cx={300} cy={210} r={42} fill="#065F46" stroke="#CBD5E1" strokeWidth={3} />
          <circle cx={300} cy={210} r={28} fill="#047857" opacity={0.75} />
          {/* Counter-clockwise direction arrows inside roundabout */}
          <path
            d="M 278 158 A 56 56 0 0 0 248 216"
            fill="none"
            stroke="#E2E8F0"
            strokeWidth={2}
            strokeLinecap="round"
            opacity={0.65}
          />
          <polygon points="244,210 253,213 247,223" fill="#E2E8F0" opacity={0.7} />
          <path
            d="M 322 262 A 56 56 0 0 0 352 204"
            fill="none"
            stroke="#E2E8F0"
            strokeWidth={2}
            strokeLinecap="round"
            opacity={0.65}
          />
          <polygon points="356,210 347,207 353,197" fill="#E2E8F0" opacity={0.7} />
        </>
      )}

      {/* Center dashed lane dividers */}
      {layout === "crosswalk_straight" ? (
        <line
          x1={10}
          y1={210}
          x2={590}
          y2={210}
          stroke="#F8FAFC"
          strokeWidth={2.5}
          strokeDasharray="14 12"
          opacity={0.75}
        />
      ) : (
        <>
          <line
            x1={10}
            y1={210}
            x2={layout === "roundabout" ? 190 : 230}
            y2={210}
            stroke="#F8FAFC"
            strokeWidth={2}
            strokeDasharray="12 10"
            opacity={0.7}
          />
          <line
            x1={layout === "roundabout" ? 410 : 370}
            y1={210}
            x2={590}
            y2={210}
            stroke="#F8FAFC"
            strokeWidth={2}
            strokeDasharray="12 10"
            opacity={0.7}
          />
          {layout !== "t_junction" && (
            <line
              x1={300}
              y1={10}
              x2={300}
              y2={layout === "roundabout" ? 104 : 140}
              stroke="#F8FAFC"
              strokeWidth={2}
              strokeDasharray="12 10"
              opacity={0.7}
            />
          )}
          <line
            x1={300}
            y1={layout === "roundabout" ? 316 : 280}
            x2={300}
            y2={410}
            stroke="#F8FAFC"
            strokeWidth={2}
            strokeDasharray="12 10"
            opacity={0.7}
          />
        </>
      )}

      {/* Stop lines at 4-way / T-junction approaches */}
      {(layout === "four_way" || layout === "t_junction") && (
        <g opacity={0.65}>
          <line x1={236} y1={210} x2={236} y2={270} stroke="#F8FAFC" strokeWidth={3} />
          <line x1={364} y1={150} x2={364} y2={210} stroke="#F8FAFC" strokeWidth={3} />
          <line x1={300} y1={274} x2={360} y2={274} stroke="#F8FAFC" strokeWidth={3} />
          {layout === "four_way" && (
            <line x1={240} y1={146} x2={300} y2={146} stroke="#F8FAFC" strokeWidth={3} />
          )}
        </g>
      )}
    </g>
  );
}

function RoadSignSvg({ sign, lang }: { sign: RoadSignPlacement; lang: ScenarioLang }) {
  const { x, y, kind } = sign;
  const labelText = sign.label[lang] || sign.label.en;

  return (
    <g transform={`translate(${x}, ${y})`}>
      <title>{labelText}</title>
      {kind === "stop" && (
        <g>
          <polygon
            points="-12,-28 12,-28 28,-12 28,12 12,28 -12,28 -28,12 -28,-12"
            fill="#DC2626"
            stroke="#FFFFFF"
            strokeWidth={2.5}
          />
          <text
            x={0}
            y={4}
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize={12}
            fontWeight={800}
            letterSpacing={0.5}
          >
            STOP
          </text>
        </g>
      )}

      {kind === "give_way" && (
        <g>
          <polygon
            points="-24,-18 24,-18 0,24"
            fill="#FFFFFF"
            stroke="#DC2626"
            strokeWidth={5}
            strokeLinejoin="round"
          />
        </g>
      )}

      {kind === "priority_road" && (
        <g transform="rotate(45)">
          <rect
            x={-16}
            y={-16}
            width={32}
            height={32}
            rx={2}
            fill="#FFFFFF"
            stroke="#1E293B"
            strokeWidth={2}
          />
          <rect x={-10} y={-10} width={20} height={20} fill="#FACC15" stroke="#1E293B" strokeWidth={1} />
        </g>
      )}

      {kind === "roundabout" && (
        <g>
          <circle cx={0} cy={0} r={20} fill="#2563EB" stroke="#FFFFFF" strokeWidth={2.5} />
          <path
            d="M 0,-10 A 10 10 0 1 1 -9,4"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={2.8}
            strokeLinecap="round"
          />
          <polygon points="-11,0 -5,2 -9,8" fill="#FFFFFF" />
        </g>
      )}

      {kind === "pedestrian_crossing" && (
        <g>
          <rect
            x={-18}
            y={-18}
            width={36}
            height={36}
            rx={4}
            fill="#2563EB"
            stroke="#FFFFFF"
            strokeWidth={2}
          />
          <polygon points="0,-13 -13,12 13,12" fill="#FFFFFF" />
          <circle cx={0} cy={-4} r={2.2} fill="#0F172A" />
          <path d="M 0,-1 L 0,5 M -3,2 L 3,2 M 0,5 L -3,10 M 0,5 L 3,10" stroke="#0F172A" strokeWidth={1.8} strokeLinecap="round" />
        </g>
      )}

      {/* Compact caption pill-free plate beneath sign */}
      <g transform="translate(0, 32)">
        <rect
          x={-48}
          y={-9}
          width={96}
          height={17}
          rx={4}
          fill="#0F172A"
          fillOpacity={0.86}
          stroke="#475569"
          strokeWidth={1}
        />
        <text x={0} y={3} textAnchor="middle" fill="#F8FAFC" fontSize={9} fontWeight={600}>
          {labelText.length > 18 ? `${labelText.slice(0, 17)}…` : labelText}
        </text>
      </g>
    </g>
  );
}

function TrafficLightSvg({ light }: { light: TrafficLightPlacement }) {
  const { x, y, state } = light;
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x={-10} y={-24} width={20} height={48} rx={6} fill="#0F172A" stroke="#64748B" strokeWidth={2} />
      <circle
        cx={0}
        cy={-14}
        r={5}
        fill={state === "red" ? "#EF4444" : "#3F3F46"}
        stroke={state === "red" ? "#FCA5A5" : "none"}
        strokeWidth={1.5}
      />
      <circle
        cx={0}
        cy={0}
        r={5}
        fill={state === "amber" ? "#F59E0B" : "#3F3F46"}
        stroke={state === "amber" ? "#FDE68A" : "none"}
        strokeWidth={1.5}
      />
      <circle
        cx={0}
        cy={14}
        r={5}
        fill={state === "green" ? "#10B981" : "#3F3F46"}
        stroke={state === "green" ? "#6EE7B7" : "none"}
        strokeWidth={1.5}
      />
    </g>
  );
}

function PoliceOfficerSvg({
  x,
  y,
  allowAxis,
  label,
}: {
  x: number;
  y: number;
  allowAxis: "east_west" | "north_south" | "emergency_east";
  label: string;
}) {
  const isEW = allowAxis === "east_west" || allowAxis === "emergency_east";
  return (
    <g transform={`translate(${x}, ${y})`}>
      <title>{label}</title>
      {/* Traffic podium */}
      <circle cx={0} cy={0} r={20} fill="#0F172A" stroke="#38BDF8" strokeWidth={2.5} />
      <circle cx={0} cy={0} r={14} fill="#1E3A8A" />
      {/* Arms & white traffic baton showing allowed flow axis */}
      {isEW ? (
        <g>
          <line x1={-26} y1={0} x2={-11} y2={0} stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" />
          <line x1={11} y1={0} x2={26} y2={0} stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" />
          <circle cx={-26} cy={0} r={3} fill="#FACC15" />
          <circle cx={26} cy={0} r={3} fill="#FACC15" />
        </g>
      ) : (
        <g>
          <line x1={0} y1={-26} x2={0} y2={-11} stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" />
          <line x1={0} y1={11} x2={0} y2={26} stroke="#FFFFFF" strokeWidth={4} strokeLinecap="round" />
          <circle cx={0} cy={-26} r={3} fill="#FACC15" />
          <circle cx={0} cy={26} r={3} fill="#FACC15" />
        </g>
      )}
      {/* Police cap */}
      <circle cx={0} cy={0} r={8} fill="#F8FAFC" stroke="#1E40AF" strokeWidth={2} />
      <text x={0} y={3} textAnchor="middle" fill="#1E3A8A" fontSize={8} fontWeight={800}>
        RNP
      </text>
    </g>
  );
}

function ActorVehicleArt({
  kind,
  color,
  turnIntent,
}: {
  kind: ActorKind;
  color: string;
  turnIntent: ScenarioActor["turnIntent"];
}) {
  if (kind === "pedestrian") {
    return (
      <g>
        <circle cx={0} cy={0} r={16} fill="#F59E0B" stroke="#FFFFFF" strokeWidth={2.5} />
        <circle cx={0} cy={-4} r={4.5} fill="#0F172A" />
        <path
          d="M -6,7 C -4,2 4,2 6,7"
          fill="none"
          stroke="#0F172A"
          strokeWidth={3}
          strokeLinecap="round"
        />
      </g>
    );
  }

  if (kind === "moto") {
    return (
      <g>
        <rect x={-19} y={-9} width={38} height={18} rx={7} fill={color} stroke="#F8FAFC" strokeWidth={2} />
        <circle cx={-13} cy={0} r={3.5} fill="#0F172A" />
        <circle cx={13} cy={0} r={3.5} fill="#0F172A" />
        <rect x={-5} y={-6} width={10} height={12} rx={3} fill="#E2E8F0" />
        {/* Headlight */}
        <circle cx={18} cy={0} r={2.5} fill="#FEF08A" />
      </g>
    );
  }

  if (kind === "truck" || kind === "bus") {
    const isBus = kind === "bus";
    return (
      <g>
        <rect x={-29} y={-15} width={58} height={30} rx={6} fill={color} stroke="#F8FAFC" strokeWidth={2} />
        {isBus ? (
          <>
            <rect x={-22} y={-11} width={44} height={22} rx={3} fill="#0F172A" fillOpacity={0.22} />
            <rect x={12} y={-11} width={11} height={22} rx={2} fill="#BAE6FD" />
          </>
        ) : (
          <>
            <rect x={-25} y={-12} width={33} height={24} rx={2} fill="#E2E8F0" fillOpacity={0.85} />
            <rect x={11} y={-12} width={14} height={24} rx={3} fill={color} stroke="#0F172A" strokeWidth={1} />
            <rect x={16} y={-9} width={6} height={18} rx={1.5} fill="#BAE6FD" />
          </>
        )}
        {/* Headlights */}
        <circle cx={28} cy={-9} r={2.5} fill="#FEF08A" />
        <circle cx={28} cy={9} r={2.5} fill="#FEF08A" />
      </g>
    );
  }

  const isAmbulance = kind === "ambulance";
  return (
    <g>
      <rect
        x={-25}
        y={-14}
        width={50}
        height={28}
        rx={7}
        fill={isAmbulance ? "#FFFFFF" : color}
        stroke={isAmbulance ? "#DC2626" : "#F8FAFC"}
        strokeWidth={2.2}
      />
      {/* Windshield */}
      <rect x={5} y={-10} width={11} height={20} rx={2.5} fill="#BAE6FD" />
      {/* Rear window */}
      <rect x={-18} y={-9} width={7} height={18} rx={2} fill="#334155" />
      {isAmbulance && (
        <g>
          {/* Red cross */}
          <rect x={-10} y={-2} width={11} height={4} fill="#DC2626" rx={0.5} />
          <rect x={-6.5} y={-5.5} width={4} height={11} fill="#DC2626" rx={0.5} />
          {/* Dual rooftop siren beacons */}
          <rect x={-1} y={-13} width={6} height={6} rx={2} fill="#EF4444" stroke="#FFFFFF" strokeWidth={1} />
          <rect x={-1} y={7} width={6} height={6} rx={2} fill="#3B82F6" stroke="#FFFFFF" strokeWidth={1} />
        </g>
      )}
      {/* Headlights */}
      <circle cx={24} cy={-9} r={2.3} fill="#FEF08A" />
      <circle cx={24} cy={9} r={2.3} fill="#FEF08A" />
      {/* Turn indicator indicator dot */}
      {turnIntent === "left" && (
        <circle cx={22} cy={-14} r={3.5} fill="#F59E0B" stroke="#FEF3C7" strokeWidth={1.2} />
      )}
      {turnIntent === "right" && (
        <circle cx={22} cy={14} r={3.5} fill="#F59E0B" stroke="#FEF3C7" strokeWidth={1.2} />
      )}
    </g>
  );
}

export function RoadCanvas({
  puzzle,
  lang,
  selectedOrder,
  isAnimating,
  activeActorId,
  passedActors,
  failedActorId,
  disabled = false,
  onToggleActor,
}: RoadCanvasProps) {
  const passedSet = useMemo(() => new Set(passedActors), [passedActors]);

  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-slate-700/70 bg-slate-950 shadow-sm">
      <svg
        viewBox="0 0 600 420"
        className="w-full h-auto block select-none"
        role="img"
        aria-label={puzzle.title[lang] || puzzle.title.en}
      >
        <RoadBed layout={puzzle.layout} />

        {/* Zebra Crosswalks */}
        {puzzle.crosswalks?.map((cw, idx) => {
          const stripeCount = cw.orientation === "vertical" ? 5 : 9;
          const stripes = Array.from({ length: stripeCount });
          return (
            <g key={`cw-${idx}`}>
              {stripes.map((_, sIdx) => {
                if (cw.orientation === "vertical") {
                  const stripeW = cw.width / (stripeCount * 2 - 1);
                  const sx = cw.x + sIdx * stripeW * 2;
                  return (
                    <rect
                      key={sIdx}
                      x={sx}
                      y={cw.y}
                      width={stripeW}
                      height={cw.height}
                      fill="#F8FAFC"
                      opacity={0.85}
                      rx={1.5}
                    />
                  );
                }
                const stripeH = cw.height / (stripeCount * 2 - 1);
                const sy = cw.y + sIdx * stripeH * 2;
                return (
                  <rect
                    key={sIdx}
                    x={cw.x}
                    y={sy}
                    width={cw.width}
                    height={stripeH}
                    fill="#F8FAFC"
                    opacity={0.85}
                    rx={1.5}
                  />
                );
              })}
            </g>
          );
        })}

        {/* Road Signs */}
        {puzzle.signs.map((sign) => (
          <RoadSignSvg key={sign.id} sign={sign} lang={lang} />
        ))}

        {/* Traffic Lights */}
        {puzzle.lights?.map((light) => (
          <TrafficLightSvg key={light.id} light={light} />
        ))}

        {/* Traffic Police Officer */}
        {puzzle.police && (
          <PoliceOfficerSvg
            x={puzzle.police.x}
            y={puzzle.police.y}
            allowAxis={puzzle.police.allowAxis}
            label={puzzle.police.gestureText[lang] || puzzle.police.gestureText.en}
          />
        )}

        {/* Vehicles & Pedestrians (Interactive Tap Targets >= 48px) */}
        {puzzle.actors.map((actor) => {
          const stepIdx = selectedOrder.indexOf(actor.id);
          const isSelected = stepIdx !== -1;
          const isActive = activeActorId === actor.id;
          const isPassed = passedSet.has(actor.id);
          const isFailed = failedActorId === actor.id;

          const pos = getWaypointPosition(actor, isPassed, isActive);
          const actorName = actor.label[lang] || actor.label.en;

          return (
            <g
              key={actor.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              style={{
                transition: isAnimating
                  ? "transform 680ms cubic-bezier(0.22, 1, 0.36, 1)"
                  : "transform 280ms ease-out",
              }}
              role="button"
              tabIndex={disabled || isAnimating ? -1 : 0}
              aria-label={`${actorName}${isSelected ? `, step ${stepIdx + 1}` : ""}`}
              aria-pressed={isSelected}
              onClick={() => {
                if (!disabled && !isAnimating) {
                  onToggleActor(actor.id);
                }
              }}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && !disabled && !isAnimating) {
                  e.preventDefault();
                  onToggleActor(actor.id);
                }
              }}
              className={cn(
                "focus:outline-none",
                disabled || isAnimating ? "cursor-default" : "cursor-pointer"
              )}
            >
              {/* Invisible >= 56px hit box for effortless mobile & mouse tapping */}
              <circle cx={0} cy={0} r={28} fill="transparent" />

              {/* Selection / verdict ring */}
              {(isSelected || isActive || isFailed) && (
                <circle
                  cx={0}
                  cy={0}
                  r={actor.kind === "pedestrian" ? 23 : 33}
                  fill="none"
                  stroke={
                    isFailed
                      ? "#EF4444"
                      : isActive
                      ? "#10B981"
                      : "#38BDF8"
                  }
                  strokeWidth={2.5}
                  strokeDasharray={isSelected && !isActive && !isFailed ? "5 3" : undefined}
                />
              )}

              {/* Rotated vehicle / pedestrian body */}
              <g transform={`rotate(${pos.angle})`}>
                <ActorVehicleArt
                  kind={actor.kind}
                  color={actor.color}
                  turnIntent={actor.turnIntent}
                />
              </g>

              {/* Upright badge & step chip */}
              <g transform="translate(0, -24)">
                <rect
                  x={isSelected ? -24 : -13}
                  y={-10}
                  width={isSelected ? 48 : 26}
                  height={20}
                  rx={10}
                  fill={isFailed ? "#DC2626" : isSelected ? "#059669" : "#0F172A"}
                  stroke="#F8FAFC"
                  strokeWidth={1.5}
                />
                <text
                  x={0}
                  y={4}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize={11}
                  fontWeight={800}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {isSelected ? `${actor.badge} · #${stepIdx + 1}` : actor.badge}
                </text>
              </g>
            </g>
          );
        })}
      </svg>

      {/* Bottom Legend Strip inside canvas frame (subtle hairline, zero pill clutter) */}
      {(puzzle.police || (puzzle.lights && puzzle.lights.length > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-t border-slate-800 bg-slate-900/95 text-[11px] text-slate-300">
          {puzzle.police && (
            <span className="font-medium">
              {puzzle.police.gestureText[lang] || puzzle.police.gestureText.en}
            </span>
          )}
          <span className="text-slate-400 tabular-nums ml-auto">
            {lang === "rw"
              ? "Kanda imodoka cyangwa umunyamaguru mu mutuzo uko batambuka mbere"
              : lang === "fr"
              ? "Touchez chaque usager dans l'ordre exact de passage"
              : "Tap vehicles and pedestrians directly on the intersection"}
          </span>
        </div>
      )}
    </div>
  );
}
