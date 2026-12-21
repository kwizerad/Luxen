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

    const { data: asDriver, error: driverErr } = await adminClient
      .from("chat_conversations")
      .select("*, student:student_id(id, full_name, username, avatar_url, role)")
      .eq("driver_id", user.id)
      .order("last_message_at", { ascending: false });

    if (driverErr) throw driverErr;

    const { data: asStudent, error: studentErr } = await adminClient
      .from("chat_conversations")
      .select("*, driver:driver_id(id, full_name, username, avatar_url, role)")
      .eq("student_id", user.id)
      .order("last_message_at", { ascending: false });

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
    ].sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime());

    const conversationsWithMeta = await Promise.all(
      all.map(async (conv: any) => {
        const { count } = await adminClient
          .from("chat_messages")
          .select("*", { count: "exact", head: true })
          .eq("conversation_id", conv.id)
          .neq("sender_id", user.id)
          .eq("is_read", false);

        const { data: lastMsg } = await adminClient
          .from("chat_messages")
          .select("message, created_at")
          .eq("conversation_id", conv.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        return {
          ...conv,
          unread_count: count || 0,
          last_message: lastMsg?.message || null,
          last_message_time: lastMsg?.created_at || conv.last_message_at,
        };
      })
    );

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
