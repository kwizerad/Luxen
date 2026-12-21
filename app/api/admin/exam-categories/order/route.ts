import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdmin } from "@/lib/permissions";
import { parseJsonBody } from "@/lib/safe-request";
import { EXAM_CATEGORY_ORDER_CONFIG_KEY } from "@/lib/exam-settings";
import { CACHE_KEYS, invalidateCache, invalidateCachePrefix } from "@/lib/server-cache";

export const dynamic = "force-dynamic";

async function saveOrderHandler(request: NextRequest) {
  try {
    const user = await getAuthUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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
      return NextResponse.json(
        { error: "Forbidden: Only admins can arrange categories." },
        { status: 403 }
      );
    }

    const parsed = await parseJsonBody<{ orderedIds?: unknown }>(request);
    if (!parsed.ok || !Array.isArray(parsed.data.orderedIds)) {
      return NextResponse.json(
        { error: "orderedIds array is required." },
        { status: 400 }
      );
    }

    const cleanedIds = Array.from(
      new Set(
        parsed.data.orderedIds
          .map((id) => String(id || "").trim())
          .filter((id) => id.length > 0 && id.length <= 100)
      )
    );

    const { error } = await adminClient.from("system_config").upsert(
      {
        key: EXAM_CATEGORY_ORDER_CONFIG_KEY,
        value: JSON.stringify(cleanedIds),
        description: "Admin-arranged order of exam categories",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    );
    if (error) throw error;

    invalidateCache(CACHE_KEYS.SYSTEM_CONFIG_ALL);
    invalidateCachePrefix("exam_categories:");

    return NextResponse.json({ orderedIds: cleanedIds });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to save exam category order.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  return saveOrderHandler(request);
}

export async function PUT(request: NextRequest) {
  return saveOrderHandler(request);
}
