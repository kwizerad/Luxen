import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, extractRequestIp, parseJsonBody } from "@/lib/safe-request";
import {
  removeUserPushSubscription,
  saveUserPushSubscription,
  validatePushSubscription,
} from "@/lib/hard-notifications-server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const rate = checkRateLimit("push-subscribe", extractRequestIp(request), 15, 60_000);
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

    const body = await parseJsonBody<{ subscription?: unknown }>(request);
    const validSub = validatePushSubscription(body?.subscription);
    if (!validSub) {
      return NextResponse.json({ error: "Invalid push subscription" }, { status: 400 });
    }

    const adminSupabase = createAdminClient();
    const count = await saveUserPushSubscription(
      adminSupabase,
      user.id,
      validSub,
      request.headers.get("user-agent")
    );

    return NextResponse.json({ success: true, subscriptionCount: count });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save push subscription";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getAuthUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await parseJsonBody<{ endpoint?: unknown }>(request);
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : null;

    const adminSupabase = createAdminClient();
    const count = await removeUserPushSubscription(adminSupabase, user.id, endpoint);

    return NextResponse.json({ success: true, subscriptionCount: count });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to remove subscription";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
