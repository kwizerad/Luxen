import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdmin } from "@/lib/permissions";

import { CACHE_KEYS, getCached, invalidateCache, invalidateCachePrefix } from "@/lib/server-cache";
import { parseJsonBody } from "@/lib/safe-request";

export const dynamic = "force-dynamic";

// GET system config value by key (all authenticated users can read; public configs can be read anonymously)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ key: string }> | { key: string } }
) {
  try {
    const { key } = await Promise.resolve(params);

    const PUBLIC_CONFIG_KEYS = [
      "theme_config",
      "branding_config",
      "system_name",
      "public_config",
      "live_exam_id_verification_required",
      "services_page_enabled",
      "service_live-exam_enabled",
      "service_group-exam_enabled",
      "service_traffic-assistant_enabled",
      "group_exam_enabled",
      "standalone_exam_enabled",
      "guest_free_exam_enabled",
      "save_individual_exams_enabled",
      "save_group_exams_enabled",
      "universal_exam_limit",
      "universal_passing_percentage",
      "group_exam_join_window_seconds",
    ];
    const isPublic =
      PUBLIC_CONFIG_KEYS.includes(key) ||
      key.startsWith("service_") ||
      key.startsWith("interface_language_") ||
      key.startsWith("learning_language_") ||
      key.startsWith("security_") ||
      key.startsWith("tts_") ||
      key.startsWith("exam_category_passing_percentage_");

    if (!isPublic) {
      const user = await getAuthUserFromRequest(request);
      if (!user) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    // Serve from shared in-memory TTL cache to avoid repeated DB roundtrips on startup
    const allRows = await getCached(CACHE_KEYS.SYSTEM_CONFIG_ALL, 60_000, async () => {
      const adminSupabase = createAdminClient();
      const { data, error } = await adminSupabase
        .from("system_config")
        .select("*")
        .order("key");
      if (error) throw error;
      return data || [];
    });

    const found = (allRows as Array<{ key: string; value: string }>).find(
      (row) => row.key === key
    );

    const headers = isPublic
      ? { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" }
      : { "Cache-Control": "no-store" };

    return NextResponse.json({ value: found ? found.value : null }, { headers });
  } catch (error: any) {
    console.error("Error fetching system config:", error);
    return NextResponse.json(
      { error: "Failed to fetch system config", details: error.message },
      { status: 500 }
    );
  }
}

// PUT/UPDATE system config value (admin only)
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ key: string }> | { key: string } }
) {
  try {
    const { key } = await Promise.resolve(params);
    const user = await getAuthUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { isStrictlyStudentEmail } = await import("@/lib/permissions");
    const adminSupabase = createAdminClient();

    let userIsAdmin = !isStrictlyStudentEmail(user.email) && isAdmin(user as any);
    if (!userIsAdmin && !isStrictlyStudentEmail(user.email)) {
      const { data: profile } = await adminSupabase
        .from("user_profiles")
        .select("role, email")
        .eq("id", user.id)
        .maybeSingle();
      if (
        !isStrictlyStudentEmail(profile?.email) &&
        (profile?.role?.toLowerCase() === "admin" ||
          profile?.email?.toLowerCase() === "navo@admin.jn")
      ) {
        userIsAdmin = true;
      }
    }

    if (!userIsAdmin) {
      return NextResponse.json({ error: "Forbidden: Admin access required" }, { status: 403 });
    }

    const body = await parseJsonBody<Record<string, any>>(request);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
    const { value, description } = body;
    
    // Upsert the config value
    const { data, error } = await adminSupabase
      .from("system_config")
      .upsert(
        { key: key, value, description, updated_at: new Date().toISOString() },
        { onConflict: "key" }
      );

    if (error) throw error;

    invalidateCache(CACHE_KEYS.SYSTEM_CONFIG_ALL);
    invalidateCache("system_config:branding_meta");
    invalidateCachePrefix("exam_categories:");

    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    console.error("Error updating system config:", error);
    return NextResponse.json(
      { error: "Failed to update system config", details: error.message },
      { status: 500 }
    );
  }
}