import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, extractRequestIp, parseJsonBody } from "@/lib/safe-request";
import { isAdmin } from "@/lib/permissions";
import { generateCustomRotaQuestionWithAi } from "@/lib/rota/ai";
import { isAiConfigured } from "@/lib/ai/gemini-client";
import {
  createOrEnsureRotaCategory,
  deleteRotaCategory,
  ensureRotaCategories,
  normalizeEnabledDifficulties,
  reorderRotaCategories,
  sanitizeText,
  searchRotaQuestionBank,
  updateRotaCategory,
} from "@/lib/rota/server";
import { searchRotaGlossary } from "@/lib/rota/questions-bank";
import {
  normalizeRotaLanguage,
  type RotaCategory,
  type RotaDifficulty,
} from "@/lib/rota/types";

export const dynamic = "force-dynamic";

async function verifyAdminCategoryAccess(request: NextRequest) {
  const user = await getAuthUserFromRequest(request);
  if (!user) {
    return { ok: false as const, status: 401, error: "Unauthorized" };
  }
  const adminClient = createAdminClient();
  let userIsAdmin = isAdmin(user);
  if (userIsAdmin) {
    try {
      const { data: profile } = await adminClient
        .from("user_profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      if (profile?.role && profile.role.toLowerCase() !== "admin") {
        userIsAdmin = false;
      }
    } catch {
      // Keep resolved permission
    }
  }
  if (!userIsAdmin) {
    return {
      ok: false as const,
      status: 403,
      error: "Students are not allowed to modify categories.",
    };
  }
  return { ok: true as const, user, adminClient };
}

export async function GET(request: NextRequest) {
  const ip = extractRequestIp(request);
  const rate = checkRateLimit("rota-questions", ip, 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const user = await getAuthUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const language = normalizeRotaLanguage(searchParams.get("lang"));
  const category = (searchParams.get("category") || "all") as RotaCategory;
  const difficulty = (searchParams.get("difficulty") || "all") as RotaDifficulty;
  const useDifficulty = searchParams.get("useDifficulty") !== "false";
  const enabledRaw = (searchParams.get("enabledDifficulties") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const enabledDifficulties =
    enabledRaw.length > 0 ? normalizeEnabledDifficulties(enabledRaw) : undefined;
  const search = searchParams.get("q") || "";
  const mode = searchParams.get("mode") || "bank";
  const imagesOnly = searchParams.get("imagesOnly") === "true";
  const excludeSet = new Set(
    (searchParams.get("exclude") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );

  const adminClient = createAdminClient();

  if (mode === "categories") {
    const categories = await ensureRotaCategories(adminClient);
    return NextResponse.json({ categories });
  }

  if (mode === "glossary") {
    const terms = searchRotaGlossary(language, category, search);
    return NextResponse.json({ terms });
  }

  if (mode === "ai_custom") {
    if (!isAiConfigured()) {
      return NextResponse.json(
        { error: "Sofia AI requires GEMINI_API_KEY to be configured on the server." },
        { status: 503 }
      );
    }
    const topic = searchParams.get("topic") || "";
    const responseType =
      searchParams.get("responseType") === "open_ended" ? "open_ended" : "mcq";
    try {
      const generated = await generateCustomRotaQuestionWithAi({
        language,
        category,
        difficulty,
        topic,
        responseType,
      });
      return NextResponse.json({ question: generated });
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Sofia could not generate a question right now.",
        },
        { status: 502 }
      );
    }
  }

  const questions = await searchRotaQuestionBank(adminClient, {
    language,
    category,
    difficulty,
    enabledDifficulties,
    useDifficulty,
    search,
    imagesOnly,
    limit: mode === "random" ? 36 : 28,
  });

  if (mode === "random") {
    const unexcluded = questions.filter((q) => !excludeSet.has(q.id));
    const pool = unexcluded.length > 0 ? unexcluded : questions;
    const picked = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null;
    if (!picked) {
      return NextResponse.json({ question: null });
    }
    return NextResponse.json({
      question: {
        id: picked.id,
        prompt: picked.prompt,
        category: picked.category,
        difficulty: picked.difficulty,
        options: picked.options,
        imageUrl: picked.imageUrl || null,
        svgSignId: picked.svgSignId || null,
        hasImage: Boolean(
          picked.imageUrl ||
            picked.svgSignId ||
            picked.options.some((o) => Boolean(o.imageUrl))
        ),
        source: picked.source,
      },
    });
  }

  return NextResponse.json({
    questions: questions.map((q) => ({
      id: q.id,
      prompt: q.prompt,
      category: q.category,
      difficulty: q.difficulty,
      optionCount: q.options.length,
      options: q.options,
      imageUrl: q.imageUrl || null,
      svgSignId: q.svgSignId || null,
      hasImage: Boolean(
        q.imageUrl ||
          q.svgSignId ||
          q.options.some((o) => Boolean(o.imageUrl))
      ),
      source: q.source,
    })),
  });
}

export async function POST(request: NextRequest) {
  const ip = extractRequestIp(request);
  const rate = checkRateLimit("rota-categories", ip, 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const auth = await verifyAdminCategoryAccess(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await parseJsonBody<Record<string, any>>(request);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const name = sanitizeText(body.name || body.labels?.en, 48);
  if (name.length < 2) {
    return NextResponse.json({ error: "Category name must be at least 2 characters." }, { status: 400 });
  }

  const result = await createOrEnsureRotaCategory(auth.adminClient, name, {
    en: name,
    rw: body.labels?.rw,
    fr: body.labels?.fr,
  });
  const categories = await ensureRotaCategories(auth.adminClient, true);
  return NextResponse.json({
    category: result.category,
    created: result.created,
    categories,
  });
}

export async function PUT(request: NextRequest) {
  const ip = extractRequestIp(request);
  const rate = checkRateLimit("rota-categories-put", ip, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const auth = await verifyAdminCategoryAccess(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await parseJsonBody<Record<string, any>>(request);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (Array.isArray(body.slugs)) {
    const categories = await reorderRotaCategories(
      auth.adminClient,
      body.slugs.map((s: unknown) => String(s || ""))
    );
    return NextResponse.json({ categories });
  }

  if (typeof body.slug === "string" && body.labels) {
    const categories = await updateRotaCategory(auth.adminClient, body.slug, {
      en: body.labels.en,
      rw: body.labels.rw,
      fr: body.labels.fr,
    });
    return NextResponse.json({ categories });
  }

  return NextResponse.json({ error: "Invalid category arrangement payload." }, { status: 400 });
}

export async function DELETE(request: NextRequest) {
  const ip = extractRequestIp(request);
  const rate = checkRateLimit("rota-categories-del", ip, 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const auth = await verifyAdminCategoryAccess(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  let slug = searchParams.get("slug") || "";
  if (!slug) {
    const body = await parseJsonBody<Record<string, any>>(request);
    if (body && typeof body.slug === "string") {
      slug = body.slug;
    }
  }
  if (!slug.trim()) {
    return NextResponse.json({ error: "Category slug is required." }, { status: 400 });
  }

  const result = await deleteRotaCategory(auth.adminClient, slug);
  if (!result.deleted) {
    return NextResponse.json(
      { error: "Built-in categories cannot be deleted.", categories: result.categories },
      { status: 400 }
    );
  }
  return NextResponse.json({ deleted: true, categories: result.categories });
}
