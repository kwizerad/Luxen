"use client";

import { useEffect } from "react";

function isChunkLoadError(error?: Error | null) {
  if (!error) return false;
  const msg = `${error.name || ""} ${error.message || ""}`;
  return /ChunkLoadError|Loading chunk .* failed|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
    msg
  );
}

export default function GlobalError({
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
      console.error("Global application error:", error);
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
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", backgroundColor: "#050811", color: "#fafafa" }}>
        <div style={{ display: "flex", minHeight: "100vh", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "1rem" }}>
          <div style={{ maxWidth: "28rem", textAlign: "center" }}>
            <h2 style={{ marginBottom: "1rem", fontSize: "1.5rem", fontWeight: "bold" }}>
              {chunkError ? "Refreshing Navo OS" : "Something went wrong"}
            </h2>
            <p style={{ marginBottom: "1.5rem", fontSize: "0.875rem", color: "#a1a1aa" }}>
              {chunkError
                ? "A newer build is ready. Reload the page to restore your workspace."
                : error?.message || "A critical error occurred. Please try reloading the page."}
            </p>
            <button
              onClick={() => {
                if (chunkError && typeof window !== "undefined") {
                  window.location.reload();
                } else {
                  reset();
                }
              }}
              style={{
                padding: "0.5rem 1.25rem",
                backgroundColor: "#00B86B",
                color: "#ffffff",
                border: "none",
                borderRadius: "0.5rem",
                fontWeight: "600",
                cursor: "pointer",
              }}
            >
              {chunkError ? "Reload page" : "Try again"}
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}

