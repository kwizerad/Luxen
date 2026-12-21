import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPrimaryAdmin } from "@/lib/permissions";
import { checkRateLimit, extractRequestIp, parseJsonBody } from "@/lib/safe-request";
import {
  acknowledgeHardAlert,
  getPendingHardAlertsForUser,
  getPublicVapidKey,
  getUserPushSubscriptionCount,
  isWebPushConfigured,
} from "@/lib/hard-notifications-server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminSupabase = createAdminClient();
    const { data: profile } = await adminSupabase
      .from("user_profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    const isAdminUser =
      isPrimaryAdmin({ email: user.email }) ||
      String(profile?.role || user.user_metadata?.role || "").toLowerCase() === "admin";

    const [alerts, subscriptionCount] = await Promise.all([
      getPendingHardAlertsForUser(adminSupabase, user.id, isAdminUser),
      getUserPushSubscriptionCount(adminSupabase, user.id),
    ]);

    return NextResponse.json(
      {
        alerts,
        pushConfigured: isWebPushConfigured(),
        vapidPublicKey: getPublicVapidKey() || null,
        subscriptionCount,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load alerts";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const rate = checkRateLimit("hard-alert-ack", extractRequestIp(request), 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": "60" } }
      );
    }

    const user = await getAuthUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await parseJsonBody<{ alertId?: unknown }>(request);
    const alertId = typeof body?.alertId === "string" ? body.alertId.trim() : "";
    if (!alertId) {
      return NextResponse.json({ error: "alertId is required" }, { status: 400 });
    }

    const adminSupabase = createAdminClient();
    const { data: profile } = await adminSupabase
      .from("user_profiles")
      .select("full_name, first_name, last_name, username")
      .eq("id", user.id)
      .maybeSingle();

    const userName =
      profile?.full_name?.trim() ||
      [profile?.first_name, profile?.last_name].filter(Boolean).join(" ").trim() ||
      profile?.username?.trim() ||
      String(user.user_metadata?.full_name || "").trim() ||
      user.email?.split("@")[0] ||
      "Student";

    const ok = await acknowledgeHardAlert(adminSupabase, alertId, {
      id: user.id,
      userName,
      email: user.email || null,
    });

    if (!ok) {
      return NextResponse.json({ error: "Alert not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, alertId });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to acknowledge alert";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
