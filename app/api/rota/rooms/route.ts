import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, extractRequestIp, parseJsonBody } from "@/lib/safe-request";
import { createRotaRoom, toClientRoomState } from "@/lib/rota/server";
import { ROTA_MAX_PLAYERS, type RotaStoredRoom } from "@/lib/rota/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const ip = extractRequestIp(request);
  const rate = checkRateLimit("rota-list", ip, 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
  }

  const user = await getAuthUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const adminClient = createAdminClient();
    const { data } = await adminClient
      .from("system_config")
      .select("key, value")
      .like("key", "navo_rota_room_%")
      .limit(60);

    const now = Date.now();
    const expiredKeys: string[] = [];
    let pendingCount = 0;

    for (const row of data || []) {
      try {
        const room = JSON.parse(String(row.value)) as RotaStoredRoom;
        if (!room?.code || (room.expiresAt && room.expiresAt < now)) {
          expiredKeys.push(row.key);
          continue;
        }
        const isPendingLobby =
          room.phase === "lobby" &&
          Array.isArray(room.players) &&
          room.players.length < ROTA_MAX_PLAYERS;
        const isMyActiveRoom =
          room.phase !== "summary" &&
          Array.isArray(room.players) &&
          room.players.some((p) => p.id === user.id);

        if (isPendingLobby || isMyActiveRoom) {
          pendingCount += 1;
        }
      } catch {
        expiredKeys.push(row.key);
      }
    }

    if (expiredKeys.length > 0) {
      void adminClient.from("system_config").delete().in("key", expiredKeys);
    }

    return NextResponse.json({
      hasPendingRooms: pendingCount > 0,
      pendingCount,
    });
  } catch {
    return NextResponse.json({ hasPendingRooms: false, pendingCount: 0 });
  }
}

export async function POST(request: NextRequest) {
  const ip = extractRequestIp(request);
  const rate = checkRateLimit("rota-create", ip, 12, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many rooms created recently. Please wait a minute." },
      { status: 429 }
    );
  }

  const user = await getAuthUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: "Please sign in to play Rota." }, { status: 401 });
  }

  const body = await parseJsonBody<Record<string, any>>(request);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const adminClient = createAdminClient();
    const room = await createRotaRoom(adminClient, user, {
      entryMode: body.entryMode === "friends" ? "friends" : "playroom",
      settings: body.settings,
      addBot: Boolean(body.addBot),
      inviteUserIds: Array.isArray(body.inviteUserIds) ? body.inviteUserIds : [],
    });

    return NextResponse.json({
      room: toClientRoomState(room, user.id),
      code: room.code,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create Rota room.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
