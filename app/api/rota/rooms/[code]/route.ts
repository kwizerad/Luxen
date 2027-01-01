import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, extractRequestIp } from "@/lib/safe-request";
import { canUserAccessRotaRoom, loadRotaRoom, toClientRoomState } from "@/lib/rota/server";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> | { code: string } }
) {
  const ip = extractRequestIp(request);
  const rate = checkRateLimit("rota-get", ip, 90, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const user = await getAuthUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { code } = await Promise.resolve(context.params);
  const adminClient = createAdminClient();
  const room = await loadRotaRoom(adminClient, code);
  if (!room) {
    return NextResponse.json({ error: "Room not found or expired." }, { status: 404 });
  }

  const allowed = await canUserAccessRotaRoom(adminClient, room, user.id);
  if (!allowed) {
    return NextResponse.json(
      { error: "This private room is for the host's friends only." },
      { status: 403 }
    );
  }

  return NextResponse.json({ room: toClientRoomState(room, user.id) });
}
