#!/usr/bin/env node
/**
 * One-time maintenance script to shrink Supabase DB & Storage egress:
 *   1. Moves any existing base64 `data:image/...` strings in `user_profiles.avatar_url`
 *      into Supabase Storage (`images/profile-pictures/<id>.webp`) with 1-year cacheControl.
 *   2. Reports (and optionally removes) legacy `.wav` files in `tts-audio` where a `.mp3`
 *      with the same base filename already exists.
 *
 * Usage (dry-run by default):
 *   node scripts/cleanup-base64-avatars.js
 *   node scripts/cleanup-base64-avatars.js --apply
 *   node scripts/cleanup-base64-avatars.js --apply --delete-old-wavs
 */

require("dotenv").config({ path: ".env.local" });
require("dotenv").config({ path: ".env" });

const { createClient } = require("@supabase/supabase-js");
const sharp = require("sharp");

const APPLY = process.argv.includes("--apply");
const DELETE_OLD_WAVS = process.argv.includes("--delete-old-wavs");

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const BASE64_IMAGE_RE = /^data:(image\/(?:jpeg|jpg|png|webp|gif|bmp|avif));base64,([A-Za-z0-9+/=\s]+)$/i;

async function migrateBase64Avatars() {
  console.log(`\n[1/2] Scanning user_profiles for base64 avatar_url (${APPLY ? "APPLY" : "DRY-RUN"})...`);
  let migrated = 0;
  let skipped = 0;
  let savedBytes = 0;
  let offset = 0;
  const pageSize = 50;

  while (true) {
    const { data: rows, error } = await supabase
      .from("user_profiles")
      .select("id, avatar_url")
      .like("avatar_url", "data:image/%")
      .range(offset, offset + pageSize - 1);

    if (error) {
      console.error("Error querying user_profiles:", error.message);
      break;
    }
    if (!rows || rows.length === 0) break;

    for (const row of rows) {
      const match = BASE64_IMAGE_RE.exec(String(row.avatar_url || "").trim());
      if (!match) {
        skipped++;
        continue;
      }

      const rawBuffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
      const rawBytes = rawBuffer.length;
      if (rawBytes === 0 || rawBytes > 5 * 1024 * 1024) {
        skipped++;
        continue;
      }

      const compressed = await sharp(rawBuffer)
        .rotate()
        .resize(256, 256, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 78 })
        .toBuffer();

      const storagePath = `profile-pictures/${row.id}.webp`;
      savedBytes += Math.max(0, rawBytes - compressed.length);

      if (!APPLY) {
        console.log(
          `  [dry-run] user ${row.id}: ${(rawBytes / 1024).toFixed(1)} KB -> ${(compressed.length / 1024).toFixed(1)} KB WebP`
        );
        migrated++;
        continue;
      }

      const { error: uploadErr } = await supabase.storage
        .from("images")
        .upload(storagePath, compressed, {
          contentType: "image/webp",
          cacheControl: "31536000",
          upsert: true,
        });

      if (uploadErr) {
        console.warn(`  [skip] upload failed for ${row.id}:`, uploadErr.message);
        skipped++;
        continue;
      }

      const { data: pub } = supabase.storage.from("images").getPublicUrl(storagePath);
      if (!pub?.publicUrl) {
        skipped++;
        continue;
      }

      const { error: updErr } = await supabase
        .from("user_profiles")
        .update({ avatar_url: pub.publicUrl })
        .eq("id", row.id);

      if (updErr) {
        console.warn(`  [skip] profile update failed for ${row.id}:`, updErr.message);
        skipped++;
        continue;
      }

      migrated++;
      console.log(
        `  [ok] user ${row.id}: ${(rawBytes / 1024).toFixed(1)} KB -> ${(compressed.length / 1024).toFixed(1)} KB`
      );
    }

    if (APPLY) {
      // Migrated rows no longer match `LIKE 'data:image/%'`; only advance past skipped rows
      if (skipped === 0 && rows.length < pageSize) break;
      offset += skipped;
    } else {
      if (rows.length < pageSize) break;
      offset += pageSize;
    }
  }

  console.log(
    `Avatar scan complete: ${migrated} ${APPLY ? "migrated" : "ready to migrate"}, ${skipped} skipped, ~${(savedBytes / 1024).toFixed(1)} KB saved per full-table scan.`
  );
}

async function cleanupLegacyWavs() {
  console.log(`\n[2/2] Scanning tts-audio bucket for duplicate .wav files (${DELETE_OLD_WAVS && APPLY ? "DELETE" : "REPORT ONLY"})...`);
  const { data: folders, error } = await supabase.storage
    .from("tts-audio")
    .list("questions", { limit: 500 });

  if (error) {
    console.warn("Could not list tts-audio/questions:", error.message);
    return;
  }

  const removable = [];
  for (const entry of folders || []) {
    if (!entry?.name || entry.name.includes(".")) continue;
    const prefix = `questions/${entry.name}`;
    const { data: files } = await supabase.storage.from("tts-audio").list(prefix, { limit: 200 });
    if (!files || files.length === 0) continue;

    const names = new Set(files.map((f) => f.name));
    for (const f of files) {
      if (f.name.endsWith(".wav")) {
        const mp3Twin = f.name.replace(/\.wav$/, ".mp3");
        if (names.has(mp3Twin)) {
          removable.push(`${prefix}/${f.name}`);
        }
      }
    }
  }

  console.log(`Found ${removable.length} legacy .wav file(s) with an existing .mp3 replacement.`);
  if (removable.length > 0 && APPLY && DELETE_OLD_WAVS) {
    for (let i = 0; i < removable.length; i += 100) {
      const batch = removable.slice(i, i + 100);
      const { error: rmErr } = await supabase.storage.from("tts-audio").remove(batch);
      if (rmErr) console.warn("Error removing batch:", rmErr.message);
    }
    console.log(`Deleted ${removable.length} duplicate .wav file(s).`);
  }
}

(async () => {
  await migrateBase64Avatars();
  await cleanupLegacyWavs();
})().catch((err) => {
  console.error("Cleanup script failed:", err);
  process.exit(1);
});
