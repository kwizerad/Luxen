import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyAdminRequest } from "@/lib/admin-auth-server";
import { CACHE_KEYS, invalidateCache } from "@/lib/server-cache";
import {
  sanitizeSafeImageUrl,
  type DidYouKnowTip,
  type EmojiAnimationPreset,
} from "@/lib/navo-features";

export const dynamic = "force-dynamic";

const CONFIG_KEY = "did_you_know_tips";
const VALID_ANIMATIONS: EmojiAnimationPreset[] = ["float", "bounce", "pulse", "wiggle", "none"];

async function readTips(): Promise<DidYouKnowTip[]> {
  const adminClient = createAdminClient();
  const { data, error } = await adminClient
    .from("system_config")
    .select("value")
    .eq("key", CONFIG_KEY)
    .maybeSingle();

  if (error || !data?.value) return [];
  try {
    const parsed = JSON.parse(data.value);
    return Array.isArray(parsed) ? (parsed as DidYouKnowTip[]) : [];
  } catch {
    return [];
  }
}

async function writeTips(tips: DidYouKnowTip[]) {
  const adminClient = createAdminClient();
  const now = new Date().toISOString();
  const { error } = await adminClient.from("system_config").upsert(
    {
      key: CONFIG_KEY,
      value: JSON.stringify(tips),
      description: "Admin-managed Waruziko / Did you know tips for student desktop",
      updated_at: now,
    },
    { onConflict: "key" }
  );
  if (error) throw error;
  invalidateCache(CACHE_KEYS.SYSTEM_CONFIG_ALL);
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const includeAll = searchParams.get("all") === "1";

    if (includeAll) {
      const { user, isAdminUser } = await verifyAdminRequest(request);
      if (!user) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      if (!isAdminUser) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const tips = await readTips();
      return NextResponse.json({ tips }, { headers: { "Cache-Control": "no-store" } });
    }

    const tips = await readTips();
    const activeTips = tips.filter((tip) => tip.is_active);
    return NextResponse.json({ tips: activeTips }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load tips";
    return NextResponse.json({ error: message, tips: [] }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const message = typeof body.message === "string" ? body.message.trim().slice(0, 400) : "";
    if (!message) {
      return NextResponse.json({ error: "Tip message is required" }, { status: 400 });
    }

    const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
    const emoji = typeof body.emoji === "string" ? body.emoji.trim().slice(0, 16) : "";
    const rawAnim = typeof body.emoji_animation === "string" ? body.emoji_animation : "float";
    const emojiAnimation: EmojiAnimationPreset = VALID_ANIMATIONS.includes(rawAnim as EmojiAnimationPreset)
      ? (rawAnim as EmojiAnimationPreset)
      : "float";
    const rawGifUrl = typeof body.gif_url === "string" ? body.gif_url.trim() : "";
    const gifUrl = sanitizeSafeImageUrl(rawGifUrl);
    if (rawGifUrl && !gifUrl) {
      return NextResponse.json(
        { error: "GIF URL must be a valid http(s):// URL or / path" },
        { status: 400 }
      );
    }
    const isActive = body.is_active !== false;

    const now = new Date().toISOString();
    const newTip: DidYouKnowTip = {
      id: `tip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      title: title || undefined,
      message,
      emoji: emoji || undefined,
      emoji_animation: emojiAnimation,
      gif_url: gifUrl || undefined,
      is_active: isActive,
      created_at: now,
      updated_at: now,
    };

    const existing = await readTips();
    const updated = [newTip, ...existing];
    await writeTips(updated);

    return NextResponse.json({ tip: newTip, tips: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create tip";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json({ error: "Tip ID is required" }, { status: 400 });
    }

    const existing = await readTips();
    const found = existing.find((t) => t.id === id);
    if (!found) {
      return NextResponse.json({ error: "Tip not found" }, { status: 404 });
    }

    const now = new Date().toISOString();
    const updated = existing.map((tip) => {
      if (tip.id !== id) return tip;
      const nextMessage =
        typeof body.message === "string" ? body.message.trim().slice(0, 400) : tip.message;
      const nextTitle =
        body.title !== undefined
          ? (typeof body.title === "string" ? body.title.trim().slice(0, 120) : "") || undefined
          : tip.title;
      const nextEmoji =
        body.emoji !== undefined
          ? (typeof body.emoji === "string" ? body.emoji.trim().slice(0, 16) : "") || undefined
          : tip.emoji;
      const rawAnim =
        typeof body.emoji_animation === "string" ? body.emoji_animation : tip.emoji_animation;
      const nextAnim: EmojiAnimationPreset = VALID_ANIMATIONS.includes(rawAnim as EmojiAnimationPreset)
        ? (rawAnim as EmojiAnimationPreset)
        : tip.emoji_animation;
      const rawNextGif =
        body.gif_url !== undefined && typeof body.gif_url === "string" ? body.gif_url.trim() : null;
      if (rawNextGif && !sanitizeSafeImageUrl(rawNextGif)) {
        throw new Error("INVALID_GIF_URL");
      }
      const nextGifUrl =
        body.gif_url !== undefined
          ? sanitizeSafeImageUrl(rawNextGif || "") || undefined
          : tip.gif_url;
      const nextActive = typeof body.is_active === "boolean" ? body.is_active : tip.is_active;

      return {
        ...tip,
        title: nextTitle,
        message: nextMessage || tip.message,
        emoji: nextEmoji,
        emoji_animation: nextAnim,
        gif_url: nextGifUrl,
        is_active: nextActive,
        updated_at: now,
      };
    });

    await writeTips(updated);
    return NextResponse.json({ tips: updated });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_GIF_URL") {
      return NextResponse.json(
        { error: "GIF URL must be a valid http(s):// URL or / path" },
        { status: 400 }
      );
    }
    const message = error instanceof Error ? error.message : "Failed to update tip";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json({ error: "Tip ID is required" }, { status: 400 });
    }

    const existing = await readTips();
    const updated = existing.filter((t) => t.id !== id);
    await writeTips(updated);

    return NextResponse.json({ tips: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete tip";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
