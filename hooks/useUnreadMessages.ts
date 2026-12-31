"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { createClient } from "@/lib/supabase/client";

type Listener = (count: number) => void;

const listeners = new Set<Listener>();
let activeUserId: string | null = null;
let cachedUnreadCount = 0;
let inFlightPromise: Promise<void> | null = null;
let lastFetchedAt = 0;

function notifyListeners(count: number) {
  cachedUnreadCount = count;
  listeners.forEach((listener) => listener(count));
}

async function refreshUnreadMessages(userId: string, force = false) {
  const now = Date.now();
  if (!force && inFlightPromise && activeUserId === userId) {
    return inFlightPromise;
  }
  if (!force && activeUserId === userId && now - lastFetchedAt < 4000) {
    return;
  }

  activeUserId = userId;
  inFlightPromise = (async () => {
    try {
      const res = await fetch("/api/chat/conversations", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const conversations: Array<{ unread_count?: number }> = Array.isArray(data?.conversations)
        ? data.conversations
        : [];
      const totalUnread = conversations.reduce(
        (sum, conv) => sum + (Number(conv?.unread_count) || 0),
        0
      );
      lastFetchedAt = Date.now();
      if (activeUserId === userId) {
        notifyListeners(totalUnread);
      }
    } catch {
      // Non-critical background badge/shake state update
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

export function useUnreadMessages(): number {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [count, setCount] = useState<number>(() =>
    userId && activeUserId === userId ? cachedUnreadCount : 0
  );

  useEffect(() => {
    if (!userId || typeof window === "undefined") {
      activeUserId = null;
      cachedUnreadCount = 0;
      setCount(0);
      return;
    }

    if (activeUserId !== userId) {
      activeUserId = userId;
      cachedUnreadCount = 0;
      lastFetchedAt = 0;
      setCount(0);
    } else {
      setCount(cachedUnreadCount);
    }

    const listener: Listener = (nextCount) => {
      setCount(nextCount);
    };
    listeners.add(listener);

    void refreshUnreadMessages(userId);

    const handleCustomUpdate = () => {
      void refreshUnreadMessages(userId, true);
    };
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void refreshUnreadMessages(userId);
      }
    };
    window.addEventListener("chat-messages-updated", handleCustomUpdate);
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    // Lightweight fallback sync while tab is visible in case a broadcast packet is missed
    const pollId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshUnreadMessages(userId);
      }
    }, 120_000);

    // Subscribe to targeted per-user broadcast channel (avoids global chat_messages fan-out)
    const supabase = createClient();
    const channel = supabase
      .channel(`user-inbox:${userId}`)
      .on("broadcast", { event: "unread_changed" }, () => {
        void refreshUnreadMessages(userId, true);
      })
      .subscribe();

    return () => {
      listeners.delete(listener);
      window.removeEventListener("chat-messages-updated", handleCustomUpdate);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.clearInterval(pollId);
      supabase.removeChannel(channel);
    };
  }, [userId]);

  return count;
}
