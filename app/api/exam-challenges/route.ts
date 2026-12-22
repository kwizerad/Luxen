import { NextRequest, NextResponse } from "next/server";
import { createClient, getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { triggerOpportunisticExamCleanup } from "@/lib/exam-cleanup";
import {
  formatGroupExamNavoCode,
  getChallengeLanguagesMap,
  getChallengePlayroomMap,
  getChallengePublicMap,
  getChallengesSharePreferences,
  setChallengeLanguage,
  setChallengePlayroom,
  setChallengePublic,
} from "@/lib/group-exam-privacy";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    triggerOpportunisticExamCleanup();
    const user = await getAuthUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Auto-update expired pending & active challenges to ensure they leave ongoing status while preserving history
    const adminClient = createAdminClient();
    try {
      const now = Date.now();
      // 1. Any active challenge older than 30 minutes is expired / completed
      const activeCutoff = new Date(now - 30 * 60 * 1000).toISOString();
      await adminClient
        .from("exam_challenges")
        .update({ status: "completed", updated_at: new Date().toISOString() })
        .eq("status", "active")
        .lt("created_at", activeCutoff);

      // 2. Any pending challenge older than 2 minutes (10 minutes for Playrooms) is cancelled
      const pendingCutoff = new Date(now - 2 * 60 * 1000).toISOString();
      const { data: stalePending } = await adminClient
        .from("exam_challenges")
        .select("id, created_at")
        .eq("status", "pending")
        .lt("created_at", pendingCutoff);
      if (Array.isArray(stalePending) && stalePending.length > 0) {
        const playroomFlags = await getChallengePlayroomMap(
          adminClient,
          stalePending.map((c) => c.id)
        );
        const idsToCancel = stalePending
          .filter((c) => {
            const ageMs = now - new Date(c.created_at).getTime();
            const isPlayroom = Boolean(playroomFlags[c.id]);
            return isPlayroom ? ageMs > 10 * 60 * 1000 : ageMs > 2 * 60 * 1000;
          })
          .map((c) => c.id);
        if (idsToCancel.length > 0) {
          await adminClient
            .from("exam_challenges")
            .update({ status: "cancelled", updated_at: new Date().toISOString() })
            .in("id", idsToCancel);
        }
      }
    } catch (cleanupErr) {
      console.error("Failed to auto-update stale challenges status:", cleanupErr);
    }

    const { searchParams } = new URL(request.url);
    const withUserId = searchParams.get("with_user");

    let challengeIds: string[] = [];

    if (withUserId) {
      const { data: myParticipations } = await adminClient
        .from("exam_challenge_participants")
        .select("challenge_id")
        .eq("user_id", user.id);

      const myChallengeIds = (myParticipations || []).map((p) => p.challenge_id);

      const { data: createdChallenges } = await adminClient
        .from("exam_challenges")
        .select("id")
        .eq("creator_id", user.id);

      const createdIds = (createdChallenges || []).map((c) => c.id);

      const allMyIds = new Set([...myChallengeIds, ...createdIds]);
      if (allMyIds.size === 0) {
        return NextResponse.json({ challenges: [] });
      }

      const { data: otherParticipations } = await adminClient
        .from("exam_challenge_participants")
        .select("challenge_id")
        .eq("user_id", withUserId)
        .in("challenge_id", Array.from(allMyIds));

      const otherChallengeIds = new Set((otherParticipations || []).map((p) => p.challenge_id));

      const { data: otherCreated } = await adminClient
        .from("exam_challenges")
        .select("id")
        .eq("creator_id", withUserId)
        .in("id", Array.from(allMyIds));

      (otherCreated || []).forEach((c) => otherChallengeIds.add(c.id));

      challengeIds = Array.from(otherChallengeIds);
    } else {
      const { data: myParticipations } = await adminClient
        .from("exam_challenge_participants")
        .select("challenge_id")
        .eq("user_id", user.id);

      const { data: createdChallenges } = await adminClient
        .from("exam_challenges")
        .select("id")
        .eq("creator_id", user.id);

      challengeIds = [
        ...(myParticipations || []).map((p) => p.challenge_id),
        ...(createdChallenges || []).map((c) => c.id),
      ];
    }

    if (challengeIds.length === 0) {
      return NextResponse.json({ challenges: [] });
    }

    const { data: challenges, error } = await adminClient
      .from("exam_challenges")
      .select("*")
      .in("id", challengeIds)
      .order("created_at", { ascending: false });

    if (error) throw error;

    const { data: participants } = await adminClient
      .from("exam_challenge_participants")
      .select("*")
      .in("challenge_id", challengeIds);

    // Collect all exam_attempt_ids
    const attemptIds = (participants || [])
      .map((p) => p.exam_attempt_id)
      .filter(Boolean);

    let attemptMap: Record<string, any> = {};
    if (attemptIds.length > 0) {
      const { data: attempts } = await adminClient
        .from("exam_attempts")
        .select("id, score_percentage, correct_answers, total_questions, status, created_at, completed_at, duration_seconds")
        .in("id", attemptIds);
      for (const a of attempts || []) {
        const score = a.correct_answers ?? 0;
        const total = a.total_questions || 20;
        const pct = a.score_percentage ?? (total > 0 ? Math.round((score / total) * 100) : 0);
        attemptMap[a.id] = {
          ...a,
          score,
          is_passed: pct >= 50,
          percentage: pct,
        };
      }
    }

    const [sharePrefsMap, challengeLangMap, playroomMap, publicRoomMap] = await Promise.all([
      getChallengesSharePreferences(
        adminClient,
        (challenges || []).map((c) => c.id),
        participants || []
      ),
      getChallengeLanguagesMap(
        adminClient,
        (challenges || []).map((c) => c.id)
      ),
      getChallengePlayroomMap(
        adminClient,
        (challenges || []).map((c) => c.id)
      ),
      getChallengePublicMap(
        adminClient,
        (challenges || []).map((c) => c.id)
      ),
    ]);

    const participantMap: Record<string, any[]> = {};
    for (const p of participants || []) {
      if (!participantMap[p.challenge_id]) participantMap[p.challenge_id] = [];
      const shareResults = sharePrefsMap[p.challenge_id]?.[p.user_id] !== false;
      const isSelf = p.user_id === user.id;
      const resultsHidden = !shareResults && !isSelf;
      const rawAttempt = p.exam_attempt_id ? attemptMap[p.exam_attempt_id] || null : null;

      participantMap[p.challenge_id].push({
        ...p,
        share_results: shareResults,
        results_hidden: resultsHidden,
        exam_attempt: resultsHidden
          ? rawAttempt || p.exam_attempt_id
            ? {
                id: rawAttempt?.id || p.exam_attempt_id,
                total_questions: rawAttempt?.total_questions ?? 20,
                status: rawAttempt?.status || "completed",
                created_at: rawAttempt?.created_at || p.created_at || null,
                completed_at: rawAttempt?.completed_at || p.completed_at || null,
                results_hidden: true,
              }
            : null
          : rawAttempt,
      });
    }

    const allUserIds = new Set<string>();
    for (const ps of Object.values(participantMap)) {
      for (const p of ps) allUserIds.add(p.user_id);
    }
    for (const c of challenges || []) allUserIds.add(c.creator_id);

    let profileMap: Record<string, any> = {};
    if (allUserIds.size > 0) {
      const { data: profiles } = await adminClient
        .from("user_profiles")
        .select("id, full_name, username, avatar_url, last_seen")
        .in("id", Array.from(allUserIds));
      for (const p of profiles || []) {
        profileMap[p.id] = p;
      }
    }

    const enriched = (challenges || []).map((c) => {
      const parts = (participantMap[c.id] || []).map((p: any) => ({
        ...p,
        profile: profileMap[p.user_id] || null,
      }));
      const attemptedCount = parts.filter(
        (p: any) =>
          p.status === "completed" ||
          p.status === "in_progress" ||
          Boolean(p.exam_attempt_id) ||
          Boolean(p.exam_attempt)
      ).length;
      const activeJoinedCount = parts.filter((p: any) =>
        ["joined", "ready", "in_progress", "completed"].includes(p.status)
      ).length;
      const isOngoingChallenge =
        c.status === "pending" ||
        (c.status === "active" && activeJoinedCount > 1);
      const isSoloAttempt = !isOngoingChallenge && attemptedCount <= 1;

      return {
        ...c,
        language: c.language || challengeLangMap[c.id] || undefined,
        is_playroom: Boolean(playroomMap[c.id]),
        is_public: Boolean(publicRoomMap[c.id]),
        room_code: formatGroupExamNavoCode(c.id),
        participants: parts,
        creator_profile: profileMap[c.creator_id] || null,
        attempted_participants_count: attemptedCount,
        is_solo_attempt: isSoloAttempt,
      };
    });

    return NextResponse.json({ challenges: enriched });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch exam challenges.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUserFromRequest(request);

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      category_id,
      category_name,
      invite_user_ids,
      language: rawLanguage,
      mode: rawMode,
      is_public: rawIsPublic,
    } = body;
    const isPlayroom = String(rawMode || "").toLowerCase() === "playroom";
    const isPublicRoom = Boolean(rawIsPublic);

    const normalizeExamLanguage = (val?: string | null): string => {
      const lower = (val || "").trim().toLowerCase();
      if (lower === "en" || lower === "english") return "English";
      if (lower === "fr" || lower === "french" || lower === "français" || lower === "francais") return "French";
      return "Kinyarwanda";
    };
    const examLanguage = normalizeExamLanguage(rawLanguage);

    if (!category_id || !category_name) {
      return NextResponse.json({ error: "Category ID and name are required" }, { status: 400 });
    }

    // Filter out duplicates and exclude creator's own user ID to prevent self-invitation
    const cleanInviteUserIds = Array.from(
      new Set(
        (Array.isArray(invite_user_ids) ? invite_user_ids : [])
          .filter((id): id is string => typeof id === "string" && id.trim() !== "" && id !== user.id)
      )
    );

    if (!isPlayroom && cleanInviteUserIds.length === 0) {
      return NextResponse.json({ error: "At least one classmate or friend must be invited (cannot invite yourself)" }, { status: 400 });
    }

    const adminClient = createAdminClient();

    const { data: category } = await adminClient
      .from("exam_categories")
      .select("id")
      .eq("id", category_id)
      .maybeSingle();

    if (!category) {
      return NextResponse.json({ error: "Invalid exam category" }, { status: 400 });
    }

    const { data: myProfile } = await adminClient
      .from("user_profiles")
      .select("full_name, username")
      .eq("id", user.id)
      .maybeSingle();

    const creatorName = myProfile?.full_name || myProfile?.username || "A friend";

    // Verify each invitee is an accepted friend of the creator
    const { data: acceptedRequests } = await adminClient
      .from("classmate_requests")
      .select("sender_id, receiver_id")
      .eq("status", "accepted")
      .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`);

    const acceptedFriendIds = new Set<string>();
    for (const req of acceptedRequests || []) {
      if (req.sender_id === user.id) acceptedFriendIds.add(req.receiver_id);
      if (req.receiver_id === user.id) acceptedFriendIds.add(req.sender_id);
    }

    for (const inviteeId of cleanInviteUserIds) {
      if (!acceptedFriendIds.has(inviteeId)) {
        return NextResponse.json(
          { error: "You can only invite your accepted friends to a group exam." },
          { status: 403 }
        );
      }

      const { data: inviteeProfile } = await adminClient
        .from("user_profiles")
        .select("id")
        .eq("id", inviteeId)
        .maybeSingle();

      if (!inviteeProfile) {
        return NextResponse.json({ error: "One or more invited users could not be found" }, { status: 404 });
      }
    }

    let challenge: any = null;
    let challengeError: any = null;

    {
      const attempt = await adminClient
        .from("exam_challenges")
        .insert([{
          creator_id: user.id,
          category_id,
          category_name,
          language: examLanguage,
          status: "pending",
        }])
        .select()
        .single();

      challenge = attempt.data;
      challengeError = attempt.error;

      // Graceful fallback if optional language column has not yet been migrated
      if (challengeError && (challengeError.code === "42703" || /language/i.test(challengeError.message || ""))) {
        const retry = await adminClient
          .from("exam_challenges")
          .insert([{
            creator_id: user.id,
            category_id,
            category_name,
            status: "pending",
          }])
          .select()
          .single();
        challenge = retry.data ? { ...retry.data, language: examLanguage } : retry.data;
        challengeError = retry.error;
      }
    }

    if (challengeError) throw new Error(challengeError.message || "Failed to create challenge");

    await setChallengeLanguage(adminClient, challenge.id, examLanguage);
    if (isPlayroom) {
      await setChallengePlayroom(adminClient, challenge.id, true);
    }
    if (isPublicRoom) {
      await setChallengePublic(adminClient, challenge.id, true);
    }

    const participants = [
      { challenge_id: challenge.id, user_id: user.id, status: "ready", ready_at: new Date().toISOString() },
      ...cleanInviteUserIds.map((id: string) => ({
        challenge_id: challenge.id,
        user_id: id,
        status: "pending",
      })),
    ];

    const { error: participantError } = await adminClient
      .from("exam_challenge_participants")
      .insert(participants);

    if (participantError) throw new Error(participantError.message || "Failed to add participants");

    for (const inviteeId of cleanInviteUserIds) {
      try {
        await adminClient.from("notifications").insert({
          target_user_id: inviteeId,
          type: "exam_challenge_invite",
          title: "Group Exam Invite",
          message: `${creatorName} invited you to the "${category_name}" group exam (${examLanguage}).`,
          data: {
            sender_id: user.id,
            sender_name: creatorName,
            challenge_id: challenge.id,
            category_name,
            language: examLanguage,
          },
          sender_id: user.id,
          sender_name: creatorName,
          action_url: `/dashboard#exam?challenge_id=${encodeURIComponent(challenge.id)}&language=${encodeURIComponent(examLanguage)}`,
        });
      } catch (notifError) {
        console.error("Failed to insert notification for", inviteeId, notifError);
      }
    }

    return NextResponse.json({
      challenge: {
        ...challenge,
        language: challenge?.language || examLanguage,
        is_playroom: isPlayroom,
        is_public: isPublicRoom,
        room_code: formatGroupExamNavoCode(challenge.id),
      },
      room_code: formatGroupExamNavoCode(challenge.id),
      is_public: isPublicRoom,
      status: "success",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create exam challenge.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
