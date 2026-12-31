import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyAdminRequest } from "@/lib/admin-auth-server";
import { canRead, isPrimaryAdmin, type User as PermUser } from "@/lib/permissions";
import {
  buildQualificationForUser,
  computePlatformQualificationData,
} from "@/lib/navo-league-server";

export const dynamic = "force-dynamic";

export interface AllUserPerformanceRow {
  id: string;
  full_name: string | null;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone_number: string | null;
  role: string;
  avatar_url: string | null;
  banned: boolean;
  is_online: boolean;
  created_at: string | null;
  last_seen: string | null;
  examsTaken: number;
  examsPassed: number;
  examsFailed: number;
  passRate: number;
  avgScore: number;
  bestScore: number;
  lastExamAt: string | null;
  totalExamDurationSec: number;
  modulesCompleted: number;
  coursesPassedCount: number;
  lessonsCompleted: number;
  studyDaysCount: number;
  studyTimeSeconds: number;
  navoLeagueQualified: boolean;
  navoLeagueUnlocked: boolean;
  challengesJoined: number;
  challengesWon: number;
  reportsCount: number;
  retakeRequestsCount: number;
  loginsCount: number;
  totalActionsCount: number;
  lastActivityAt: string | null;
}

export interface AllUserPerformanceSummary {
  totalUsers: number;
  activeLearners: number;
  totalExamsTaken: number;
  overallPassRate: number;
  platformAvgScore: number;
  totalLessonsCompleted: number;
  totalStudyTimeSeconds: number;
  totalActivitiesLogged: number;
  qualifiedForLeagueCount: number;
}

function maxIsoDate(current: string | null, candidate?: string | null): string | null {
  if (!candidate) return current;
  const candidateMs = new Date(candidate).getTime();
  if (Number.isNaN(candidateMs)) return current;
  if (!current) return candidate;
  const currentMs = new Date(current).getTime();
  return candidateMs > currentMs ? candidate : current;
}

export async function GET(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const permUser = user as PermUser;
    if (!isPrimaryAdmin(permUser) && !canRead(permUser, "students")) {
      return NextResponse.json({ error: "Forbidden: missing student read permission" }, { status: 403 });
    }

    const adminClient = createAdminClient();

    const [
      profilesRes,
      examsRes,
      moduleExamsRes,
      lessonProgressRes,
      moduleProgressRes,
      challengesRes,
      reportsRes,
      retakesRes,
      loginsRes,
      leagueDataRes,
    ] = await Promise.allSettled([
      adminClient
        .from("user_profiles")
        .select(
          "id, full_name, username, first_name, last_name, email, phone_number, role, avatar_url, banned, is_online, created_at, last_seen"
        )
        .order("created_at", { ascending: false })
        .limit(1000),
      adminClient
        .from("exam_attempts")
        .select("id, user_id, score_percentage, status, duration_seconds, started_at, completed_at, created_at")
        .order("created_at", { ascending: false })
        .limit(5000),
      adminClient
        .from("module_exam_attempts")
        .select("id, user_id, score_percentage, passed, status, duration_seconds, started_at, completed_at, created_at")
        .order("created_at", { ascending: false })
        .limit(5000),
      adminClient
        .from("student_lesson_progress")
        .select("user_id, completed, time_spent_seconds, updated_at, completed_at, created_at")
        .limit(10000),
      adminClient
        .from("student_module_progress")
        .select("user_id, lessons_completed, total_lessons, exam_passed, time_spent_seconds, updated_at, completed_at")
        .limit(5000),
      adminClient
        .from("exam_challenge_participants")
        .select("user_id, status, is_winner, completed_at, created_at")
        .order("created_at", { ascending: false })
        .limit(5000),
      adminClient.from("user_reports").select("user_id, status, created_at").limit(2000),
      adminClient.from("exam_retake_requests").select("user_id, status, created_at").limit(2000),
      adminClient
        .from("login_history")
        .select("user_id, login_at, created_at")
        .order("login_at", { ascending: false })
        .limit(5000),
      computePlatformQualificationData(adminClient),
    ]);

    const profiles =
      profilesRes.status === "fulfilled" && Array.isArray(profilesRes.value.data)
        ? profilesRes.value.data
        : [];
    const examAttempts =
      examsRes.status === "fulfilled" && Array.isArray(examsRes.value.data)
        ? examsRes.value.data
        : [];
    const moduleExamAttempts =
      moduleExamsRes.status === "fulfilled" && Array.isArray(moduleExamsRes.value.data)
        ? moduleExamsRes.value.data
        : [];
    const lessonProgress =
      lessonProgressRes.status === "fulfilled" && Array.isArray(lessonProgressRes.value.data)
        ? lessonProgressRes.value.data
        : [];
    const moduleProgress =
      moduleProgressRes.status === "fulfilled" && Array.isArray(moduleProgressRes.value.data)
        ? moduleProgressRes.value.data
        : [];
    const challenges =
      challengesRes.status === "fulfilled" && Array.isArray(challengesRes.value.data)
        ? challengesRes.value.data
        : [];
    const reports =
      reportsRes.status === "fulfilled" && Array.isArray(reportsRes.value.data)
        ? reportsRes.value.data
        : [];
    const retakes =
      retakesRes.status === "fulfilled" && Array.isArray(retakesRes.value.data)
        ? retakesRes.value.data
        : [];
    const logins =
      loginsRes.status === "fulfilled" && Array.isArray(loginsRes.value.data)
        ? loginsRes.value.data
        : [];
    const leagueData =
      leagueDataRes.status === "fulfilled" ? leagueDataRes.value : null;

    type MutableStats = {
      examsTaken: number;
      examsPassed: number;
      examsFailed: number;
      scoreSum: number;
      scoredCount: number;
      bestScore: number;
      lastExamAt: string | null;
      totalExamDurationSec: number;
      modulesCompleted: number;
      lessonsCompleted: number;
      lessonStudySec: number;
      moduleStudySec: number;
      challengesJoined: number;
      challengesWon: number;
      reportsCount: number;
      retakeRequestsCount: number;
      loginsCount: number;
      lastActivityAt: string | null;
    };

    const statsMap = new Map<string, MutableStats>();
    const ensure = (userId: string): MutableStats => {
      let existing = statsMap.get(userId);
      if (!existing) {
        existing = {
          examsTaken: 0,
          examsPassed: 0,
          examsFailed: 0,
          scoreSum: 0,
          scoredCount: 0,
          bestScore: 0,
          lastExamAt: null,
          totalExamDurationSec: 0,
          modulesCompleted: 0,
          lessonsCompleted: 0,
          lessonStudySec: 0,
          moduleStudySec: 0,
          challengesJoined: 0,
          challengesWon: 0,
          reportsCount: 0,
          retakeRequestsCount: 0,
          loginsCount: 0,
          lastActivityAt: null,
        };
        statsMap.set(userId, existing);
      }
      return existing;
    };

    for (const att of examAttempts) {
      if (!att.user_id) continue;
      if (att.status === "in_progress") continue;
      const st = ensure(att.user_id);
      const pct = Number(att.score_percentage ?? 0);
      const passed =
        att.status === "passed" ||
        (att.status !== "failed" && att.status !== "abandoned" && pct >= 60);
      st.examsTaken += 1;
      if (passed) st.examsPassed += 1;
      else st.examsFailed += 1;
      if (att.score_percentage !== null && att.score_percentage !== undefined) {
        st.scoreSum += pct;
        st.scoredCount += 1;
        if (pct > st.bestScore) st.bestScore = pct;
      }
      st.totalExamDurationSec += Number(att.duration_seconds || 0);
      const ts = att.completed_at || att.created_at || att.started_at || null;
      st.lastExamAt = maxIsoDate(st.lastExamAt, ts);
      st.lastActivityAt = maxIsoDate(st.lastActivityAt, ts);
    }

    for (const att of moduleExamAttempts) {
      if (!att.user_id) continue;
      if (att.status === "in_progress") continue;
      const st = ensure(att.user_id);
      const pct = Number(att.score_percentage ?? 0);
      const passed = att.passed === true || att.status === "passed" || pct >= 60;
      st.examsTaken += 1;
      if (passed) st.examsPassed += 1;
      else st.examsFailed += 1;
      if (att.score_percentage !== null && att.score_percentage !== undefined) {
        st.scoreSum += pct;
        st.scoredCount += 1;
        if (pct > st.bestScore) st.bestScore = pct;
      }
      st.totalExamDurationSec += Number(att.duration_seconds || 0);
      const ts = att.completed_at || att.created_at || att.started_at || null;
      st.lastExamAt = maxIsoDate(st.lastExamAt, ts);
      st.lastActivityAt = maxIsoDate(st.lastActivityAt, ts);
    }

    for (const lp of lessonProgress) {
      if (!lp.user_id) continue;
      const st = ensure(lp.user_id);
      if (lp.completed) st.lessonsCompleted += 1;
      st.lessonStudySec += Number(lp.time_spent_seconds || 0);
      st.lastActivityAt = maxIsoDate(
        st.lastActivityAt,
        lp.completed_at || lp.updated_at || lp.created_at
      );
    }

    for (const mp of moduleProgress) {
      if (!mp.user_id) continue;
      const st = ensure(mp.user_id);
      const totalLessons = Number(mp.total_lessons || 0);
      const lessonsCompleted = Number(mp.lessons_completed || 0);
      const isComplete =
        Boolean(mp.completed_at) ||
        Boolean(mp.exam_passed) ||
        (totalLessons > 0 && lessonsCompleted >= totalLessons);
      if (isComplete) st.modulesCompleted += 1;
      st.moduleStudySec += Number(mp.time_spent_seconds || 0);
      st.lastActivityAt = maxIsoDate(st.lastActivityAt, mp.completed_at || mp.updated_at);
    }

    for (const ch of challenges) {
      if (!ch.user_id) continue;
      const st = ensure(ch.user_id);
      st.challengesJoined += 1;
      if (ch.is_winner) st.challengesWon += 1;
      st.lastActivityAt = maxIsoDate(st.lastActivityAt, ch.completed_at || ch.created_at);
    }

    for (const rep of reports) {
      if (!rep.user_id) continue;
      const st = ensure(rep.user_id);
      st.reportsCount += 1;
      st.lastActivityAt = maxIsoDate(st.lastActivityAt, rep.created_at);
    }

    for (const ret of retakes) {
      if (!ret.user_id) continue;
      const st = ensure(ret.user_id);
      st.retakeRequestsCount += 1;
      st.lastActivityAt = maxIsoDate(st.lastActivityAt, ret.created_at);
    }

    for (const lg of logins) {
      if (!lg.user_id) continue;
      const st = ensure(lg.user_id);
      st.loginsCount += 1;
      st.lastActivityAt = maxIsoDate(st.lastActivityAt, lg.login_at || lg.created_at);
    }

    let totalExamsTaken = 0;
    let totalExamsPassed = 0;
    let totalScoreSum = 0;
    let totalScoredCount = 0;
    let totalLessonsCompleted = 0;
    let totalStudyTimeSeconds = 0;
    let totalActivitiesLogged = 0;
    let activeLearners = 0;
    let qualifiedForLeagueCount = 0;

    const users: AllUserPerformanceRow[] = profiles.map((p: any) => {
      const st = statsMap.get(p.id);
      const leagueQual = leagueData ? buildQualificationForUser(p.id, leagueData) : null;
      const examsTaken = st?.examsTaken || 0;
      const examsPassed = st?.examsPassed || 0;
      const examsFailed = st?.examsFailed || 0;
      const passRate = examsTaken > 0 ? Math.round((examsPassed / examsTaken) * 100) : 0;
      const avgScore =
        st && st.scoredCount > 0 ? Math.round(st.scoreSum / st.scoredCount) : 0;
      const bestScore = st ? Math.round(st.bestScore) : 0;
      const modulesCompleted = st?.modulesCompleted || 0;
      const coursesPassedCount = leagueQual?.coursesPassed ?? modulesCompleted;
      const lessonsCompleted = st?.lessonsCompleted || 0;
      const studyDaysCount = leagueQual?.studyDays ?? 0;
      const navoLeagueQualified = Boolean(leagueQual?.isQualified);
      const navoLeagueUnlocked = Boolean(leagueQual?.adminUnlocked);
      const courseStudySec = st ? Math.max(st.lessonStudySec, st.moduleStudySec) : 0;
      const studyTimeSeconds = courseStudySec + (st?.totalExamDurationSec || 0);
      const challengesJoined = st?.challengesJoined || 0;
      const challengesWon = st?.challengesWon || 0;
      const reportsCount = st?.reportsCount || 0;
      const retakeRequestsCount = st?.retakeRequestsCount || 0;
      const loginsCount = st?.loginsCount || 0;
      const totalActionsCount =
        examsTaken +
        lessonsCompleted +
        modulesCompleted +
        challengesJoined +
        reportsCount +
        retakeRequestsCount +
        loginsCount;
      const lastActivityAt = maxIsoDate(st?.lastActivityAt || null, p.last_seen || null);

      totalExamsTaken += examsTaken;
      totalExamsPassed += examsPassed;
      if (st) {
        totalScoreSum += st.scoreSum;
        totalScoredCount += st.scoredCount;
      }
      totalLessonsCompleted += lessonsCompleted;
      totalStudyTimeSeconds += studyTimeSeconds;
      totalActivitiesLogged += totalActionsCount;
      if (examsTaken > 0 || lessonsCompleted > 0 || modulesCompleted > 0 || challengesJoined > 0) {
        activeLearners += 1;
      }
      if (navoLeagueQualified) {
        qualifiedForLeagueCount += 1;
      }

      const displayName =
        p.full_name?.trim() ||
        [p.first_name, p.last_name].filter(Boolean).join(" ").trim() ||
        null;

      return {
        id: p.id,
        full_name: displayName,
        username: p.username || null,
        first_name: p.first_name || null,
        last_name: p.last_name || null,
        email: p.email || null,
        phone_number: p.phone_number || null,
        role: p.role || "Student",
        avatar_url: p.avatar_url || null,
        banned: Boolean(p.banned),
        is_online: Boolean(p.is_online),
        created_at: p.created_at || null,
        last_seen: p.last_seen || null,
        examsTaken,
        examsPassed,
        examsFailed,
        passRate,
        avgScore,
        bestScore,
        lastExamAt: st?.lastExamAt || null,
        totalExamDurationSec: st?.totalExamDurationSec || 0,
        modulesCompleted,
        coursesPassedCount,
        lessonsCompleted,
        studyDaysCount,
        studyTimeSeconds,
        navoLeagueQualified,
        navoLeagueUnlocked,
        challengesJoined,
        challengesWon,
        reportsCount,
        retakeRequestsCount,
        loginsCount,
        totalActionsCount,
        lastActivityAt,
      };
    });

    const summary: AllUserPerformanceSummary = {
      totalUsers: users.length,
      activeLearners,
      totalExamsTaken,
      overallPassRate:
        totalExamsTaken > 0 ? Math.round((totalExamsPassed / totalExamsTaken) * 100) : 0,
      platformAvgScore:
        totalScoredCount > 0 ? Math.round(totalScoreSum / totalScoredCount) : 0,
      totalLessonsCompleted,
      totalStudyTimeSeconds,
      totalActivitiesLogged,
      qualifiedForLeagueCount,
    };

    return NextResponse.json(
      { summary, users },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load user performance report";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
