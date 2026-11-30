export type EmojiAnimationPreset = "float" | "bounce" | "pulse" | "wiggle" | "none";

export interface DidYouKnowTip {
  id: string;
  title?: string;
  message: string;
  emoji?: string;
  emoji_animation: EmojiAnimationPreset;
  gif_url?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type ExamQuestionReportStatus = "open" | "resolved" | "dismissed";

export interface ExamQuestionReport {
  id: string;
  question_id: string;
  category_id: string;
  question_text: string;
  exam_language: string;
  description: string;
  reporter_id: string;
  reporter_name: string;
  reporter_email?: string;
  status: ExamQuestionReportStatus;
  created_at: string;
  resolved_at?: string;
  resolved_by?: string;
}

export const DID_YOU_KNOW_EMOJIS = [
  "💡",
  "🚀",
  "🚦",
  "⭐",
  "📘",
  "🎯",
  "🔥",
  "🛡️",
  "✨",
  "🎓",
  "🚗",
  "📢",
] as const;

export const EMOJI_ANIMATION_OPTIONS: {
  value: EmojiAnimationPreset;
  label: string;
}[] = [
  { value: "float", label: "Float" },
  { value: "bounce", label: "Bounce" },
  { value: "pulse", label: "Pulse" },
  { value: "wiggle", label: "Wiggle" },
  { value: "none", label: "Static" },
];

export function sanitizeSafeImageUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}

export function getWaruzikoHeading(language?: string | null): string {
  const norm = (language || "").toLowerCase();
  if (norm === "kinyarwanda" || norm === "rw") return "Waruziko?";
  if (norm === "french" || norm === "fr") return "Le saviez-vous ?";
  return "Did you know?";
}

export function getQuestionReportHeading(language?: string | null): string {
  const norm = (language || "").toLowerCase();
  if (norm === "kinyarwanda" || norm === "rw") return "Ni kibazo iki?";
  if (norm === "french" || norm === "fr") return "Quel est le problème ?";
  return "What is wrong?";
}
