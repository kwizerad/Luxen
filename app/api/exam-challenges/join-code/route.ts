import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, extractRequestIp, parseJsonBody } from "@/lib/safe-request";
import {
  formatGroupExamNavoCode,
  getChallengeLanguagesMap,
  getChallengePlayroomMap,
  getChallengePublicMap,
  isChallengePlayroom,
  isChallengePublic,
} from "@/lib/group-exam-privacy";
import { isUUID } from "@/lib/utils";

export const dynamic = "force-dynamic";

async function getJoinWindowSeconds(adminClient: ReturnType<typeof createAdminClient>): Promise<number> {
  let defaultWindowSec = 120;
  try {
    const { data: configRow } = await adminClient
      .from("system_config")
      .select("value")
      .eq("key", "group_exam_join_window_seconds")
      .maybeSingle();
    if (configRow?.value) {
      const parsed = parseInt(configRow.value, 10);
      if (!isNaN(parsed) && parsed > 0) defaultWindowSec = parsed;
    }
  } catch {}
  return defaultWindowSec;
}

export async function GET(request: NextRequest) {
  try {
    const ip = extractRequestIp(request);
    const rate = checkRateLimit("group-join-check", ip, 60, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429 });
    }

    const user = await getAuthUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminClient = createAdminClient();
    const { data: candidates } = await adminClient
      .from("exam_challenges")
      .select("id, creator_id, category_id, category_name, language, status, started_at, created_at")
      .in("status", ["pending", "active"])
      .order("created_at", { ascending: false })
      .limit(50);

    const candidateList = candidates || [];
    if (candidateList.length === 0) {
      return NextResponse.json({ hasPendingRooms: false, pendingCount: 0, publicRooms: [] });
    }

    const candidateIds = candidateList.map((c) => c.id);
    const now = Date.now();
    const [defaultWindowSec, playroomMap, publicMap, langMap] = await Promise.all([
      getJoinWindowSeconds(adminClient),
      getChallengePlayroomMap(adminClient, candidateIds),
      getChallengePublicMap(adminClient, candidateIds),
      getChallengeLanguagesMap(adminClient, candidateIds),
    ]);

    const openCandidates = candidateList.filter((c) => {
      const refTime = c.started_at
        ? new Date(c.started_at).getTime()
        : c.created_at
        ? new Date(c.created_at).getTime()
        : now;
      const playroom = Boolean(playroomMap[c.id]) || Boolean(publicMap[c.id]);
      const windowSec = playroom ? Math.max(defaultWindowSec, 600) : defaultWindowSec;
      return now - refTime <= windowSec * 1000;
    });

    const publicCandidates = openCandidates.filter((c) => Boolean(publicMap[c.id]));

    let publicRooms: any[] = [];
    if (publicCandidates.length > 0) {
      const publicIds = publicCandidates.map((c) => c.id);
      const creatorIds = Array.from(new Set(publicCandidates.map((c) => c.creator_id).filter(Boolean)));

      const [{ data: participants }, { data: profiles }] = await Promise.all([
        adminClient
          .from("exam_challenge_participants")
          .select("challenge_id, user_id, status")
          .in("challenge_id", publicIds),
        creatorIds.length > 0
          ? adminClient
              .from("user_profiles")
              .select("id, full_name, username, avatar_url")
              .in("id", creatorIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);

      const profileMap: Record<string, any> = {};
      for (const p of profiles || []) {
        profileMap[p.id] = p;
      }

      const partByChallenge: Record<string, any[]> = {};
      for (const p of participants || []) {
        if (!partByChallenge[p.challenge_id]) partByChallenge[p.challenge_id] = [];
        partByChallenge[p.challenge_id].push(p);
      }

      publicRooms = publicCandidates.map((c) => {
        const parts = partByChallenge[c.id] || [];
        const activeCount = parts.filter((p) =>
          ["joined", "ready", "in_progress", "completed"].includes(p.status)
        ).length;
        const myPart = parts.find((p) => p.user_id === user.id);
        const creator = profileMap[c.creator_id];
        const refTime = c.started_at
          ? new Date(c.started_at).getTime()
          : c.created_at
          ? new Date(c.created_at).getTime()
          : now;
        const windowSec = Math.max(defaultWindowSec, 600);

        return {
          id: c.id,
          room_code: formatGroupExamNavoCode(c.id),
          category_id: c.category_id,
          category_name: c.category_name || "Exam",
          language: c.language || langMap[c.id] || "Kinyarwanda",
          status: c.status,
          creator_id: c.creator_id,
          creator_name: creator?.full_name || creator?.username || "Student",
          creator_avatar: creator?.avatar_url || null,
          participant_count: Math.max(activeCount, 1),
          is_joined: Boolean(myPart && ["joined", "ready", "in_progress"].includes(myPart.status)),
          is_creator: c.creator_id === user.id,
          is_public: true,
          created_at: c.created_at,
          expires_at: new Date(refTime + windowSec * 1000).toISOString(),
        };
      });
    }

    return NextResponse.json({
      hasPendingRooms: openCandidates.length > 0,
      pendingCount: openCandidates.length,
      publicRooms,
    });
  } catch {
    return NextResponse.json({ hasPendingRooms: false, pendingCount: 0, publicRooms: [] });
  }
}

export async function POST(request: NextRequest) {
  try {
    const ip = extractRequestIp(request);
    const rate = checkRateLimit("group-join-code", ip, 20, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: "Too many join attempts. Please wait a minute." }, { status: 429 });
    }

    const user = await getAuthUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await parseJsonBody<{ code?: string; challenge_id?: string }>(request);
    const directChallengeId = String(body?.challenge_id || "").trim();
    const rawCode = String(body?.code || "")
      .trim()
      .replace(/\s+/g, "")
      .replace(/^NAVO-?/i, "")
      .toLowerCase();

    if (!directChallengeId && (!rawCode || rawCode.length < 6)) {
      return NextResponse.json(
        { error: "Please enter a valid NAVO room code (e.g. NAVO-A1B2C3D4)." },
        { status: 400 }
      );
    }

    const adminClient = createAdminClient();
    let challenge: any = null;
    let joinedDirectlyWithoutCode = false;

    if (directChallengeId && isUUID(directChallengeId)) {
      const { data } = await adminClient
        .from("exam_challenges")
        .select("*")
        .eq("id", directChallengeId)
        .maybeSingle();
      challenge = data;
      joinedDirectlyWithoutCode = true;
    } else if (isUUID(rawCode)) {
      const { data } = await adminClient
        .from("exam_challenges")
        .select("*")
        .eq("id", rawCode)
        .maybeSingle();
      challenge = data;
    } else {
      const { data: candidates } = await adminClient
        .from("exam_challenges")
        .select("*")
        .in("status", ["pending", "active"])
        .order("created_at", { ascending: false })
        .limit(100);

      challenge = (candidates || []).find((c: any) =>
        String(c.id || "")
          .toLowerCase()
          .replace(/-/g, "")
          .startsWith(rawCode.replace(/-/g, ""))
      );
    }

    if (!challenge) {
      return NextResponse.json(
        { error: "No active group exam room found for that code." },
        { status: 404 }
      );
    }

    if (challenge.status === "completed" || challenge.status === "cancelled") {
      return NextResponse.json(
        { error: "This group exam room has already ended." },
        { status: 400 }
      );
    }

    const [defaultWindowSec, playroomMode, publicMode] = await Promise.all([
      getJoinWindowSeconds(adminClient),
      isChallengePlayroom(adminClient, challenge.id),
      isChallengePublic(adminClient, challenge.id),
    ]);

    const { data: existingParticipant } = await adminClient
      .from("exam_challenge_participants")
      .select("id, status")
      .eq("challenge_id", challenge.id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (
      joinedDirectlyWithoutCode &&
      !publicMode &&
      challenge.creator_id !== user.id &&
      !existingParticipant
    ) {
      return NextResponse.json(
        { error: "This room is private. Please enter the room code." },
        { status: 403 }
      );
    }

    let joinWindowSeconds = defaultWindowSec;
    if (playroomMode || publicMode) {
      joinWindowSeconds = Math.max(joinWindowSeconds, 600);
    }

    const now = Date.now();
    const referenceTime = challenge.started_at
      ? new Date(challenge.started_at).getTime()
      : challenge.created_at
      ? new Date(challenge.created_at).getTime()
      : now;

    if (now - referenceTime > joinWindowSeconds * 1000) {
      return NextResponse.json(
        { error: "The joining window for this group exam has expired." },
        { status: 400 }
      );
    }

    if (
      existingParticipant &&
      (existingParticipant.status === "abandoned" ||
        existingParticipant.status === "completed")
    ) {
      return NextResponse.json(
        { error: "You have already completed or left this exam session." },
        { status: 403 }
      );
    }

    if (existingParticipant) {
      await adminClient
        .from("exam_challenge_participants")
        .update({ status: existingParticipant.status === "ready" ? "ready" : "joined" })
        .eq("challenge_id", challenge.id)
        .eq("user_id", user.id);
    } else {
      const { error: insertErr } = await adminClient
        .from("exam_challenge_participants")
        .insert({
          challenge_id: challenge.id,
          user_id: user.id,
          status: "joined",
        });
      if (insertErr) throw insertErr;
    }

    return NextResponse.json({
      challenge: {
        ...challenge,
        is_playroom: playroomMode,
        is_public: publicMode,
        room_code: formatGroupExamNavoCode(challenge.id),
      },
      status: "success",
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to join room by code.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
