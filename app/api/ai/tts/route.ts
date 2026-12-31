import { NextRequest, NextResponse } from "next/server";
import { ai } from "@/lib/ai/gemini-client";
import { pcmToWav } from "@/lib/ai/audio-utils";
import { createAdminClient } from "@/lib/supabase/admin";
import { CACHE_KEYS, getCached, invalidateCache } from "@/lib/server-cache";
import crypto from "crypto";
import { execFile } from "child_process";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";

const TTS_AUDIO_INDEX_CACHE_KEY = "tts:audio_index";
let ttsBucketEnsured = false;

async function compressWavToMp3(
  wavBuffer: Buffer
): Promise<{ buffer: Buffer; contentType: string; extension: "mp3" | "wav" }> {
  const id = crypto.randomBytes(6).toString("hex");
  const tmpIn = path.join(os.tmpdir(), `tts_${id}.wav`);
  const tmpOut = path.join(os.tmpdir(), `tts_${id}.mp3`);
  try {
    await fs.writeFile(tmpIn, wavBuffer);
    await execFileAsync("ffmpeg", [
      "-y",
      "-i",
      tmpIn,
      "-ac",
      "1",
      "-ar",
      "24000",
      "-codec:a",
      "libmp3lame",
      "-b:a",
      "40k",
      tmpOut,
    ]);
    const mp3Buffer = await fs.readFile(tmpOut);
    if (mp3Buffer.length > 0 && mp3Buffer.length < wavBuffer.length) {
      return { buffer: mp3Buffer, contentType: "audio/mpeg", extension: "mp3" };
    }
  } catch {
    // Fallback to WAV if ffmpeg is unavailable in runtime environment
  } finally {
    await fs.unlink(tmpIn).catch(() => {});
    await fs.unlink(tmpOut).catch(() => {});
  }
  return { buffer: wavBuffer, contentType: "audio/wav", extension: "wav" };
}

async function getTTSAudioIndex(supabase: ReturnType<typeof createAdminClient>): Promise<Set<string>> {
  return getCached<Set<string>>(TTS_AUDIO_INDEX_CACHE_KEY, 300_000, async () => {
    const { data, error } = await supabase
      .from("course_ai_cache")
      .select("entity_id, target_language")
      .eq("feature_type", "tts_audio");

    if (error) {
      throw error;
    }

    const keys = new Set<string>();
    for (const row of data || []) {
      if (row.entity_id && row.target_language) {
        keys.add(`${row.entity_id}:${row.target_language}`);
      }
    }
    return keys;
  });
}

function isQuotaError(error: any): boolean {
  const status = error?.status || error?.code || error?.httpStatus || error?.response?.status;
  if (status === 429 || status === "RESOURCE_EXHAUSTED") return true;
  const msg = String(error?.message || error?.error?.message || error || "").toLowerCase();
  return (
    msg.includes("quota") ||
    msg.includes("resource_exhausted") ||
    msg.includes("rate limit") ||
    msg.includes("rate_limit") ||
    msg.includes("too many requests") ||
    msg.includes("429") ||
    msg.includes("limit") ||
    msg.includes("exceeded") ||
    msg.includes("billing") ||
    msg.includes("insufficient")
  );
}

async function disableTTSInSystemConfig(supabase: ReturnType<typeof createAdminClient>) {
  try {
    const now = new Date().toISOString();
    const entries = [
      { key: "tts_master_enabled", value: "false", description: "Master switch for Text-to-Speech audio (Auto-disabled on quota limit)" },
      { key: "tts_learning_enabled", value: "false", description: "Enable or disable TTS inside course lessons" },
      { key: "tts_exams_enabled", value: "false", description: "Enable or disable TTS in practice exams and questions" },
      { key: "tts_gemini_neural_enabled", value: "false", description: "Master switch to enable or disable Gemini Neural AI TTS generation" },
    ];
    for (const item of entries) {
      await supabase.from("system_config").upsert(
        { key: item.key, value: item.value, description: item.description, updated_at: now },
        { onConflict: "key" }
      );
    }
    invalidateCache(CACHE_KEYS.SYSTEM_CONFIG_ALL);
  } catch (err) {
    console.warn("Failed to auto-disable TTS in system_config:", err);
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get("scope");
    const entityId = searchParams.get("entityId")?.trim() || "";
    const language = searchParams.get("language") || "English";
    const normLang =
      language.toLowerCase().includes("kinya") || language === "rw"
        ? "Kinyarwanda"
        : language.toLowerCase().includes("fren") || language === "fr"
        ? "French"
        : "English";

    const supabase = createAdminClient();
    const { data: configRows, error: configError } = await supabase
      .from("system_config")
      .select("key, value")
      .in("key", [
        "tts_master_enabled",
        `tts_language_${normLang.toLowerCase()}_enabled`,
        "tts_learning_enabled",
        "tts_exams_enabled",
        "tts_prefer_imported_audio",
        "tts_gemini_neural_enabled",
        `tts_gemini_${normLang.toLowerCase()}_enabled`,
      ]);

    if (configError) {
      throw configError;
    }

    let masterEnabled = true;
    let langEnabled = true;
    let learningEnabled = true;
    let examsEnabled = true;
    let preferImportedAudio = true;
    let geminiNeuralEnabled = true;
    let geminiLangEnabled = true;

    if (configRows && configRows.length > 0) {
      masterEnabled = configRows.find((r) => r.key === "tts_master_enabled")?.value !== "false";
      langEnabled = configRows.find((r) => r.key === `tts_language_${normLang.toLowerCase()}_enabled`)?.value !== "false";
      learningEnabled = configRows.find((r) => r.key === "tts_learning_enabled")?.value !== "false";
      examsEnabled = configRows.find((r) => r.key === "tts_exams_enabled")?.value !== "false";
      preferImportedAudio = configRows.find((r) => r.key === "tts_prefer_imported_audio")?.value !== "false";
      geminiNeuralEnabled = configRows.find((r) => r.key === "tts_gemini_neural_enabled")?.value !== "false";
      geminiLangEnabled = configRows.find((r) => r.key === `tts_gemini_${normLang.toLowerCase()}_enabled`)?.value !== "false";
    }

    let enabled = masterEnabled && langEnabled;
    if (scope === "exam" && !examsEnabled) enabled = false;
    if (scope === "learning" && !learningEnabled) enabled = false;

    if (enabled && (!geminiNeuralEnabled || !geminiLangEnabled)) {
      if (!preferImportedAudio || !entityId) {
        enabled = false;
      } else {
        const audioIndex = await getTTSAudioIndex(supabase);
        if (!audioIndex.has(`${entityId}:${normLang}`)) {
          enabled = false;
        }
      }
    }

    return NextResponse.json(
      {
        enabled,
        masterEnabled,
        langEnabled,
        learningEnabled,
        examsEnabled,
        preferImportedAudio,
        geminiNeuralEnabled,
        geminiLangEnabled,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.warn("GET /api/ai/tts failed closed:", err);
    return NextResponse.json(
      { enabled: false },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: NextRequest) {
  const supabase = createAdminClient();
  let scope: string | undefined;

  try {
    const body = await req.json();
    const { text, entityId, language = "English", voice = "Kore", returnDataUrl = true } = body;
    scope = body.scope;

    if (!text || typeof text !== "string" || text.trim().length === 0) {
      return NextResponse.json({ error: "Text is required for TTS generation" }, { status: 400 });
    }

    const trimmedText = text.trim().slice(0, 2500);
    const contentHash = crypto.createHash("md5").update(trimmedText).digest("hex");
    const normLang =
      language.toLowerCase().includes("kinya") || language === "rw"
        ? "Kinyarwanda"
        : language.toLowerCase().includes("fren") || language === "fr"
        ? "French"
        : "English";

    // 1. Check system_config for TTS toggles (fail closed on DB errors)
    let geminiNeuralEnabled = true;
    let geminiLangEnabled = true;
    let preferImportedAudio = true;

    const { data: configRows, error: configError } = await supabase
      .from("system_config")
      .select("key, value")
      .in("key", [
        "tts_master_enabled",
        `tts_language_${normLang.toLowerCase()}_enabled`,
        "tts_learning_enabled",
        "tts_exams_enabled",
        "tts_prefer_imported_audio",
        "tts_gemini_neural_enabled",
        `tts_gemini_${normLang.toLowerCase()}_enabled`,
      ]);

    if (configError) {
      console.error("Failed to check system_config TTS flags:", configError);
      return NextResponse.json(
        { error: "Unable to verify Text-to-Speech configuration.", disabled: true },
        { status: 500 }
      );
    }

    if (configRows && configRows.length > 0) {
      const masterEnabled = configRows.find((r) => r.key === "tts_master_enabled")?.value !== "false";
      const langEnabled = configRows.find((r) => r.key === `tts_language_${normLang.toLowerCase()}_enabled`)?.value !== "false";
      const learningEnabled = configRows.find((r) => r.key === "tts_learning_enabled")?.value !== "false";
      const examsEnabled = configRows.find((r) => r.key === "tts_exams_enabled")?.value !== "false";
      preferImportedAudio = configRows.find((r) => r.key === "tts_prefer_imported_audio")?.value !== "false";
      geminiNeuralEnabled = configRows.find((r) => r.key === "tts_gemini_neural_enabled")?.value !== "false";
      geminiLangEnabled = configRows.find((r) => r.key === `tts_gemini_${normLang.toLowerCase()}_enabled`)?.value !== "false";

      if (!masterEnabled) {
        return NextResponse.json(
          { error: "Text-to-Speech is currently disabled by administrator.", disabled: true, masterEnabled: false },
          { status: 403 }
        );
      }

      if (!langEnabled) {
        return NextResponse.json(
          { error: `Text-to-Speech for ${normLang} is currently disabled by administrator.`, disabled: true },
          { status: 403 }
        );
      }

      if (scope === "exam" && !examsEnabled) {
        return NextResponse.json(
          { error: "Text-to-Speech is currently disabled for exams.", disabled: true },
          { status: 403 }
        );
      }

      if (scope === "learning" && !learningEnabled) {
        return NextResponse.json(
          { error: "Text-to-Speech is currently disabled for learning courses.", disabled: true },
          { status: 403 }
        );
      }
    }

    // 2. Check dedicated Supabase Storage bucket ("tts-audio") and course_ai_cache
    const ttsBucket = "tts-audio";
    const storageFolder = `questions/${entityId || "general"}`;
    const baseFileName = `${contentHash}_${normLang.toLowerCase()}`;
    const mp3FileName = `${baseFileName}.mp3`;
    const wavFileName = `${baseFileName}.wav`;

    // Ensure bucket exists at most once per server process (not on every request)
    if (!ttsBucketEnsured) {
      try {
        await supabase.storage.createBucket(ttsBucket, { public: true });
      } catch {
        // Bucket already exists
      }
      ttsBucketEnsured = true;
    }

    if (entityId && (preferImportedAudio || (geminiNeuralEnabled && geminiLangEnabled))) {
      try {
        // Check imported/cached audio first when preferImportedAudio is enabled
        const { data: cached } = await supabase
          .from("course_ai_cache")
          .select("cached_data, content_hash")
          .eq("entity_id", entityId)
          .eq("target_language", normLang)
          .eq("feature_type", "tts_audio")
          .maybeSingle();

        if (cached?.cached_data?.audioUrl) {
          if (cached.cached_data.isImported && preferImportedAudio) {
            return NextResponse.json({
              success: true,
              audioUrl: cached.cached_data.audioUrl,
              fromCache: true,
              isImported: true,
              sampleRate: 24000,
              voice,
              language: normLang,
            });
          }
          if (cached.content_hash === contentHash && (preferImportedAudio || (geminiNeuralEnabled && geminiLangEnabled))) {
            return NextResponse.json({
              success: true,
              audioUrl: cached.cached_data.audioUrl,
              fromCache: true,
              isImported: Boolean(cached.cached_data.isImported),
              sampleRate: 24000,
              voice,
              language: normLang,
            });
          }
        }

        // Check if generated neural audio file already exists via metadata-only list()
        // (avoids downloading the full audio file just to check existence)
        if (geminiNeuralEnabled && geminiLangEnabled) {
          const { data: existingFiles, error: listError } = await supabase.storage
            .from(ttsBucket)
            .list(storageFolder, { limit: 5, search: baseFileName });

          if (!listError && Array.isArray(existingFiles) && existingFiles.length > 0) {
            const matchedFile =
              existingFiles.find((f) => f.name === mp3FileName) ||
              existingFiles.find((f) => f.name === wavFileName);

            if (matchedFile) {
              const matchedPath = `${storageFolder}/${matchedFile.name}`;
              const { data: publicData } = supabase.storage
                .from(ttsBucket)
                .getPublicUrl(matchedPath);

              if (publicData?.publicUrl) {
                return NextResponse.json({
                  success: true,
                  audioUrl: publicData.publicUrl,
                  fromStorageCache: true,
                  sampleRate: 24000,
                  voice,
                  language: normLang,
                });
              }
            }
          }
        }
      } catch (err) {
        console.warn("Error checking Supabase Storage or cache:", err);
      }
    }

    if (!geminiNeuralEnabled || !geminiLangEnabled) {
      return NextResponse.json(
        { error: "AI Neural Text-to-Speech is currently disabled.", disabled: true },
        { status: 403 }
      );
    }

    const apiKey =
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_AI_API_KEY ||
      process.env.GOOGLE_GENAI_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            "GEMINI_API_KEY is not configured in your environment.",
          disabled: true,
        },
        { status: 500 }
      );
    }

    const styleInstructions: Record<string, string> = {
      English: "Clear, friendly, articulate driving instructor teaching official traffic rules and road safety.",
      French: "Instructeur d'auto-école clair, bienveillant et articulé expliquant le code de la route.",
      Kinyarwanda: "Umwarimu w'amategeko y'umuhanda n'ibimenyetso, usobanura mu buryo bwumvikana neza cyane.",
    };

    const style = styleInstructions[language] || styleInstructions.English;

    // Call Gemini 3.8 Flash Lite TTS
    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash-lite-tts",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: trimmedText,
              speechMetadata: {
                style,
              },
            } as any,
          ],
        },
      ],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice },
          },
        },
      },
    });

    const candidate = response.candidates?.[0];
    const audioPart = candidate?.content?.parts?.find((p: any) => p.inlineData?.data);
    const rawPcmBase64 = audioPart?.inlineData?.data;

    if (!rawPcmBase64) {
      return NextResponse.json(
        { error: "No audio generated from neural model", disabled: scope === "exam" || scope === "learning" },
        { status: 502 }
      );
    }

    const audioBuffer = Buffer.from(rawPcmBase64, "base64");
    const isAlreadyWav =
      audioBuffer.length >= 4 &&
      audioBuffer.toString("ascii", 0, 4) === "RIFF";
    const wavBuffer = isAlreadyWav ? audioBuffer : pcmToWav(audioBuffer, 24000, 1);

    // Compress WAV -> 40kbps mono MP3 via ffmpeg (~8-10x smaller egress) with WAV fallback
    const encoded = await compressWavToMp3(wavBuffer);
    const storagePath = `${storageFolder}/${baseFileName}.${encoded.extension}`;

    // Upload to dedicated Supabase Storage bucket "tts-audio" with 1-year immutable CDN cache
    let storageAudioUrl = "";
    try {
      const { error: uploadError } = await supabase.storage
        .from(ttsBucket)
        .upload(storagePath, encoded.buffer, {
          contentType: encoded.contentType,
          cacheControl: "31536000",
          upsert: true,
        });

      if (!uploadError) {
        const { data: publicData } = supabase.storage
          .from(ttsBucket)
          .getPublicUrl(storagePath);
        if (publicData?.publicUrl) {
          storageAudioUrl = publicData.publicUrl;
        }
      }
    } catch (storageErr) {
      console.warn("Failed to upload TTS audio to Supabase Storage bucket:", storageErr);
    }

    if (!storageAudioUrl) {
      // Avoid persisting multi-hundred-KB base64 audio into course_ai_cache DB rows
      const inlineDataUrl = `data:${encoded.contentType};base64,${encoded.buffer.toString("base64")}`;
      return NextResponse.json({
        success: true,
        audioUrl: inlineDataUrl,
        fromCache: false,
        sampleRate: 24000,
        voice,
        language: normLang,
      });
    }

    const audioUrl = storageAudioUrl;

    // 2. Persist to Supabase course_ai_cache so repeat listens are instant & free
    if (entityId) {
      try {
        await supabase.from("course_ai_cache").upsert(
          {
            entity_id: entityId,
            target_language: normLang,
            feature_type: "tts_audio",
            content_hash: contentHash,
            cached_data: { audioUrl, voice, updatedAt: new Date().toISOString() },
            updated_at: new Date().toISOString(),
          },
          { onConflict: "entity_id,target_language,feature_type" }
        );
        invalidateCache(TTS_AUDIO_INDEX_CACHE_KEY);
      } catch (err) {
        console.warn("Failed to persist tts to course_ai_cache:", err);
      }
    }

    if (returnDataUrl) {
      return NextResponse.json({
        success: true,
        audioUrl,
        sampleRate: 24000,
        voice,
        language,
      });
    }

    return new NextResponse(new Uint8Array(wavBuffer), {
      headers: {
        "Content-Type": "audio/wav",
        "Content-Length": wavBuffer.length.toString(),
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch (error: any) {
    console.error("API /api/ai/tts error:", error);
    const msg = String(error?.message || "");
    const quotaHit = isQuotaError(error);

    if (quotaHit) {
      await disableTTSInSystemConfig(supabase);
      return NextResponse.json(
        {
          error: "TTS quota limit reached. Text-to-Speech has been automatically disabled.",
          disabled: true,
          quotaExceeded: true,
        },
        { status: 429 }
      );
    }

    let friendlyError = msg || "Internal error generating neural speech";
    if (
      msg.includes("unregistered callers") ||
      msg.includes("PERMISSION_DENIED") ||
      msg.includes("API consumer identity")
    ) {
      friendlyError =
        "GEMINI_API_KEY is missing, invalid, or unauthorized. Please verify your GEMINI_API_KEY in Vercel Project Settings > Environment Variables.";
    }
    return NextResponse.json(
      {
        error: friendlyError,
        disabled: scope === "exam" || scope === "learning",
      },
      { status: 500 }
    );
  }
}
