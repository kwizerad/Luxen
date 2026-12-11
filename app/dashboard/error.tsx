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

export default function DashboardError({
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
      console.error("Dashboard route error:", error);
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
    <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-foreground">
      <div className="max-w-md text-center space-y-4">
        <h2 className="text-xl font-bold">
          {chunkError ? "Reloading Navo OS..." : "Could not open workspace"}
        </h2>
        <p className="text-sm text-muted-foreground">
          {chunkError
            ? "Refreshing updated application modules."
            : error?.message || "An unexpected error occurred loading the dashboard."}
        </p>
        <div className="flex items-center justify-center gap-3">
          <Button
            onClick={() => {
              if (chunkError && typeof window !== "undefined") {
                window.location.reload();
              } else {
                reset();
              }
            }}
            className="bg-[#00B86B] hover:bg-[#00A35E] text-white"
          >
            {chunkError ? "Reload" : "Try again"}
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.location.href = "/";
              }
            }}
          >
            Go home
          </Button>
        </div>
      </div>
    </div>
  );
}
