"use client";

import { motion } from "framer-motion";
import { useEffect, type ReactNode } from "react";
import { useThemeConfig } from "@/lib/theme-config";

interface ViewTransitionProps {
  viewKey: string;
  children: ReactNode;
}

export function ViewTransition({ viewKey, children }: ViewTransitionProps) {
  const { config } = useThemeConfig();
  const animationsEnabled = config.backgroundEnabled !== false;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [viewKey]);

  if (!animationsEnabled) {
    return (
      <div key={viewKey} className="w-full h-full min-h-0 flex-1 flex flex-col">
        {children}
      </div>
    );
  }

  return (
    <motion.div
      key={viewKey}
      initial={{ opacity: 0.9, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
      className="w-full h-full min-h-0 flex-1 flex flex-col transform-gpu"
    >
      {children}
    </motion.div>
  );
}
