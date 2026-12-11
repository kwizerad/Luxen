"use client";

import { useEffect, useState } from "react";
import { PWAInstallPrompt } from "./pwa-install-prompt";
import { VisitorTracker } from "./visitor-tracker";
import { useLoginRecorder } from "@/hooks/use-login-recorder";
import { GoogleOneTap } from "@/components/auth/GoogleOneTap";
import { installDevToolsPrivacyShield } from "@/lib/e2e-crypto";

if (typeof window !== "undefined") {
  installDevToolsPrivacyShield();
}

function LoginRecorder() {
  useLoginRecorder();
  return null;
}

export function ClientComponents() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);

    const handlePossibleChunkError = (reasonOrMessage: unknown) => {
      const msg =
        reasonOrMessage instanceof Error
          ? `${reasonOrMessage.name} ${reasonOrMessage.message}`
          : String(reasonOrMessage || "");
      if (
        /ChunkLoadError|Loading chunk .* failed|Failed to fetch dynamically imported module/i.test(
          msg
        )
      ) {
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
    };

    const onWindowError = (event: ErrorEvent) => {
      handlePossibleChunkError(event.error || event.message);
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      handlePossibleChunkError(event.reason);
    };

    window.addEventListener("error", onWindowError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("error", onWindowError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, []);

  // Don't render anything during SSR to avoid hydration mismatch
  if (!mounted) {
    return null;
  }

  return (
    <>
      <PWAInstallPrompt />
      <VisitorTracker />
      <LoginRecorder />
      <GoogleOneTap alwaysPrompt />
    </>
  );
}

