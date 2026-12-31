import type { SupabaseClient } from "@supabase/supabase-js";
import { compressUploadedImage } from "@/lib/server-image-compress";

const BASE64_IMAGE_RE = /^data:(image\/(?:jpeg|jpg|png|webp|gif|bmp|avif));base64,([A-Za-z0-9+/=\s]+)$/i;

/**
 * Ensures an avatar URL stored in `user_profiles.avatar_url` is NEVER a raw
 * base64 data URI. When given a base64 raster image, compresses it with Sharp
 * to a small WebP/JPEG, uploads it to Supabase Storage with 1-year immutable
 * CDN caching, and returns the public URL. Non-base64 URLs pass through.
 * Returns `null` if input is empty or a base64 upload fails.
 */
export async function ensureStoredAvatarUrl(
  adminClient: SupabaseClient,
  userId: string,
  rawUrl: string | null | undefined
): Promise<string | null> {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Already a normal URL or relative path — pass through
  if (!trimmed.toLowerCase().startsWith("data:")) {
    return trimmed;
  }

  // Never store non-raster or SVG data URIs
  const match = BASE64_IMAGE_RE.exec(trimmed);
  if (!match || !userId) return null;

  try {
    const mimeType = match[1].toLowerCase();
    const base64Body = match[2].replace(/\s+/g, "");
    const rawBuffer = Buffer.from(base64Body, "base64");
    if (rawBuffer.length === 0 || rawBuffer.length > 5 * 1024 * 1024) {
      return null;
    }

    const { buffer, contentType, extension } = await compressUploadedImage(
      rawBuffer,
      mimeType,
      `avatar.${mimeType.split("/")[1] || "jpg"}`,
      {
        maxDimension: 256,
        quality: 78,
        minBytesToCompress: 1024,
      }
    );

    const filePath = `profile-pictures/${userId}.${extension}`;
    const { error: uploadError } = await adminClient.storage
      .from("images")
      .upload(filePath, buffer, {
        contentType,
        cacheControl: "31536000",
        upsert: true,
      });

    if (uploadError) {
      console.warn("[avatar-uploader] Storage upload failed; refusing base64 DB write:", uploadError.message);
      return null;
    }

    const { data } = adminClient.storage.from("images").getPublicUrl(filePath);
    return data?.publicUrl || null;
  } catch (err) {
    console.warn("[avatar-uploader] Failed to convert base64 avatar:", err);
    return null;
  }
}
