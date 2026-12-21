import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdmin } from "@/lib/permissions";
import { EXTERNAL_EXAM_CATEGORY_ID } from "@/lib/supabase/external";
import { CACHE_KEYS, getCached } from "@/lib/server-cache";
import { applyExamCategoryOrder, EXAM_CATEGORY_ORDER_CONFIG_KEY } from "@/lib/exam-settings";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const supabase = await createClient();
    let { data: { user } } = await supabase.auth.getUser();

    const adminSb = createAdminClient();

    if (!user && req) {
      const authHeader = req.headers.get("authorization");
      const bearerToken = authHeader?.replace(/^bearer\s+/i, "").trim();
      if (bearerToken) {
        try {
          const { data: { user: bearerUser } } = await adminSb.auth.getUser(bearerToken);
          if (bearerUser) user = bearerUser;
        } catch {}
      }
    }

    let userIsAdmin = false;
    if (user) {
      userIsAdmin = isAdmin(user);
      if (!userIsAdmin) {
        try {
          const { data: profile } = await adminSb
            .from("user_profiles")
            .select("role")
            .eq("id", user.id)
            .maybeSingle();
          if (profile?.role?.toLowerCase() === "admin") userIsAdmin = true;
        } catch {}
      }
    }

    const cacheKey = `exam_categories:${userIsAdmin ? "admin" : "public"}`;
    const result = await getCached(cacheKey, 45_000, async () => {
      let query = adminSb
        .from("exam_categories")
        .select("*")
        .order("created_at", { ascending: false });

      if (!userIsAdmin) {
        query = query.eq("is_published", true);
      }

      const [catRes, settingsRes, questionCatRes, allConfigs] = await Promise.all([
        query,
        adminSb
          .from("exam_settings")
          .select("category_id,duration_minutes,question_count"),
        adminSb
          .from("exam_questions")
          .select("category_id"),
        getCached(CACHE_KEYS.SYSTEM_CONFIG_ALL, 60_000, async () => {
          const { data } = await adminSb.from("system_config").select("*").order("key");
          return data || [];
        }).catch(() => []),
      ]);

      if (catRes.error) throw catRes.error;
      if (
        settingsRes.error &&
        !settingsRes.error.message.toLowerCase().includes("does not exist")
      ) {
        console.error("Error fetching exam settings:", settingsRes.error);
      }

      const settingsMap = new Map<string, { duration_minutes?: number; question_count?: number }>();
      for (const s of settingsRes.data || []) {
        settingsMap.set(s.category_id, {
          duration_minutes: s.duration_minutes,
          question_count: s.question_count,
        });
      }

      const questionCounts: Record<string, number> = {};
      for (const row of questionCatRes.data || []) {
        if (row.category_id) {
          questionCounts[row.category_id] = (questionCounts[row.category_id] || 0) + 1;
        }
      }

      const list = (catRes.data || []).map((c: any) => ({
        ...c,
        duration_minutes: settingsMap.get(c.id)?.duration_minutes ?? undefined,
        question_count: settingsMap.get(c.id)?.question_count ?? undefined,
      }));

      try {
        const extMap = new Map<string, string>();
        for (const r of allConfigs || []) {
          if (r.key && r.value !== undefined && r.value !== null) {
            extMap.set(String(r.key), String(r.value));
          }
        }
        const extPublished = extMap.get("external_exam_published") === "true";
        const configuredExtTitle = extMap.get("external_exam_title");
        const extTitle =
          !configuredExtTitle ||
          configuredExtTitle === "Navo's Mock Exam (External DB)" ||
          configuredExtTitle === "Navo's Mock Exam (External Question Bank)"
            ? "Rwanda PVS Exam"
            : configuredExtTitle;
        const extDuration = Number(extMap.get("external_exam_duration_minutes")) || 20;
        const extQuestions = Number(extMap.get("external_exam_question_count")) || 20;

        const existingIdx = list.findIndex((c: any) => c.id === EXTERNAL_EXAM_CATEGORY_ID);
        const savedExtSettings = settingsMap.get(EXTERNAL_EXAM_CATEGORY_ID);
        if (extPublished || userIsAdmin) {
          const extCategoryObj = {
            id: EXTERNAL_EXAM_CATEGORY_ID,
            name: extTitle,
            description: "Official Traffic Rules & Road Signs Mock Exam from External Question Bank",
            is_published: extPublished,
            duration_minutes: savedExtSettings?.duration_minutes ?? extDuration,
            question_count: savedExtSettings?.question_count ?? extQuestions,
            created_at:
              existingIdx >= 0 && list[existingIdx]?.created_at
                ? list[existingIdx].created_at
                : new Date().toISOString(),
          };
          if (existingIdx >= 0) {
            list[existingIdx] = {
              ...list[existingIdx],
              ...extCategoryObj,
            };
          } else {
            list.unshift(extCategoryObj);
          }
          if (!questionCounts[EXTERNAL_EXAM_CATEGORY_ID]) {
            questionCounts[EXTERNAL_EXAM_CATEGORY_ID] = 451;
          }
        } else if (existingIdx >= 0 && !userIsAdmin) {
          list.splice(existingIdx, 1);
        }
      } catch (extErr) {
        console.warn("Could not check external exam publish status:", extErr);
      }

      if (list.length === 0) {
        list.push({
          id: EXTERNAL_EXAM_CATEGORY_ID,
          name: "Rwanda PVS Exam",
          description: "Official Traffic Rules & Road Signs Mock Exam from External Question Bank",
          is_published: true,
          duration_minutes: 20,
          question_count: 20,
          created_at: new Date().toISOString(),
        });
        if (!questionCounts[EXTERNAL_EXAM_CATEGORY_ID]) {
          questionCounts[EXTERNAL_EXAM_CATEGORY_ID] = 451;
        }
      }

      let customOrderIds: string[] = [];
      try {
        const orderRow = (allConfigs || []).find(
          (r: any) => r.key === EXAM_CATEGORY_ORDER_CONFIG_KEY
        );
        if (orderRow?.value) {
          const parsedOrder = JSON.parse(String(orderRow.value));
          if (Array.isArray(parsedOrder)) {
            customOrderIds = parsedOrder.map((id) => String(id));
          }
        }
      } catch {}

      return {
        categories: applyExamCategoryOrder(list, customOrderIds),
        question_counts: questionCounts,
      };
    });

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch exam categories.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
