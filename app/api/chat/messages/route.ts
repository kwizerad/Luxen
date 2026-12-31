import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_HIDDEN_ADMIN_NAME,
  isAdminNameRevealed,
} from "@/lib/admin-auth-server";
import { parseJsonBody } from "@/lib/safe-request";
import { sendRealtimeBroadcast } from "@/lib/realtime-broadcast";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const conversationId = searchParams.get("conversation_id");

    if (!conversationId) {
      return NextResponse.json({ error: "Conversation ID is required" }, { status: 400 });
    }

    const adminClient = createAdminClient();

    const { data: conv } = await adminClient
      .from("chat_conversations")
      .select("driver_id, student_id")
      .eq("id", conversationId)
      .single();

    if (!conv) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    if (conv.driver_id !== user.id && conv.student_id !== user.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { data: messages, error } = await adminClient
      .from("chat_messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(100);

    if (error) throw error;

    // Mark received messages as delivered (sender sees double tick)
    try {
      const receivedMsgIds = (messages || [])
        .filter((m: any) => m.sender_id !== user.id && !m.delivered_at)
        .map((m: any) => m.id);

      if (receivedMsgIds.length > 0) {
        await adminClient
          .from("chat_messages")
          .update({ delivered_at: new Date().toISOString() })
          .in("id", receivedMsgIds)
          .is("delivered_at", null);
      }
    } catch {
      // delivered_at column may not exist yet — ignore
    }

    const otherUserId = conv.driver_id === user.id ? conv.student_id : conv.driver_id;
    const [{ data: otherRawProfile }, revealAdminName] = await Promise.all([
      adminClient
        .from("user_profiles")
        .select("id, full_name, username, avatar_url, role")
        .eq("id", otherUserId)
        .maybeSingle(),
      isAdminNameRevealed(),
    ]);

    const otherIsAdmin = otherRawProfile?.role?.toLowerCase() === "admin";
    const otherParty = otherRawProfile
      ? {
          id: otherRawProfile.id,
          full_name:
            otherIsAdmin && !revealAdminName
              ? DEFAULT_HIDDEN_ADMIN_NAME
              : otherRawProfile.full_name,
          username:
            otherIsAdmin && !revealAdminName ? "admin" : otherRawProfile.username,
          avatar_url: otherRawProfile.avatar_url,
          is_admin_friend: otherIsAdmin,
        }
      : null;

    return NextResponse.json({ messages: messages || [], other_party: otherParty });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch messages.";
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
    const { conversation_id, message } = body;

    if (!conversation_id || typeof message !== "string" || !message.trim()) {
      return NextResponse.json(
        { error: "Conversation ID and message are required" },
        { status: 400 }
      );
    }

    const cleanMessage = message.trim().slice(0, 2000);
    const adminClient = createAdminClient();

    const { data: conv } = await adminClient
      .from("chat_conversations")
      .select("driver_id, student_id")
      .eq("id", conversation_id)
      .maybeSingle();

    if (!conv) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    if (conv.driver_id !== user.id && conv.student_id !== user.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { data: msg, error } = await adminClient
      .from("chat_messages")
      .insert([{ conversation_id, sender_id: user.id, message: cleanMessage }])
      .select()
      .single();

    if (error) throw error;

    await adminClient
      .from("chat_conversations")
      .update({ last_message_at: new Date().toISOString() })
      .eq("id", conversation_id);

    const recipientId = conv.driver_id === user.id ? conv.student_id : conv.driver_id;
    if (recipientId) {
      void sendRealtimeBroadcast(`user-inbox:${recipientId}`, "unread_changed", {
        conversation_id,
        sender_id: user.id,
        message: cleanMessage,
        created_at: msg?.created_at || new Date().toISOString(),
      });
    }

    return NextResponse.json({ message: msg, status: "success" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to send message.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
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
    const { conversation_id } = body;

    if (!conversation_id) {
      return NextResponse.json({ error: "Conversation ID is required" }, { status: 400 });
    }

    const adminClient = createAdminClient();

    const { data: conv } = await adminClient
      .from("chat_conversations")
      .select("driver_id, student_id")
      .eq("id", conversation_id)
      .single();

    if (!conv) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    if (conv.driver_id !== user.id && conv.student_id !== user.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    // Update read status — try with delivered_at first, fall back without it
    let updateError: any = null;
    const { error: err1 } = await adminClient
      .from("chat_messages")
      .update({ is_read: true, read_at: new Date().toISOString(), delivered_at: new Date().toISOString() })
      .eq("conversation_id", conversation_id)
      .neq("sender_id", user.id)
      .eq("is_read", false);

    if (err1) {
      // delivered_at column may not exist — try without it
      const { error: err2 } = await adminClient
        .from("chat_messages")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("conversation_id", conversation_id)
        .neq("sender_id", user.id)
        .eq("is_read", false);
      updateError = err2;
    }

    if (updateError) throw updateError;

    void sendRealtimeBroadcast(`user-inbox:${user.id}`, "unread_changed", {
      conversation_id,
      read: true,
    });

    return NextResponse.json({ status: "success" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to mark messages as read.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
