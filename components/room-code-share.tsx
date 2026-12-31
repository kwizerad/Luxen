"use client";

import { useState, useEffect, useRef } from "react";
import {
  Copy,
  Check,
  Share2,
  MessageCircle,
  MessageSquare,
  Link2,
  ExternalLink,
  ArrowRight,
  Globe,
  Lock,
  Loader2,
} from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const PREVIEW_HOST_PATTERN = /ais-(?:dev|pre)-.*\.run\.app|localhost|127\.0\.0\.1/i;

export function getPublicShareOrigin(): string {
  const configured = (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (configured && !PREVIEW_HOST_PATTERN.test(configured)) {
    return configured;
  }
  if (typeof window !== "undefined" && !PREVIEW_HOST_PATTERN.test(window.location.hostname)) {
    return window.location.origin;
  }
  return "https://navo.rw";
}

export function sanitizeShareUrl(rawUrl?: string): string {
  const publicOrigin = getPublicShareOrigin();
  if (!rawUrl) {
    return `${publicOrigin}/dashboard#exam`;
  }
  try {
    const parsed = new URL(rawUrl, publicOrigin);
    if (PREVIEW_HOST_PATTERN.test(parsed.hostname)) {
      return `${publicOrigin}${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
    return parsed.toString();
  } catch {
    return `${publicOrigin}/dashboard#exam`;
  }
}

interface RoomCodeShareProps {
  roomCode: string;
  shareUrl?: string;
  shareMode?: "exam" | "rota";
  categoryName?: string;
  examLanguage?: string;
  compact?: boolean;
  isPublic?: boolean;
  togglingPublic?: boolean;
  onTogglePublic?: (nextPublic: boolean) => void;
  onEnterRoom?: () => void;
  enterRoomLabel?: string;
  className?: string;
}

export function RoomCodeShare({
  roomCode,
  shareUrl,
  shareMode = "exam",
  categoryName,
  examLanguage,
  compact = false,
  isPublic,
  togglingPublic = false,
  onTogglePublic,
  onEnterRoom,
  enterRoomLabel,
  className,
}: RoomCodeShareProps) {
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCanNativeShare(
      typeof navigator !== "undefined" && typeof navigator.share === "function"
    );
  }, []);

  useEffect(() => {
    if (!shareMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShareMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [shareMenuOpen]);

  const resolvedUrl = sanitizeShareUrl(shareUrl);

  const shareMessage =
    shareMode === "rota"
      ? isRw
        ? `Ngwino dukine Rota kuri Navo! Kode: ${roomCode}${
            categoryName ? ` (${categoryName})` : ""
          }\n${resolvedUrl}`
        : isFr
        ? `Rejoins ma partie Rota sur Navo ! Code : ${roomCode}${
            categoryName ? ` (${categoryName})` : ""
          }\n${resolvedUrl}`
        : `Join my Navo Rota game! Code: ${roomCode}${
            categoryName ? ` (${categoryName})` : ""
          }\n${resolvedUrl}`
      : isRw
      ? `Injira mu kizamini cy'itsinda kuri Navo! Kode: ${roomCode}${
          categoryName ? ` (${categoryName})` : ""
        }\n${resolvedUrl}`
      : isFr
      ? `Rejoins mon examen de groupe sur Navo ! Code : ${roomCode}${
          categoryName ? ` (${categoryName})` : ""
        }\n${resolvedUrl}`
      : `Join my Navo group exam! Code: ${roomCode}${
          categoryName ? ` (${categoryName})` : ""
        }\n${resolvedUrl}`;

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;
  const smsHref = `sms:?body=${encodeURIComponent(shareMessage)}`;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedCode(true);
      toast.success(
        isRw ? "Kode yakopiwe!" : isFr ? "Code copié !" : "Code copied!"
      );
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      toast.error(isRw ? "Gukoporora byanze" : "Copy failed");
    }
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(shareMessage);
      setCopiedLink(true);
      toast.success(
        isRw ? "Ubutumire bwakopiwe!" : isFr ? "Invitation copiée !" : "Invite copied!"
      );
      setShareMenuOpen(false);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error(isRw ? "Gukoporora byanze" : "Copy failed");
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: categoryName ? `Navo · ${categoryName}` : "Navo Group Exam",
        text: shareMessage,
        url: resolvedUrl,
      });
      setShareMenuOpen(false);
    } catch {
      // User cancelled native sheet
    }
  };

  const copyLabel = copiedCode
    ? isRw
      ? "Byakopiwe"
      : isFr
      ? "Copié"
      : "Copied"
    : isRw
    ? "Koporora"
    : isFr
    ? "Copier"
    : "Copy";

  const shareLabel = isRw ? "Sangiza" : isFr ? "Partager" : "Share";
  const publicLabel = isPublic
    ? isRw
      ? "Rusange"
      : isFr
      ? "Public"
      : "Public"
    : isRw
    ? "Ibanga"
    : isFr
    ? "Privé"
    : "Private";

  if (compact) {
    return (
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border/60 bg-muted/25 dark:bg-zinc-900/40 px-3.5 py-2.5",
          className
        )}
      >
        <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
          <span className="truncate">
            {isRw ? "Kode:" : isFr ? "Code :" : "Code:"}
          </span>
          <span className="font-mono font-bold tracking-wider text-foreground tabular-nums">
            {roomCode}
          </span>
          {onTogglePublic ? (
            <button
              type="button"
              disabled={togglingPublic}
              onClick={() => onTogglePublic(!isPublic)}
              className={cn(
                "inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer",
                isPublic
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "border-border/70 bg-background/70 text-muted-foreground hover:text-foreground"
              )}
              title={
                isPublic
                  ? isRw
                    ? "Buri wese ashobora kwinjira"
                    : "Anyone can join"
                  : isRw
                  ? "Bisaba kode"
                  : "Code required"
              }
            >
              {togglingPublic ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : isPublic ? (
                <Globe className="h-3 w-3" />
              ) : (
                <Lock className="h-3 w-3" />
              )}
              <span>{publicLabel}</span>
            </button>
          ) : isPublic !== undefined ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[11px] font-medium",
                isPublic ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
              )}
            >
              {isPublic ? <Globe className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
              <span>{publicLabel}</span>
            </span>
          ) : null}
        </div>

        <div className="relative flex items-center gap-1.5 shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border/70 bg-background/80 hover:bg-muted text-xs font-medium text-foreground transition-colors whitespace-nowrap cursor-pointer"
          >
            {copiedCode ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            <span>{copyLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => setShareMenuOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/15 text-xs font-semibold text-primary transition-colors whitespace-nowrap cursor-pointer"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>{shareLabel}</span>
          </button>

          {shareMenuOpen && (
            <div className="absolute right-0 top-full mt-1.5 z-50 w-48 rounded-xl border border-border bg-popover p-1.5 shadow-lg space-y-1">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setShareMenuOpen(false)}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                <MessageCircle className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span>WhatsApp</span>
              </a>
              <a
                href={smsHref}
                onClick={() => setShareMenuOpen(false)}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                <MessageSquare className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                <span>{isRw ? "Ubutumwa (SMS)" : isFr ? "Messages (SMS)" : "Messages"}</span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-foreground hover:bg-muted transition-colors text-left cursor-pointer"
              >
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                ) : (
                  <Link2 className="h-3.5 w-3.5 text-primary shrink-0" />
                )}
                <span>{isRw ? "Koporora ihuza" : isFr ? "Copier le lien" : "Copy Link"}</span>
              </button>
              {canNativeShare && (
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-foreground hover:bg-muted transition-colors text-left cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span>{isRw ? "Izindi porogaramu" : isFr ? "Autres apps" : "More apps"}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "rounded-xl border border-primary/30 bg-primary/[0.04] dark:bg-zinc-900/60 p-4 space-y-3.5",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>{isRw ? "Kode y'Icyumba" : isFr ? "Code de la salle" : "Room Code"}</span>
            {examLanguage && (
              <>
                <span aria-hidden="true">·</span>
                <span>{examLanguage}</span>
              </>
            )}
          </div>
          <p className="font-mono text-xl sm:text-2xl font-bold tracking-widest text-foreground tabular-nums select-all">
            {roomCode}
          </p>
        </div>

        <div className="relative flex items-center gap-2 shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground transition-colors whitespace-nowrap cursor-pointer"
          >
            {copiedCode ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            <span>{copyLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => setShareMenuOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-primary/40 bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>{shareLabel}</span>
          </button>

          {shareMenuOpen && (
            <div className="absolute right-0 top-full mt-1.5 z-50 w-48 rounded-xl border border-border bg-popover p-1.5 shadow-lg space-y-1">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setShareMenuOpen(false)}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                <MessageCircle className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                <span>WhatsApp</span>
              </a>
              <a
                href={smsHref}
                onClick={() => setShareMenuOpen(false)}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                <MessageSquare className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                <span>{isRw ? "Ubutumwa (SMS)" : isFr ? "Messages (SMS)" : "Messages"}</span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-foreground hover:bg-muted transition-colors text-left cursor-pointer"
              >
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                ) : (
                  <Link2 className="h-3.5 w-3.5 text-primary shrink-0" />
                )}
                <span>{isRw ? "Koporora ihuza" : isFr ? "Copier le lien" : "Copy Link"}</span>
              </button>
              {canNativeShare && (
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-foreground hover:bg-muted transition-colors text-left cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span>{isRw ? "Izindi porogaramu" : isFr ? "Autres apps" : "More apps"}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Quick Direct Share Row + Optional Public Toggle + Enter Room CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/50">
        <div className="flex flex-wrap items-center gap-1.5">
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-border/70 bg-background/70 hover:bg-muted text-xs font-medium text-foreground transition-colors whitespace-nowrap"
          >
            <MessageCircle className="h-3.5 w-3.5 text-emerald-500" />
            <span>WhatsApp</span>
          </a>
          <a
            href={smsHref}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-border/70 bg-background/70 hover:bg-muted text-xs font-medium text-foreground transition-colors whitespace-nowrap"
          >
            <MessageSquare className="h-3.5 w-3.5 text-sky-500" />
            <span>Messages</span>
          </a>
          {onTogglePublic && (
            <button
              type="button"
              disabled={togglingPublic}
              onClick={() => onTogglePublic(!isPublic)}
              className={cn(
                "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer",
                isPublic
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  : "border-border/70 bg-background/70 text-muted-foreground hover:text-foreground hover:bg-muted"
              )}
            >
              {togglingPublic ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : isPublic ? (
                <Globe className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
              <span>{publicLabel}</span>
            </button>
          )}
        </div>

        {onEnterRoom && (
          <button
            type="button"
            onClick={onEnterRoom}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <span>
              {enterRoomLabel ||
                (isRw ? "Injira mu cyumba" : isFr ? "Entrer dans la salle" : "Enter Room")}
            </span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
