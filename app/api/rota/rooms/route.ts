import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, extractRequestIp, parseJsonBody } from "@/lib/safe-request";
import { createRotaRoom, resolveRoomVisibility, toClientRoomState } from "@/lib/rota/server";
import { ROTA_MAX_PLAYERS, type RotaRoomSummary, type RotaStoredRoom } from "@/lib/rota/types";

export const dynamic = "force-dynamic";

function toRoomSummary(room: RotaStoredRoom, userId: string): RotaRoomSummary {
  const host = room.players.find((p) => p.isHost || p.id === room.hostId) || room.players[0];
  const isMember = room.players.some((p) => p.id === userId);
  const isInvited = Array.isArray(room.invitedUserIds) && room.invitedUserIds.includes(userId);
  return {
    code: room.code,
    entryMode: room.entryMode,
    visibility: resolveRoomVisibility(room),
    phase: room.phase,
    hostName: host?.name || "Host",
    playerCount: room.players.length,
    maxPlayers: ROTA_MAX_PLAYERS,
    language: room.settings.language,
    category: room.settings.category,
    rounds: room.settings.rounds,
    unlimitedRounds: Boolean(room.settings.unlimitedRounds),
    isMember,
    isInvited,
    updatedAt: room.updatedAt || Date.now(),
  };
}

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
    const myRooms: RotaRoomSummary[] = [];
    const invitedRooms: RotaRoomSummary[] = [];
    const openRooms: RotaRoomSummary[] = [];

    for (const row of data || []) {
      try {
        const room = JSON.parse(String(row.value)) as RotaStoredRoom;
        if (!room?.code || (room.expiresAt && room.expiresAt < now)) {
          expiredKeys.push(row.key);
          continue;
        }
        if (!Array.isArray(room.players)) continue;

        const summary = toRoomSummary(room, user.id);
        if (summary.isMember && room.phase !== "summary") {
          myRooms.push(summary);
        } else if (summary.isInvited && room.phase === "lobby" && room.players.length < ROTA_MAX_PLAYERS) {
          invitedRooms.push(summary);
        } else if (
          room.phase === "lobby" &&
          summary.visibility === "public" &&
          room.players.length < ROTA_MAX_PLAYERS
        ) {
          openRooms.push(summary);
        }
      } catch {
        expiredKeys.push(row.key);
      }
    }

    if (expiredKeys.length > 0) {
      void adminClient.from("system_config").delete().in("key", expiredKeys);
    }

    myRooms.sort((a, b) => b.updatedAt - a.updatedAt);
    invitedRooms.sort((a, b) => b.updatedAt - a.updatedAt);
    openRooms.sort((a, b) => b.updatedAt - a.updatedAt);

    const pendingCount = myRooms.length + invitedRooms.length + openRooms.length;

    return NextResponse.json({
      hasPendingRooms: pendingCount > 0,
      pendingCount,
      myRooms,
      invitedRooms,
      openRooms: openRooms.slice(0, 12),
    });
  } catch {
    return NextResponse.json({
      hasPendingRooms: false,
      pendingCount: 0,
      myRooms: [],
      invitedRooms: [],
      openRooms: [],
    });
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
      visibility:
        body.visibility === "private"
          ? "private"
          : body.visibility === "public"
          ? "public"
          : undefined,
      customCode: typeof body.customCode === "string" ? body.customCode : undefined,
      settings: body.settings,
      addBot: Boolean(body.addBot),
      inviteUserIds: Array.isArray(body.inviteUserIds) ? body.inviteUserIds : [],
    });

    const invitedCount = Array.isArray(room.invitedUserIds) ? room.invitedUserIds.length : 0;

    return NextResponse.json({
      room: toClientRoomState(room, user.id),
      code: room.code,
      invitedCount,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create Rota room.";
    if (message === "INVALID_ROOM_CODE") {
      return NextResponse.json(
        { error: "Room code must be 4–14 letters or numbers (e.g. KIGALI-1)." },
        { status: 400 }
      );
    }
    if (message === "ROOM_CODE_TAKEN") {
      return NextResponse.json(
        { error: "That room code is already in use. Choose another or join it." },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
