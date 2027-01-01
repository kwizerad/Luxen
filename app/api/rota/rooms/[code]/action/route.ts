import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, extractRequestIp, parseJsonBody } from "@/lib/safe-request";
import { isAiConfigured } from "@/lib/ai/gemini-client";
import { answerQuestionAsBot, gradeOpenEndedAnswerWithAi } from "@/lib/rota/ai";
import {
  addBotToRoom,
  applyScoreOutcome,
  buildBotQuestionForRoom,
  buildServerQuestionFromAskPayload,
  buildServerQuestionFromBankItem,
  canUserAccessRotaRoom,
  deleteRotaRoom,
  getAskDeadline,
  getJudgeDeadline,
  getRotaQuestionById,
  getUserProfileSnippet,
  loadRotaRoom,
  normalizeEnabledDifficulties,
  normalizeRotaRounds,
  normalizeRotaTimerSeconds,
  performSpin,
  pickRandomBankQuestion,
  resolveRoomVisibility,
  sanitizeText,
  saveRotaRoom,
  sendRotaFriendInvites,
  toClientRoomState,
} from "@/lib/rota/server";
import {
  normalizeRotaLanguage,
  ROTA_MAX_PLAYERS,
  ROTA_MIN_PLAYERS,
  ROTA_PLAYER_COLORS,
  type RotaCategory,
  type RotaDifficulty,
  type RotaOptionLetter,
} from "@/lib/rota/types";

export const dynamic = "force-dynamic";

function recordReveal(
  room: Awaited<ReturnType<typeof loadRotaRoom>> & object,
  args: {
    playerId: string;
    playerName: string;
    selectedOption?: RotaOptionLetter | null;
    submittedText?: string | null;
    isCorrect: boolean;
    timedOut: boolean;
    skipped: boolean;
    delta: number;
    wasFloored: boolean;
    newScore: number;
    newStreak: number;
    explanation: string;
    judgeNote?: string | null;
    judgedByName?: string | null;
  }
) {
  const q = room.currentQuestion;
  const correctText =
    q?.responseType === "mcq"
      ? q.options.find((o) => o.letter === q.correctAnswer)?.text || q.referenceAnswer || null
      : q?.referenceAnswer || null;

  room.lastReveal = {
    playerId: args.playerId,
    playerName: args.playerName,
    questionPrompt: q?.prompt || "",
    questionMode: q?.mode || "bank",
    responseType: q?.responseType || "mcq",
    term: q?.term || null,
    selectedOption: args.selectedOption || null,
    submittedText: args.submittedText || null,
    correctAnswer: q?.correctAnswer || null,
    correctAnswerText: correctText,
    isCorrect: args.isCorrect,
    timedOut: args.timedOut,
    skipped: args.skipped,
    delta: args.delta,
    wasFloored: args.wasFloored,
    newScore: args.newScore,
    newStreak: args.newStreak,
    explanation: args.explanation,
    judgeNote: args.judgeNote || null,
    judgedByName: args.judgedByName || null,
    revealedAt: Date.now(),
  };

  room.history.push({
    round: room.roundIndex,
    playerId: args.playerId,
    playerName: args.playerName,
    questionPrompt: q?.prompt || "",
    term: q?.term || null,
    responseType: q?.responseType || "mcq",
    isCorrect: args.isCorrect,
    timedOut: args.timedOut,
    skipped: args.skipped,
    delta: args.delta,
    explanation: args.explanation,
    correctAnswerText: correctText,
    submittedSummary:
      args.timedOut
        ? "Timed out"
        : args.skipped
        ? "Passed"
        : args.selectedOption || args.submittedText || "",
  });

  room.pendingReply = null;
  room.phase = "reveal";
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ code: string }> | { code: string } }
) {
  const ip = extractRequestIp(request);
  const rate = checkRateLimit("rota-action", ip, 90, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Too many actions. Slow down briefly." }, { status: 429 });
  }

  const user = await getAuthUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { code } = await Promise.resolve(context.params);
  const body = await parseJsonBody<Record<string, any>>(request);
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const action = String(body.action || "").trim();
  const adminClient = createAdminClient();
  const room = await loadRotaRoom(adminClient, code);

  if (!room) {
    return NextResponse.json({ error: "Room not found or expired." }, { status: 404 });
  }

  const isHost = room.hostId === user.id;
  const myPlayer = room.players.find((p) => p.id === user.id);

  try {
    switch (action) {
      case "join": {
        if (myPlayer) {
          return NextResponse.json({ room: toClientRoomState(room, user.id) });
        }
        if (room.phase !== "lobby") {
          return NextResponse.json(
            { error: "This game has already started." },
            { status: 409 }
          );
        }
        if (room.players.length >= ROTA_MAX_PLAYERS) {
          return NextResponse.json(
            { error: "This room is full (max 8 players)." },
            { status: 409 }
          );
        }
        const canJoin = await canUserAccessRotaRoom(adminClient, room, user.id);
        if (!canJoin) {
          return NextResponse.json(
            { error: "This private room is for the host's friends only." },
            { status: 403 }
          );
        }
        const profile = await getUserProfileSnippet(adminClient, user);
        const usedColors = new Set(room.players.map((p) => p.color));
        const color =
          ROTA_PLAYER_COLORS.find((c) => !usedColors.has(c)) ||
          ROTA_PLAYER_COLORS[room.players.length % ROTA_PLAYER_COLORS.length];

        room.players.push({
          id: profile.id,
          name: profile.name,
          username: profile.username,
          avatarUrl: profile.avatarUrl,
          color,
          isBot: false,
          isHost: false,
          score: 0,
          streak: 0,
          bestStreak: 0,
          correctCount: 0,
          answeredCount: 0,
          lastDelta: null,
          lastOutcome: null,
        });
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "state_sync" });
      }

      case "leave": {
        const idx = room.players.findIndex((p) => p.id === user.id);
        if (idx === -1) {
          return NextResponse.json({ ok: true, left: true });
        }
        room.players.splice(idx, 1);
        const remainingHumans = room.players.filter((p) => !p.isBot);
        if (remainingHumans.length === 0) {
          await deleteRotaRoom(adminClient, room.code);
          return NextResponse.json({ ok: true, closed: true });
        }
        if (room.hostId === user.id) {
          room.hostId = remainingHumans[0].id;
          room.players.forEach((p) => {
            p.isHost = p.id === room.hostId;
          });
        }
        if (room.players.length < ROTA_MIN_PLAYERS && room.phase !== "lobby") {
          room.phase = "summary";
        }
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), left: true, event: "state_sync" });
      }

      case "settings": {
        if (!isHost || room.phase !== "lobby") {
          return NextResponse.json({ error: "Only host can change lobby rules." }, { status: 403 });
        }
        if (body.language) room.settings.language = normalizeRotaLanguage(body.language);
        if (typeof body.category === "string" && body.category.trim()) {
          room.settings.category = sanitizeText(body.category, 48).toLowerCase() as RotaCategory;
        }
        if (typeof body.useDifficulty === "boolean") {
          room.settings.useDifficulty = body.useDifficulty;
          if (!body.useDifficulty) room.settings.difficulty = "all";
        }
        if (Array.isArray(body.enabledDifficulties)) {
          const nextDiffs = normalizeEnabledDifficulties(body.enabledDifficulties);
          if (nextDiffs.length === 0) {
            room.settings.useDifficulty = false;
            room.settings.difficulty = "all";
          } else {
            room.settings.enabledDifficulties = nextDiffs;
            if (
              room.settings.difficulty !== "all" &&
              !nextDiffs.includes(room.settings.difficulty)
            ) {
              room.settings.difficulty = "all";
            }
          }
        }
        const validDiffs: RotaDifficulty[] = ["all", "easy", "medium", "hard"];
        if (validDiffs.includes(body.difficulty)) {
          room.settings.difficulty = room.settings.useDifficulty ? body.difficulty : "all";
        }
        if (body.rounds !== undefined) {
          room.settings.rounds = normalizeRotaRounds(body.rounds, room.settings.rounds);
          room.totalRounds = room.settings.rounds;
        }
        if (typeof body.unlimitedRounds === "boolean") {
          room.settings.unlimitedRounds = body.unlimitedRounds;
        }
        if (body.timerSeconds !== undefined) {
          room.settings.timerSeconds = normalizeRotaTimerSeconds(
            body.timerSeconds,
            room.settings.timerSeconds
          );
        }
        if (typeof body.streakBonus === "boolean") room.settings.streakBonus = body.streakBonus;
        if (typeof body.autoPickQuestions === "boolean") {
          room.settings.autoPickQuestions = body.autoPickQuestions;
        }
        if (body.judgeMode === "ai" || body.judgeMode === "manual") {
          room.settings.judgeMode = body.judgeMode;
        }
        if (body.visibility === "public" || body.visibility === "private") {
          room.visibility = body.visibility;
        }
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "state_sync" });
      }

      case "add_bot": {
        if (!isHost) {
          return NextResponse.json({ error: "Only host can add bots." }, { status: 403 });
        }
        const added = addBotToRoom(room);
        if (!added.ok) {
          return NextResponse.json({ error: added.error }, { status: 400 });
        }
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "state_sync" });
      }

      case "remove_bot": {
        if (!isHost || room.phase !== "lobby") {
          return NextResponse.json({ error: "Only host can remove bots in lobby." }, { status: 403 });
        }
        const botId = String(body.botId || "");
        const idx = room.players.findIndex((p) => p.id === botId && p.isBot);
        if (idx !== -1) {
          room.players.splice(idx, 1);
          await saveRotaRoom(adminClient, room);
        }
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "state_sync" });
      }

      case "invite": {
        if (!myPlayer) {
          return NextResponse.json({ error: "Join the room first." }, { status: 403 });
        }
        if (resolveRoomVisibility(room) === "private" && !isHost) {
          return NextResponse.json(
            { error: "Only the host can invite friends to a private room." },
            { status: 403 }
          );
        }
        const inviteIds = Array.isArray(body.inviteUserIds) ? body.inviteUserIds : [];
        const inviteResult = await sendRotaFriendInvites(
          adminClient,
          room,
          user.id,
          myPlayer.name,
          inviteIds
        );
        if (inviteResult.invited.length === 0) {
          return NextResponse.json(
            {
              error: "No eligible friends selected to invite (make sure they are accepted friends and not already in this room).",
              invitedCount: 0,
              notifiedCount: 0,
              failedCount: 0,
            },
            { status: 400 }
          );
        }
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({
          room: toClientRoomState(room, user.id),
          invitedCount: inviteResult.invited.length,
          notifiedCount: inviteResult.notifiedCount,
          failedCount: inviteResult.failedCount,
          event: "state_sync",
        });
      }

      case "start": {
        if (!isHost) {
          return NextResponse.json({ error: "Only host can start the game." }, { status: 403 });
        }
        if (room.players.length < ROTA_MIN_PLAYERS) {
          return NextResponse.json(
            { error: "Add at least 2 players or a bot before starting." },
            { status: 400 }
          );
        }
        room.players.forEach((p) => {
          p.score = 0;
          p.streak = 0;
          p.bestStreak = 0;
          p.correctCount = 0;
          p.answeredCount = 0;
          p.lastDelta = null;
          p.lastWasFloored = false;
          p.lastOutcome = null;
        });
        room.roundIndex = 0;
        room.totalRounds = room.settings.rounds;
        room.history = [];
        room.usedQuestionIds = [];
        room.lastWinnerId = null;
        performSpin(room);
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "spin_started" });
      }

      case "spin": {
        if (!myPlayer) return NextResponse.json({ error: "Not in room." }, { status: 403 });
        if (!isHost) {
          return NextResponse.json({ error: "Only host can spin the wheel." }, { status: 403 });
        }
        if (room.phase !== "lobby" && room.phase !== "reveal") {
          return NextResponse.json({ room: toClientRoomState(room, user.id) });
        }
        if (!room.settings.unlimitedRounds && room.roundIndex >= room.totalRounds) {
          room.phase = "summary";
          await saveRotaRoom(adminClient, room);
          return NextResponse.json({ room: toClientRoomState(room, user.id), event: "state_sync" });
        }
        performSpin(room);
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "spin_started" });
      }

      case "finish_spin": {
        if (!myPlayer) return NextResponse.json({ error: "Not in room." }, { status: 403 });
        if (room.phase !== "spinning" || !room.currentSpin) {
          return NextResponse.json({ room: toClientRoomState(room, user.id) });
        }
        if (Date.now() < room.currentSpin.startedAt + room.currentSpin.durationMs - 600) {
          return NextResponse.json({ room: toClientRoomState(room, user.id) });
        }

        const questioner = room.players.find((p) => p.id === room.questionerPlayerId);
        if (questioner?.isBot) {
          room.currentQuestion = await buildBotQuestionForRoom(adminClient, room, questioner);
          room.askDeadlineAt = null;
          room.phase = "question";
          await saveRotaRoom(adminClient, room);
          return NextResponse.json({ room: toClientRoomState(room, user.id), event: "question_sent" });
        }

        if (room.settings.autoPickQuestions) {
          const picked = await pickRandomBankQuestion(adminClient, room);
          room.usedQuestionIds.push(picked.id);
          room.currentQuestion = buildServerQuestionFromBankItem(
            picked,
            {
              id: questioner?.id || room.hostId,
              name: questioner?.name || "Navo Bank",
            },
            room.settings.timerSeconds
          );
          room.askDeadlineAt = null;
          room.phase = "question";
          await saveRotaRoom(adminClient, room);
          return NextResponse.json({ room: toClientRoomState(room, user.id), event: "question_sent" });
        }

        room.askDeadlineAt = getAskDeadline();
        room.phase = "asking";
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "state_sync" });
      }

      case "ask": {
        if (!myPlayer) return NextResponse.json({ error: "Not in room." }, { status: 403 });
        if (room.phase !== "asking") {
          return NextResponse.json({ room: toClientRoomState(room, user.id) });
        }
        const canAsk = user.id === room.questionerPlayerId || isHost;
        if (!canAsk) {
          return NextResponse.json({ error: "Wait for the active questioner." }, { status: 403 });
        }

        if (body.mode === "bank" || body.mode === "auto") {
          let chosen =
            body.questionId && body.mode === "bank"
              ? await getRotaQuestionById(
                  adminClient,
                  String(body.questionId),
                  room.settings.language
                )
              : null;
          if (!chosen) {
            chosen = await pickRandomBankQuestion(adminClient, room);
          }
          room.usedQuestionIds.push(chosen.id);
          room.currentQuestion = buildServerQuestionFromBankItem(
            chosen,
            { id: myPlayer.id, name: myPlayer.name },
            room.settings.timerSeconds
          );
        } else {
          const built = buildServerQuestionFromAskPayload(room, myPlayer, body);
          if (!built.question) {
            return NextResponse.json(
              { error: built.error || "Invalid question." },
              { status: 400 }
            );
          }
          room.currentQuestion = built.question;
        }

        room.askDeadlineAt = null;
        room.pendingReply = null;
        room.phase = "question";
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "question_sent" });
      }

      case "answer": {
        if (!myPlayer) return NextResponse.json({ error: "Not in room." }, { status: 403 });
        if (room.phase !== "question" || !room.currentQuestion) {
          return NextResponse.json({ room: toClientRoomState(room, user.id) });
        }
        if (user.id !== room.activePlayerId) {
          return NextResponse.json({ error: "It is not your turn to answer." }, { status: 403 });
        }

        const q = room.currentQuestion;
        const skipped = Boolean(body.skipped);

        if (q.responseType === "mcq") {
          if (skipped) {
            const { delta, wasFloored } = applyScoreOutcome(room, myPlayer, "skipped", q.difficulty);
            recordReveal(room, {
              playerId: myPlayer.id,
              playerName: myPlayer.name,
              isCorrect: false,
              timedOut: false,
              skipped: true,
              delta,
              wasFloored,
              newScore: myPlayer.score,
              newStreak: myPlayer.streak,
              explanation: q.explanation || "",
            });
          } else {
            const rawOpt = String(body.selectedOption || "").toUpperCase();
            if (!["A", "B", "C", "D"].includes(rawOpt)) {
              return NextResponse.json({ error: "Pick option A, B, C, or D." }, { status: 400 });
            }
            const selectedOption = rawOpt as RotaOptionLetter;
            const isCorrect = selectedOption === q.correctAnswer;
            const { delta, wasFloored } = applyScoreOutcome(
              room,
              myPlayer,
              isCorrect ? "correct" : "wrong",
              q.difficulty
            );
            recordReveal(room, {
              playerId: myPlayer.id,
              playerName: myPlayer.name,
              selectedOption,
              isCorrect,
              timedOut: false,
              skipped: false,
              delta,
              wasFloored,
              newScore: myPlayer.score,
              newStreak: myPlayer.streak,
              explanation: q.explanation || "",
            });
          }
          await saveRotaRoom(adminClient, room);
          return NextResponse.json({ room: toClientRoomState(room, user.id), event: "answer_revealed" });
        }

        // Open-ended question reply
        if (skipped) {
          const { delta, wasFloored } = applyScoreOutcome(room, myPlayer, "skipped", q.difficulty);
          recordReveal(room, {
            playerId: myPlayer.id,
            playerName: myPlayer.name,
            isCorrect: false,
            timedOut: false,
            skipped: true,
            delta,
            wasFloored,
            newScore: myPlayer.score,
            newStreak: myPlayer.streak,
            explanation: q.explanation || q.referenceAnswer || "",
          });
          await saveRotaRoom(adminClient, room);
          return NextResponse.json({ room: toClientRoomState(room, user.id), event: "answer_revealed" });
        }

        const replyText = sanitizeText(body.text, 400);
        if (replyText.length < 2) {
          return NextResponse.json({ error: "Please write your answer before sending." }, { status: 400 });
        }

        if (room.settings.judgeMode !== "manual" && isAiConfigured()) {
          try {
            const graded = await gradeOpenEndedAnswerWithAi({
              language: room.settings.language,
              prompt: q.prompt,
              questionMode: q.mode,
              term: q.term,
              referenceAnswer: q.referenceAnswer,
              explanation: q.explanation,
              playerAnswer: replyText,
            });
            const { delta, wasFloored } = applyScoreOutcome(
              room,
              myPlayer,
              graded.isCorrect ? "correct" : "wrong",
              q.difficulty
            );
            recordReveal(room, {
              playerId: myPlayer.id,
              playerName: myPlayer.name,
              submittedText: replyText,
              isCorrect: graded.isCorrect,
              timedOut: false,
              skipped: false,
              delta,
              wasFloored,
              newScore: myPlayer.score,
              newStreak: myPlayer.streak,
              explanation: q.explanation || q.referenceAnswer || "",
              judgeNote: graded.feedback,
              judgedByName: "Sofia AI",
            });
            await saveRotaRoom(adminClient, room);
            return NextResponse.json({
              room: toClientRoomState(room, user.id),
              event: "answer_revealed",
            });
          } catch {
            // Fall through gracefully to manual review phase
          }
        }

        room.pendingReply = {
          playerId: myPlayer.id,
          playerName: myPlayer.name,
          text: replyText,
          skipped: false,
          submittedAt: Date.now(),
          judgeDeadlineAt: getJudgeDeadline(),
        };
        room.phase = "judging";
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "reply_sent" });
      }

      case "judge": {
        if (!myPlayer) return NextResponse.json({ error: "Not in room." }, { status: 403 });
        if (room.phase !== "judging" || !room.pendingReply || !room.currentQuestion) {
          return NextResponse.json({ room: toClientRoomState(room, user.id) });
        }
        const questioner = room.players.find((p) => p.id === room.questionerPlayerId);
        const canJudge =
          user.id === room.questionerPlayerId ||
          isHost ||
          Boolean(questioner?.isBot && isHost);
        if (!canJudge) {
          return NextResponse.json({ error: "Only the questioner or host can judge." }, { status: 403 });
        }

        const activePlayer = room.players.find((p) => p.id === room.pendingReply!.playerId);
        if (!activePlayer) {
          room.phase = "reveal";
          await saveRotaRoom(adminClient, room);
          return NextResponse.json({ room: toClientRoomState(room, user.id), event: "answer_revealed" });
        }

        let isCorrect = Boolean(body.isCorrect);
        let note = sanitizeText(body.note, 180) || null;
        let judgedByName = myPlayer.name;

        if (body.useAi === true) {
          if (!isAiConfigured()) {
            return NextResponse.json(
              { error: "Sofia AI verification requires GEMINI_API_KEY on the server." },
              { status: 503 }
            );
          }
          try {
            const graded = await gradeOpenEndedAnswerWithAi({
              language: room.settings.language,
              prompt: room.currentQuestion.prompt,
              questionMode: room.currentQuestion.mode,
              term: room.currentQuestion.term,
              referenceAnswer: room.currentQuestion.referenceAnswer,
              explanation: room.currentQuestion.explanation,
              playerAnswer: room.pendingReply.text,
            });
            isCorrect = graded.isCorrect;
            note = graded.feedback;
            judgedByName = "Sofia AI";
          } catch (err) {
            return NextResponse.json(
              {
                error:
                  err instanceof Error
                    ? err.message
                    : "Unable to reach Sofia AI to check that reply.",
              },
              { status: 502 }
            );
          }
        }

        const { delta, wasFloored } = applyScoreOutcome(
          room,
          activePlayer,
          isCorrect ? "correct" : "wrong",
          room.currentQuestion.difficulty
        );
        recordReveal(room, {
          playerId: activePlayer.id,
          playerName: activePlayer.name,
          submittedText: room.pendingReply.text,
          isCorrect,
          timedOut: false,
          skipped: false,
          delta,
          wasFloored,
          newScore: activePlayer.score,
          newStreak: activePlayer.streak,
          explanation:
            room.currentQuestion.explanation || room.currentQuestion.referenceAnswer || "",
          judgeNote: note,
          judgedByName,
        });
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "answer_revealed" });
      }

      case "timeout": {
        if (!myPlayer) return NextResponse.json({ error: "Not in room." }, { status: 403 });
        if (room.phase === "question" && room.currentQuestion) {
          if (Date.now() < room.currentQuestion.deadlineAt - 1000) {
            return NextResponse.json({ room: toClientRoomState(room, user.id) });
          }
          const activePlayer = room.players.find((p) => p.id === room.activePlayerId);
          if (!activePlayer) {
            return NextResponse.json({ room: toClientRoomState(room, user.id) });
          }
          const { delta, wasFloored } = applyScoreOutcome(
            room,
            activePlayer,
            "timeout",
            room.currentQuestion.difficulty
          );
          recordReveal(room, {
            playerId: activePlayer.id,
            playerName: activePlayer.name,
            isCorrect: false,
            timedOut: true,
            skipped: false,
            delta,
            wasFloored,
            newScore: activePlayer.score,
            newStreak: activePlayer.streak,
            explanation:
              room.currentQuestion.explanation || room.currentQuestion.referenceAnswer || "",
          });
          await saveRotaRoom(adminClient, room);
          return NextResponse.json({ room: toClientRoomState(room, user.id), event: "answer_revealed" });
        }

        if (room.phase === "asking" && room.askDeadlineAt && Date.now() >= room.askDeadlineAt - 1000) {
          const picked = await pickRandomBankQuestion(adminClient, room);
          room.usedQuestionIds.push(picked.id);
          room.currentQuestion = buildServerQuestionFromBankItem(
            picked,
            { id: room.hostId, name: "Navo Bank" },
            room.settings.timerSeconds
          );
          room.askDeadlineAt = null;
          room.phase = "question";
          await saveRotaRoom(adminClient, room);
          return NextResponse.json({ room: toClientRoomState(room, user.id), event: "question_sent" });
        }

        return NextResponse.json({ room: toClientRoomState(room, user.id) });
      }

      case "bot_step": {
        if (!myPlayer) return NextResponse.json({ error: "Not in room." }, { status: 403 });
        if (room.phase !== "question" || !room.currentQuestion) {
          return NextResponse.json({ room: toClientRoomState(room, user.id) });
        }
        const activePlayer = room.players.find((p) => p.id === room.activePlayerId);
        if (!activePlayer?.isBot) {
          return NextResponse.json({ room: toClientRoomState(room, user.id) });
        }

        const q = room.currentQuestion;
        if (q.responseType === "mcq") {
          const accuracy = q.difficulty === "hard" ? 0.52 : q.difficulty === "medium" ? 0.65 : 0.78;
          const getsRight = Math.random() < accuracy;
          let selectedOption: RotaOptionLetter = q.correctAnswer || "A";
          if (!getsRight) {
            const wrongOpts = (["A", "B", "C", "D"] as RotaOptionLetter[]).filter(
              (l) => l !== q.correctAnswer
            );
            selectedOption = wrongOpts[Math.floor(Math.random() * wrongOpts.length)];
          }
          const isCorrect = selectedOption === q.correctAnswer;
          const { delta, wasFloored } = applyScoreOutcome(
            room,
            activePlayer,
            isCorrect ? "correct" : "wrong",
            q.difficulty
          );
          recordReveal(room, {
            playerId: activePlayer.id,
            playerName: activePlayer.name,
            selectedOption,
            isCorrect,
            timedOut: false,
            skipped: false,
            delta,
            wasFloored,
            newScore: activePlayer.score,
            newStreak: activePlayer.streak,
            explanation: q.explanation || "",
          });
          await saveRotaRoom(adminClient, room);
          return NextResponse.json({ room: toClientRoomState(room, user.id), event: "answer_revealed" });
        }

        // Bot answering open-ended or custom question: answer in the EXACT language of the question via Sofia AI (Gemini)
        const hasBankReference =
          q.mode !== "custom" &&
          Boolean((q.referenceAnswer || "").trim() || (q.explanation || "").trim());
        const hasVisual = Boolean(
          q.imageUrl || q.svgSignId || q.options?.some((o) => Boolean(o.imageUrl))
        );
        let botText = "";

        if (isAiConfigured()) {
          try {
            botText = await answerQuestionAsBot({
              botName: activePlayer.name,
              language: room.settings.language,
              prompt: q.prompt,
              questionMode: q.mode,
              term: q.term,
              options: q.options,
              referenceAnswer: q.referenceAnswer,
              explanation: q.explanation,
              hasImage: hasVisual,
            });
          } catch (err) {
            console.error("[Rota Bot Gemini Error]:", err);
            if (!hasBankReference) {
              return NextResponse.json(
                { error: "Unable to get an AI answer right now. Please try again." },
                { status: 502 }
              );
            }
          }
        } else if (!hasBankReference) {
          return NextResponse.json(
            { error: "AI answers require GEMINI_API_KEY to be configured on the server." },
            { status: 503 }
          );
        }

        if (!botText && hasBankReference) {
          const ref = q.referenceAnswer || q.explanation || "";
          botText = sanitizeText(ref, 450);
        }

        if (!botText) {
          return NextResponse.json(
            { error: "Unable to generate a response for that question right now." },
            { status: 502 }
          );
        }

        room.pendingReply = {
          playerId: activePlayer.id,
          playerName: activePlayer.name,
          text: sanitizeText(botText, 650),
          skipped: false,
          submittedAt: Date.now(),
          judgeDeadlineAt: getJudgeDeadline(),
        };
        room.phase = "judging";
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "reply_sent" });
      }

      case "next": {
        if (!myPlayer) return NextResponse.json({ error: "Not in room." }, { status: 403 });
        if (!isHost) {
          return NextResponse.json({ error: "Only host can advance rounds." }, { status: 403 });
        }
        if (room.phase !== "reveal") {
          return NextResponse.json({ room: toClientRoomState(room, user.id) });
        }
        if (!room.settings.unlimitedRounds && room.roundIndex >= room.totalRounds) {
          room.phase = "summary";
          await saveRotaRoom(adminClient, room);
          return NextResponse.json({ room: toClientRoomState(room, user.id), event: "state_sync" });
        }
        performSpin(room);
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "spin_started" });
      }

      case "finish_game": {
        if (!myPlayer) return NextResponse.json({ error: "Not in room." }, { status: 403 });
        if (!isHost) {
          return NextResponse.json({ error: "Only host can end the match." }, { status: 403 });
        }
        room.phase = "summary";
        room.currentSpin = null;
        room.askDeadlineAt = null;
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "state_sync" });
      }

      case "rematch": {
        if (!isHost) {
          return NextResponse.json({ error: "Only host can restart the room." }, { status: 403 });
        }
        room.phase = "lobby";
        room.roundIndex = 0;
        room.currentSpin = null;
        room.currentQuestion = null;
        room.pendingReply = null;
        room.lastReveal = null;
        room.history = [];
        room.usedQuestionIds = [];
        room.players.forEach((p) => {
          p.score = 0;
          p.streak = 0;
          p.bestStreak = 0;
          p.correctCount = 0;
          p.answeredCount = 0;
          p.lastDelta = null;
          p.lastWasFloored = false;
          p.lastOutcome = null;
        });
        await saveRotaRoom(adminClient, room);
        return NextResponse.json({ room: toClientRoomState(room, user.id), event: "state_sync" });
      }

      default:
        return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Action failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
