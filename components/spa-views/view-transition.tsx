"use client";

import { motion } from "framer-motion";
import { useEffect, type ReactNode } from "react";

interface ViewTransitionProps {
  viewKey: string;
  children: ReactNode;
}

export function ViewTransition({ viewKey, children }: ViewTransitionProps) {
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [viewKey]);

  return (
    <motion.div
      key={viewKey}
      initial={{ opacity: 0.92, y: 2 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.08, ease: [0.16, 1, 0.3, 1] }}
      className="w-full h-full min-h-0 flex-1 flex flex-col transform-gpu"
    >
      {children}
    </motion.div>
  );
}
