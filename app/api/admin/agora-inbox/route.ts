import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_HIDDEN_ADMIN_NAME,
  getPrimaryAdminProfile,
  isAdminNameRevealed,
  setAdminNameRevealed,
  verifyAdminRequest,
} from "@/lib/admin-auth-server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const adminClient = createAdminClient();
    const primaryAdmin = await getPrimaryAdminProfile();
    const { searchParams } = new URL(request.url);
    const conversationId = searchParams.get("conversation_id")?.trim() || "";

    // Find all Admin profile IDs so conversations with either primary Admin or current Admin appear
    const { data: adminProfiles } = await adminClient
      .from("user_profiles")
      .select("id")
      .eq("role", "Admin");

    const adminIdSet = new Set<string>([user.id]);
    if (primaryAdmin?.id) adminIdSet.add(primaryAdmin.id);
    for (const p of adminProfiles || []) {
      if (p?.id) adminIdSet.add(p.id);
    }
    const adminIds = Array.from(adminIdSet);

    if (conversationId) {
      const { data: conv } = await adminClient
        .from("chat_conversations")
        .select("id, driver_id, student_id")
        .eq("id", conversationId)
        .maybeSingle();

      if (!conv) {
        return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
      }
      if (!adminIdSet.has(conv.driver_id) && !adminIdSet.has(conv.student_id)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      const { data: messages, error: msgErr } = await adminClient
        .from("chat_messages")
        .select("*")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true })
        .limit(200);

      if (msgErr) throw msgErr;

      // Mark student messages as read when Admin views thread
      const studentSenderIds = [conv.driver_id, conv.student_id].filter((id) => !adminIdSet.has(id));
      if (studentSenderIds.length > 0) {
        try {
          await adminClient
            .from("chat_messages")
            .update({ is_read: true, read_at: new Date().toISOString(), delivered_at: new Date().toISOString() })
            .eq("conversation_id", conversationId)
            .in("sender_id", studentSenderIds)
            .eq("is_read", false);
        } catch {
          // fallback if delivered_at column is absent
          await adminClient
            .from("chat_messages")
            .update({ is_read: true, read_at: new Date().toISOString() })
            .eq("conversation_id", conversationId)
            .in("sender_id", studentSenderIds)
            .eq("is_read", false);
        }
      }

      return NextResponse.json({
        messages: messages || [],
        admin_ids: adminIds,
      });
    }

    // Fetch conversations involving any Admin account
    const orFilter = adminIds.map((id) => `driver_id.eq.${id},student_id.eq.${id}`).join(",");
    const { data: convs, error: convErr } = await adminClient
      .from("chat_conversations")
      .select("*")
      .or(orFilter)
      .order("last_message_at", { ascending: false })
      .limit(100);

    if (convErr) throw convErr;

    const studentIds = new Set<string>();
    for (const c of convs || []) {
      if (!adminIdSet.has(c.driver_id)) studentIds.add(c.driver_id);
      if (!adminIdSet.has(c.student_id)) studentIds.add(c.student_id);
    }

    const profileMap: Record<string, any> = {};
    if (studentIds.size > 0) {
      const { data: profiles } = await adminClient
        .from("user_profiles")
        .select("id, full_name, username, email, avatar_url, last_seen, role")
        .in("id", Array.from(studentIds));
      for (const p of profiles || []) {
        profileMap[p.id] = p;
      }
    }

    const threads = await Promise.all(
      (convs || [])
        .map((c: any) => {
          const studentId = !adminIdSet.has(c.driver_id)
            ? c.driver_id
            : !adminIdSet.has(c.student_id)
            ? c.student_id
            : null;
          if (!studentId) return null;
          return { conv: c, studentId };
        })
        .filter((item): item is { conv: any; studentId: string } => item !== null)
        .map(async ({ conv, studentId }) => {
          const { count } = await adminClient
            .from("chat_messages")
            .select("*", { count: "exact", head: true })
            .eq("conversation_id", conv.id)
            .eq("sender_id", studentId)
            .eq("is_read", false);

          const { data: lastMsg } = await adminClient
            .from("chat_messages")
            .select("message, created_at, sender_id")
            .eq("conversation_id", conv.id)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          const student = profileMap[studentId];
          return {
            id: conv.id,
            student_id: studentId,
            student: {
              id: studentId,
              full_name: student?.full_name || student?.username || student?.email?.split("@")[0] || "Student",
              username: student?.username || null,
              email: student?.email || null,
              avatar_url: student?.avatar_url || null,
              last_seen: student?.last_seen || null,
            },
            unread_count: count || 0,
            last_message: lastMsg?.message || null,
            last_message_sender_id: lastMsg?.sender_id || null,
            last_message_time: lastMsg?.created_at || conv.last_message_at,
          };
        })
    );

    threads.sort(
      (a, b) =>
        new Date(b.last_message_time || 0).getTime() - new Date(a.last_message_time || 0).getTime()
    );

    const [revealAdminName, realAdminProfile] = await Promise.all([
      isAdminNameRevealed(),
      getPrimaryAdminProfile({ includeRealName: true }),
    ]);

    return NextResponse.json({
      threads,
      primary_admin: primaryAdmin,
      admin_ids: adminIds,
      reveal_admin_name: revealAdminName,
      real_admin_name: realAdminProfile?.full_name || DEFAULT_HIDDEN_ADMIN_NAME,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load Agora inbox";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const conversationId = typeof body.conversation_id === "string" ? body.conversation_id.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 2000) : "";

    if (!conversationId || !message) {
      return NextResponse.json({ error: "Conversation ID and message are required" }, { status: 400 });
    }

    const adminClient = createAdminClient();
    const primaryAdmin = await getPrimaryAdminProfile();
    const { data: adminProfiles } = await adminClient
      .from("user_profiles")
      .select("id")
      .eq("role", "Admin");

    const adminIdSet = new Set<string>([user.id]);
    if (primaryAdmin?.id) adminIdSet.add(primaryAdmin.id);
    for (const p of adminProfiles || []) {
      if (p?.id) adminIdSet.add(p.id);
    }

    const { data: conv } = await adminClient
      .from("chat_conversations")
      .select("id, driver_id, student_id")
      .eq("id", conversationId)
      .maybeSingle();

    if (!conv) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    // Reply using the Admin participant ID on this conversation so the student sees it cleanly in their thread
    const senderAdminId = adminIdSet.has(conv.driver_id)
      ? conv.driver_id
      : adminIdSet.has(conv.student_id)
      ? conv.student_id
      : null;

    if (!senderAdminId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { data: inserted, error: insertErr } = await adminClient
      .from("chat_messages")
      .insert([
        {
          conversation_id: conversationId,
          sender_id: senderAdminId,
          message,
        },
      ])
      .select()
      .single();

    if (insertErr) throw insertErr;

    await adminClient
      .from("chat_conversations")
      .update({ last_message_at: new Date().toISOString() })
      .eq("id", conversationId);

    return NextResponse.json({ message: inserted, status: "success" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to send admin reply";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!isAdminUser) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body.reveal_admin_name !== "boolean") {
      return NextResponse.json(
        { error: "reveal_admin_name boolean is required" },
        { status: 400 }
      );
    }

    const saved = await setAdminNameRevealed(body.reveal_admin_name);
    const realAdminProfile = await getPrimaryAdminProfile({ includeRealName: true });

    return NextResponse.json({
      reveal_admin_name: saved,
      real_admin_name: realAdminProfile?.full_name || DEFAULT_HIDDEN_ADMIN_NAME,
      status: "success",
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to update Admin name visibility";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
