import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  checkUserIdIsAdmin,
  DEFAULT_HIDDEN_ADMIN_NAME,
  isAdminNameRevealed,
} from "@/lib/admin-auth-server";
import { parseJsonBody } from "@/lib/safe-request";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminClient = createAdminClient();
    const revealAdminName = await isAdminNameRevealed();

    const CONV_SELECT =
      "id, driver_id, student_id, last_message_at, created_at";

    const [{ data: asDriver, error: driverErr }, { data: asStudent, error: studentErr }] =
      await Promise.all([
        adminClient
          .from("chat_conversations")
          .select(`${CONV_SELECT}, student:student_id(id, full_name, username, avatar_url, role)`)
          .eq("driver_id", user.id)
          .order("last_message_at", { ascending: false })
          .limit(50),
        adminClient
          .from("chat_conversations")
          .select(`${CONV_SELECT}, driver:driver_id(id, full_name, username, avatar_url, role)`)
          .eq("student_id", user.id)
          .order("last_message_at", { ascending: false })
          .limit(50),
      ]);

    if (driverErr) throw driverErr;
    if (studentErr) throw studentErr;

    const formatOtherParty = (party: any) => {
      if (!party) return null;
      const partyIsAdmin = party.role?.toLowerCase() === "admin";
      if (!partyIsAdmin) {
        return { ...party, is_admin_friend: false };
      }
      return {
        ...party,
        full_name: revealAdminName
          ? party.full_name?.trim() || DEFAULT_HIDDEN_ADMIN_NAME
          : DEFAULT_HIDDEN_ADMIN_NAME,
        username: revealAdminName ? party.username?.trim() || "admin" : "admin",
        is_admin_friend: true,
      };
    };

    const all = [
      ...(asDriver || []).map((c: any) => ({
        ...c,
        other_party: formatOtherParty(c.student),
        role: "peer",
      })),
      ...(asStudent || []).map((c: any) => ({
        ...c,
        other_party: formatOtherParty(c.driver),
        role: "student",
      })),
    ]
      .sort(
        (a, b) =>
          new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()
      )
      .slice(0, 50);

    const convIds = all.map((c: any) => c.id).filter(Boolean);
    const unreadMap = new Map<string, number>();
    const lastMsgMap = new Map<string, { message: string; created_at: string }>();

    if (convIds.length > 0) {
      const [{ data: unreadRows }, { data: recentMsgs }] = await Promise.all([
        adminClient
          .from("chat_messages")
          .select("conversation_id")
          .in("conversation_id", convIds)
          .neq("sender_id", user.id)
          .eq("is_read", false),
        adminClient
          .from("chat_messages")
          .select("conversation_id, message, created_at")
          .in("conversation_id", convIds)
          .order("created_at", { ascending: false })
          .limit(Math.max(100, convIds.length * 4)),
      ]);

      for (const row of unreadRows || []) {
        unreadMap.set(row.conversation_id, (unreadMap.get(row.conversation_id) || 0) + 1);
      }
      for (const row of recentMsgs || []) {
        if (!lastMsgMap.has(row.conversation_id)) {
          lastMsgMap.set(row.conversation_id, {
            message: row.message,
            created_at: row.created_at,
          });
        }
      }
    }

    const conversationsWithMeta = all.map((conv: any) => {
      const lastMsg = lastMsgMap.get(conv.id);
      return {
        ...conv,
        unread_count: unreadMap.get(conv.id) || 0,
        last_message: lastMsg?.message || null,
        last_message_time: lastMsg?.created_at || conv.last_message_at,
      };
    });

    return NextResponse.json({ conversations: conversationsWithMeta });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch conversations.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await parseJsonBody<Record<string, any>>(request);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
    const { peer_id } = body;

    const adminClient = createAdminClient();

    if (!peer_id) {
      return NextResponse.json({ error: "Peer ID is required" }, { status: 400 });
    }

    if (peer_id === user.id) {
      return NextResponse.json(
        { error: "You cannot start a conversation with yourself" },
        { status: 400 }
      );
    }

    const [peerIsAdmin, selfIsAdmin] = await Promise.all([
      checkUserIdIsAdmin(peer_id),
      checkUserIdIsAdmin(user.id),
    ]);

    if (!peerIsAdmin && !selfIsAdmin) {
      const { data: friendship } = await supabase
        .from("classmate_requests")
        .select("id")
        .eq("status", "accepted")
        .or(`and(sender_id.eq.${user.id},receiver_id.eq.${peer_id}),and(sender_id.eq.${peer_id},receiver_id.eq.${user.id})`)
        .maybeSingle();

      if (!friendship) {
        return NextResponse.json(
          { error: "You can only chat with friends" },
          { status: 403 }
        );
      }
    }

    const { data: existingForward } = await adminClient
      .from("chat_conversations")
      .select("*")
      .eq("driver_id", user.id)
      .eq("student_id", peer_id)
      .maybeSingle();

    if (existingForward) {
      return NextResponse.json({ conversation: existingForward, status: "success" });
    }

    const { data: existingReverse } = await adminClient
      .from("chat_conversations")
      .select("*")
      .eq("driver_id", peer_id)
      .eq("student_id", user.id)
      .maybeSingle();

    if (existingReverse) {
      return NextResponse.json({ conversation: existingReverse, status: "success" });
    }

    const { data: created, error } = await adminClient
      .from("chat_conversations")
      .insert([{ driver_id: user.id, student_id: peer_id }])
      .select()
      .single();

    if (error) throw error;

    return NextResponse.json({ conversation: created, status: "success" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create conversation.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
