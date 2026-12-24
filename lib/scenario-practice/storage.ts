export interface ScenarioLevelProgress {
  stars: number;
  attempts: number;
  bestSolvedAt?: string;
  lastOrder?: string[];
}

export type ScenarioProgressMap = Record<string, ScenarioLevelProgress>;

const STUDENT_KEY_PREFIX = "navo_scenario_progress_v1_";
const ADMIN_PREVIEW_KEY = "navo_scenario_admin_preview_v1";
const AUDIO_MUTED_KEY = "navo_scenario_audio_muted";

export function getScenarioStorageKey(userId?: string | null, adminPreview = false): string {
  if (adminPreview) return ADMIN_PREVIEW_KEY;
  return `${STUDENT_KEY_PREFIX}${userId || "guest"}`;
}

export function loadScenarioProgress(userId?: string | null, adminPreview = false): ScenarioProgressMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(getScenarioStorageKey(userId, adminPreview));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveScenarioProgress(
  progress: ScenarioProgressMap,
  userId?: string | null,
  adminPreview = false
): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getScenarioStorageKey(userId, adminPreview), JSON.stringify(progress));
  } catch {
    // ignore storage quota errors
  }
}

export function clearScenarioProgress(userId?: string | null, adminPreview = false): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(getScenarioStorageKey(userId, adminPreview));
  } catch {
    // ignore
  }
}

export function loadScenarioAudioMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(AUDIO_MUTED_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveScenarioAudioMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(AUDIO_MUTED_KEY, String(muted));
  } catch {
    // ignore
  }
}

export function computeStarsForAttempt(attemptNumber: number): number {
  if (attemptNumber <= 1) return 3;
  if (attemptNumber === 2) return 2;
  return 1;
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === "suspended") {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function playScenarioSound(
  kind: "tap" | "undo" | "pass" | "fail",
  muted = false
): void {
  if (muted || typeof window === "undefined") return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const playTone = (
      freq: number,
      startOffset: number,
      duration: number,
      type: OscillatorType,
      peakGain: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (kind === "tap") {
      playTone(580, 0, 0.08, "triangle", 0.08);
    } else if (kind === "undo") {
      playTone(390, 0, 0.08, "sine", 0.06);
    } else if (kind === "pass") {
      playTone(523.25, 0, 0.14, "triangle", 0.09);
      playTone(659.25, 0.09, 0.16, "triangle", 0.09);
      playTone(783.99, 0.18, 0.24, "triangle", 0.11);
    } else if (kind === "fail") {
      playTone(260, 0, 0.15, "sawtooth", 0.05);
      playTone(210, 0.12, 0.22, "sawtooth", 0.05);
    }
  } catch {
    // ignore Web Audio restriction errors
  }
}
