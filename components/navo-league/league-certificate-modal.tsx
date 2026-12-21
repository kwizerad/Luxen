"use client";

import { useCallback, useRef, useState } from "react";
import { Award, Check, Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatKigaliDate } from "@/lib/navo-league";
import { formatDuration, type LocFn } from "./league-utils";

interface LeagueCertificateModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentName: string;
  seasonName: string;
  score: number;
  durationSeconds?: number | null;
  achievedAt?: string | null;
  rank?: number | null;
  loc: LocFn;
}

export function LeagueCertificateModal({
  open,
  onOpenChange,
  studentName,
  seasonName,
  score,
  durationSeconds,
  achievedAt,
  rank,
  loc,
}: LeagueCertificateModalProps) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const dateText = formatKigaliDate(achievedAt || new Date().toISOString(), true);
  const shareText = `I passed ${seasonName} with ${score}%${
    rank ? ` (Rank #${rank})` : ""
  }${durationSeconds ? ` in ${formatDuration(durationSeconds)}` : ""} — ${dateText}.`;

  const renderCertificateCanvas = useCallback((): HTMLCanvasElement | null => {
    const canvas = canvasRef.current || document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 760;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    // Deep slate editorial background
    const bg = ctx.createLinearGradient(0, 0, 1200, 760);
    bg.addColorStop(0, "#0b1220");
    bg.addColorStop(0.55, "#111827");
    bg.addColorStop(1, "#1e1b14");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1200, 760);

    // Subtle warm gold border frame
    ctx.strokeStyle = "rgba(245, 158, 11, 0.55)";
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, 1128, 688);
    ctx.strokeStyle = "rgba(245, 158, 11, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(52, 52, 1096, 656);

    // Top accent bar
    const bar = ctx.createLinearGradient(460, 96, 740, 96);
    bar.addColorStop(0, "rgba(245, 158, 11, 0)");
    bar.addColorStop(0.5, "#f59e0b");
    bar.addColorStop(1, "rgba(245, 158, 11, 0)");
    ctx.fillStyle = bar;
    ctx.fillRect(460, 112, 280, 3);

    // Header label
    ctx.textAlign = "center";
    ctx.fillStyle = "#f59e0b";
    ctx.font = "700 22px system-ui, -apple-system, sans-serif";
    ctx.fillText("CERTIFICATE OF ACHIEVEMENT", 600, 156);

    // League name
    ctx.fillStyle = "rgba(226, 232, 240, 0.8)";
    ctx.font = "600 26px system-ui, -apple-system, sans-serif";
    ctx.fillText(seasonName.slice(0, 60), 600, 206);

    // Awarded to
    ctx.fillStyle = "rgba(148, 163, 184, 0.9)";
    ctx.font = "500 20px system-ui, -apple-system, sans-serif";
    ctx.fillText("AWARDED TO", 600, 286);

    // Student Name
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 58px system-ui, -apple-system, sans-serif";
    ctx.fillText((studentName || "Champion").slice(0, 38), 600, 356);

    // Divider line
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(320, 392);
    ctx.lineTo(880, 392);
    ctx.stroke();

    // Score & details row
    ctx.fillStyle = "#10b981";
    ctx.font = "800 72px ui-monospace, SFMono-Regular, monospace";
    ctx.fillText(`${score}%`, rank ? 430 : 600, 502);

    ctx.fillStyle = "rgba(148, 163, 184, 0.9)";
    ctx.font = "600 18px system-ui, -apple-system, sans-serif";
    ctx.fillText("FINAL SCORE", rank ? 430 : 600, 536);

    if (rank) {
      ctx.fillStyle = "#f59e0b";
      ctx.font = "800 72px ui-monospace, SFMono-Regular, monospace";
      ctx.fillText(`#${rank}`, 770, 502);
      ctx.fillStyle = "rgba(148, 163, 184, 0.9)";
      ctx.font = "600 18px system-ui, -apple-system, sans-serif";
      ctx.fillText("STANDINGS RANK", 770, 536);
    }

    // Bottom meta
    ctx.fillStyle = "rgba(203, 213, 225, 0.85)";
    ctx.font = "500 20px system-ui, -apple-system, sans-serif";
    const meta = durationSeconds
      ? `${dateText}  ·  Completed in ${formatDuration(durationSeconds)}`
      : dateText;
    ctx.fillText(meta, 600, 622);

    ctx.fillStyle = "rgba(148, 163, 184, 0.7)";
    ctx.font = "600 16px system-ui, -apple-system, sans-serif";
    ctx.fillText("NAVO LEAGUE CHAMPIONSHIP", 600, 668);

    return canvas;
  }, [dateText, durationSeconds, rank, score, seasonName, studentName]);

  const handleDownload = () => {
    setDownloading(true);
    try {
      const canvas = renderCertificateCanvas();
      if (!canvas) throw new Error("Canvas unavailable");
      const url = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      const slug = seasonName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      link.href = url;
      link.download = `${slug || "navo-league"}-certificate.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(loc("Certificate saved!", "Icyemezo cyabitswe!", "Certificat téléchargé !"));
    } catch {
      toast.error(loc("Could not create certificate.", "Ntibyakunze gukora icyemezo.", "Échec de création."));
    } finally {
      setDownloading(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      toast.success(loc("Achievement summary copied!", "Incamake yakoporowe!", "Résumé copié !"));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(loc("Could not copy text.", "Ntibyakunze gukoporora.", "Copie impossible."));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="pr-12">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Award className="h-4 w-4 text-amber-500 shrink-0" />
            <span>
              {loc("Winner Achievement Card", "Icyemezo cy'Uwatsinze", "Certificat de réussite")}
            </span>
          </DialogTitle>
          <DialogDescription>
            {loc(
              "Download your PNG certificate or copy your result summary.",
              "Kuramo icyemezo cyawe cyangwa ukoporore amanota yawe.",
              "Téléchargez votre certificat PNG ou copiez votre résultat."
            )}
          </DialogDescription>
        </DialogHeader>

        {/* Visual Preview Card */}
        <div className="rounded-xl border border-amber-500/40 bg-gradient-to-br from-[#0b1220] via-[#111827] to-[#1e1b14] p-6 text-center space-y-3 text-white">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-400">
            {loc("Certificate of Achievement", "Icyemezo cy'Intsinzi", "Certificat de réussite")}
          </p>
          <p className="text-xs text-slate-300 truncate">{seasonName}</p>
          <p className="text-xl sm:text-2xl font-extrabold tracking-tight truncate">
            {studentName}
          </p>
          <div className="flex items-center justify-center gap-6 pt-2 tabular-nums">
            <div>
              <p className="text-3xl font-black font-mono text-emerald-400">{score}%</p>
              <p className="text-[10px] uppercase tracking-wider text-slate-400">
                {loc("Score", "Amanota", "Score")}
              </p>
            </div>
            {rank ? (
              <div>
                <p className="text-3xl font-black font-mono text-amber-400">#{rank}</p>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">
                  {loc("Rank", "Umwanya", "Rang")}
                </p>
              </div>
            ) : null}
          </div>
          <p className="text-[11px] text-slate-400 tabular-nums pt-1">
            {dateText}
            {durationSeconds ? ` · ${formatDuration(durationSeconds)}` : ""}
          </p>
          <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleCopy()}
            className="min-h-[40px] gap-1.5"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
            <span>
              {copied
                ? loc("Copied", "Byakoporowe", "Copié")
                : loc("Copy Text", "Koporora", "Copier")}
            </span>
          </Button>
          <Button
            type="button"
            disabled={downloading}
            onClick={handleDownload}
            className="min-h-[40px] gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
          >
            <Download className="h-4 w-4" />
            <span>
              {loc("Download PNG", "Kuramo PNG", "Télécharger PNG")}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
