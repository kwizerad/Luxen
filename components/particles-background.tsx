"use client";

import { useEffect, useState } from "react";
import nextDynamic from "next/dynamic";
import { useThemeConfig } from "@/lib/theme-config";

const Particles = nextDynamic(() => import("@/components/Particles"), { ssr: false });
const LightRays = nextDynamic(() => import("@/components/LightRays"), { ssr: false });

export function ParticlesBackground() {
  const [isDark, setIsDark] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const { config } = useThemeConfig();

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches) {
      setReducedMotion(true);
      return;
    }

    const checkDark = () => setIsDark(document.documentElement.classList.contains("dark"));
    checkDark();

    const observer = new MutationObserver(() => checkDark());
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    let idleId: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    if (typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(() => setMounted(true), { timeout: 220 });
    } else {
      timerId = setTimeout(() => setMounted(true), 60);
    }

    return () => {
      observer.disconnect();
      if (idleId !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (timerId !== null) clearTimeout(timerId);
    };
  }, []);

  if (!mounted || reducedMotion) return null;
  if (config.backgroundEnabled === false) return null;

  const effect = config.backgroundEffect || "particles";

  return (
    <div className="fixed inset-0 -z-10 pointer-events-none">
      {effect === "lightrays" ? (
        <LightRays
          raysOrigin="top-center"
          raysColor={isDark ? "#ffffff" : (config.light.primaryColor || "#22C55E")}
          raysSpeed={0.9}
          lightSpread={1.2}
          rayLength={2.5}
          fadeDistance={1.2}
          saturation={0.85}
          followMouse
          mouseInfluence={0.08}
          noiseAmount={0.02}
          distortion={0.1}
          className={isDark ? "opacity-60" : "opacity-40"}
        />
      ) : (
        <Particles
          particleCount={110}
          particleSpread={11}
          speed={0.18}
          particleColors={
            isDark
              ? [config.dark.primaryColor || "#22C55E", config.dark.hoverBorderColor || "#4ADE80", "#ffffff"]
              : [config.light.primaryColor || "#22C55E", config.light.hoverBorderColor || "#16A34A", "#0EA5E9"]
          }
          alphaParticles
          particleBaseSize={95}
          sizeRandomness={0.9}
          cameraDistance={20}
          moveParticlesOnHover
          particleHoverFactor={1.5}
          pixelRatio={1.25}
        />
      )}
    </div>
  );
}
