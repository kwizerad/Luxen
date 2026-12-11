"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

function isChunkLoadError(error?: Error | null) {
  if (!error) return false;
  const msg = `${error.name || ""} ${error.message || ""}`;
  return /ChunkLoadError|Loading chunk .* failed|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
    msg
  );
}

export default function Error({
  error,
  reset,
}: {
  error?: Error & { digest?: string };
  reset: () => void;
}) {
  const chunkError = isChunkLoadError(error);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (error) {
      console.error("Application error:", error);
    }
    if (chunkError) {
      try {
        const last = Number(sessionStorage.getItem("navo_chunk_reload_at") || "0");
        if (Date.now() - last > 10_000) {
          sessionStorage.setItem("navo_chunk_reload_at", String(Date.now()));
          window.location.reload();
        }
      } catch {
        window.location.reload();
      }
    }
  }, [error, chunkError]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-4 bg-background text-foreground">
      <div className="max-w-md text-center">
        <h2 className="mb-4 text-2xl font-bold">
          {chunkError ? "Refreshing workspace" : "Something went wrong"}
        </h2>
        <p className="mb-6 text-muted-foreground text-sm">
          {chunkError
            ? "A newer version of this view is ready. Reload the page to continue."
            : error?.message || "An unexpected error occurred. Please try again."}
        </p>
        <div className="flex gap-4 justify-center">
          <Button
            onClick={() => {
              if (chunkError && typeof window !== "undefined") {
                window.location.reload();
              } else {
                reset();
              }
            }}
          >
            {chunkError ? "Reload page" : "Try again"}
          </Button>
          <Button variant="outline" onClick={() => (window.location.href = "/")}>
            Go home
          </Button>
        </div>
      </div>
    </div>
  );
}

