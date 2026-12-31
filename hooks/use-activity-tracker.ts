"use client";

import { useEffect } from "react";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

export function useActivityTracker() {
  useEffect(() => {
    const supabase = createClient();
    let isAuthenticated = false;

    const MIN_PING_MS = 180_000;
    let lastPingAt = 0;

    const trackActivity = async (action: "update" | "offline" = "update", force = false) => {
      if (action === "update") {
        if (!isAuthenticated || document.visibilityState !== "visible") return;
        const now = Date.now();
        if (!force && now - lastPingAt < MIN_PING_MS) return;
        lastPingAt = now;
      }
      try {
        await fetch("/api/users/track-activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
      } catch {
        // Silently fail - this is non-critical
      }
    };

    const initialize = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      isAuthenticated = Boolean(session);
      if (isAuthenticated) await trackActivity("update", true);
    };

    initialize();

    const { data: authListener } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      isAuthenticated = Boolean(session);
      if (event === "SIGNED_OUT") {
        trackActivity("offline", true);
      } else if (event === "SIGNED_IN") {
        if (session) trackActivity("update", true);
      }
    });

    // Track activity on user interactions (throttled to at most once every 3 minutes)
    const events = ["mousedown", "keydown", "scroll", "touchstart"];
    let timeoutId: NodeJS.Timeout;

    const handleActivity = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => void trackActivity("update"), 10_000);
    };

    events.forEach((event) => {
      window.addEventListener(event, handleActivity, { passive: true });
    });

    // Also track periodically every 3 minutes while tab is visible
    const intervalId = setInterval(() => void trackActivity("update"), MIN_PING_MS);

    // Mark offline when page is closed/unloaded
    const handleBeforeUnload = () => {
      trackActivity("offline", true);
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      events.forEach((event) => {
        window.removeEventListener(event, handleActivity);
      });
      clearTimeout(timeoutId);
      clearInterval(intervalId);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      authListener.subscription.unsubscribe();
    };
  }, []);
}
