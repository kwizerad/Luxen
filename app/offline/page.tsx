"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { WifiOff, RefreshCw, Layers2, BookOpen, Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RoadSignsFlashcards } from "@/components/course/road-signs-flashcards";
import {
  getAnyOfflineFlashcards,
  getOfflineStudyManifest,
  type OfflineStudyLanguagePack,
  type RoadSignCard,
} from "@/lib/offline-study";

export default function OfflinePage() {
  const [offlineDeck, setOfflineDeck] = useState<{
    language: string;
    cards: RoadSignCard[];
  } | null>(null);
  const [packs, setPacks] = useState<OfflineStudyLanguagePack[]>([]);
  const [studyMode, setStudyMode] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([getAnyOfflineFlashcards(), getOfflineStudyManifest()]).then(
      ([deck, manifest]) => {
        if (!active) return;
        if (deck) setOfflineDeck(deck);
        setPacks(Object.values(manifest.packs || {}));
      }
    );
    return () => {
      active = false;
    };
  }, []);

  const handleRetry = () => {
    window.location.reload();
  };

  if (studyMode && offlineDeck && offlineDeck.cards.length > 0) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-background">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="text-xs sm:text-sm font-semibold truncate">
              Offline Flashcards · {offlineDeck.language}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-[38px]"
            onClick={handleRetry}
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            Reconnect
          </Button>
        </div>
        <RoadSignsFlashcards
          cards={offlineDeck.cards}
          studyLanguage={offlineDeck.language}
          onExit={() => setStudyMode(false)}
        />
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-background px-4 py-8">
      <div className="text-center space-y-6 max-w-md w-full">
        <div className="flex justify-center">
          <div className="w-20 h-20 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center">
            <WifiOff className="w-10 h-10 text-amber-500" />
          </div>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            You are offline
          </h1>
          <p className="text-muted-foreground text-sm sm:text-base">
            No internet connection detected. You can still review saved Road Signs Flashcards or retry when back online.
          </p>
        </div>

        {packs.length > 0 && (
          <div className="rounded-xl border border-border bg-card p-3.5 text-left space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <BookOpen className="w-3.5 h-3.5" />
              <span>Saved Offline Study Packs</span>
            </div>
            <div className="space-y-1.5">
              {packs.map((pack) => (
                <div
                  key={pack.language}
                  className="text-xs text-muted-foreground flex items-center justify-between gap-2"
                >
                  <span className="font-medium text-foreground truncate">
                    {pack.courseTitle} ({pack.language})
                  </span>
                  <span className="tabular-nums shrink-0">
                    {pack.lessonsCount} lessons · {pack.imagesCached} signs
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          {offlineDeck && offlineDeck.cards.length > 0 && (
            <Button
              type="button"
              onClick={() => setStudyMode(true)}
              className="w-full min-h-[46px] gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Layers2 className="w-4 h-4" />
              Study Saved Road Signs ({offlineDeck.cards.length})
            </Button>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <Button
              type="button"
              onClick={handleRetry}
              variant="outline"
              className="min-h-[44px] gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Try Again
            </Button>
            <Link href="/dashboard" prefetch={false} className="w-full">
              <Button type="button" variant="outline" className="w-full min-h-[44px] gap-2">
                <Home className="w-4 h-4" />
                Dashboard
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
