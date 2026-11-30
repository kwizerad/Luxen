"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Eye, EyeOff, Loader2, MessageSquare, RefreshCw, Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { authFetch } from "@/lib/e2e-crypto";
import { createClient } from "@/lib/supabase/client";

interface InboxThread {
  id: string;
  student_id: string;
  student: {
    id: string;
    full_name: string;
    username: string | null;
    email: string | null;
    avatar_url: string | null;
    last_seen: string | null;
  };
  unread_count: number;
  last_message: string | null;
  last_message_sender_id: string | null;
  last_message_time: string;
}

interface InboxMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  message: string;
  created_at: string;
  is_read?: boolean;
}

export function AdminAgoraInbox() {
  const [threads, setThreads] = useState<InboxThread[]>([]);
  const [adminIds, setAdminIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedThread, setSelectedThread] = useState<InboxThread | null>(null);
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [revealAdminName, setRevealAdminName] = useState(false);
  const [realAdminName, setRealAdminName] = useState("Navo's Admin");
  const [togglingReveal, setTogglingReveal] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);

  const loadThreads = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/admin/agora-inbox");
      const data = await res.json();
      if (res.ok) {
        setThreads(data.threads || []);
        setAdminIds(data.admin_ids || []);
        if (typeof data.reveal_admin_name === "boolean") {
          setRevealAdminName(data.reveal_admin_name);
        }
        if (typeof data.real_admin_name === "string" && data.real_admin_name.trim()) {
          setRealAdminName(data.real_admin_name);
        }
      }
    } catch {
      toast.error("Failed to load Agora inbox");
    } finally {
      setLoading(false);
    }
  }, []);

  const handleToggleRevealName = async (nextValue: boolean) => {
    setTogglingReveal(true);
    const prevValue = revealAdminName;
    setRevealAdminName(nextValue);
    try {
      const res = await authFetch("/api/admin/agora-inbox", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reveal_admin_name: nextValue }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to update setting");
      setRevealAdminName(Boolean(data.reveal_admin_name));
      if (typeof data.real_admin_name === "string" && data.real_admin_name.trim()) {
        setRealAdminName(data.real_admin_name);
      }
      toast.success(
        data.reveal_admin_name
          ? "Your name is now revealed to students"
          : "Your name is hidden (shown as Navo's Admin)"
      );
    } catch (err: any) {
      setRevealAdminName(prevValue);
      toast.error(err?.message || "Failed to update name visibility");
    } finally {
      setTogglingReveal(false);
    }
  };

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  const openThread = useCallback(async (thread: InboxThread) => {
    setSelectedThread(thread);
    setLoadingMessages(true);
    try {
      const res = await authFetch(
        `/api/admin/agora-inbox?conversation_id=${encodeURIComponent(thread.id)}`
      );
      const data = await res.json();
      if (res.ok) {
        setMessages(data.messages || []);
        if (Array.isArray(data.admin_ids)) setAdminIds(data.admin_ids);
        setThreads((prev) =>
          prev.map((t) => (t.id === thread.id ? { ...t, unread_count: 0 } : t))
        );
      }
    } catch {
      toast.error("Failed to load messages");
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Live updates for incoming student messages in open conversation
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel("admin-agora-inbox-rt")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_messages" },
        (payload: any) => {
          const newMsg = payload.new as InboxMessage;
          if (!newMsg?.conversation_id) return;
          if (selectedThread?.id === newMsg.conversation_id) {
            setMessages((prev) =>
              prev.some((m) => m.id === newMsg.id) ? prev : [...prev, newMsg]
            );
          }
          void loadThreads();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedThread?.id, loadThreads]);

  const handleSendReply = async () => {
    if (!selectedThread || !replyText.trim() || sending) return;
    const text = replyText.trim();
    setReplyText("");
    setSending(true);
    try {
      const res = await authFetch("/api/admin/agora-inbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversation_id: selectedThread.id,
          message: text,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to send");

      if (data.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
        );
        setThreads((prev) =>
          prev.map((t) =>
            t.id === selectedThread.id
              ? {
                  ...t,
                  last_message: data.message.message,
                  last_message_time: data.message.created_at,
                }
              : t
          )
        );
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to send reply");
      setReplyText(text);
    } finally {
      setSending(false);
    }
  };

  const totalUnread = threads.reduce((acc, t) => acc + (t.unread_count || 0), 0);

  return (
    <div className="admin-card border border-[var(--admin-border)] overflow-hidden">
      <div className="p-5 sm:p-6 border-b border-[var(--admin-border)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/15 text-indigo-400 border border-indigo-500/25">
            <MessageSquare className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--admin-text)] flex items-center gap-2">
              <span>Agora Student Messages</span>
              {totalUnread > 0 && (
                <span className="text-xs font-bold text-indigo-400 tabular-nums">
                  ({totalUnread} unread)
                </span>
              )}
            </h2>
            <p className="text-xs text-[var(--admin-muted)]">
              Direct questions & issue reports sent by students to Navo&apos;s Admin in Agora.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-3 px-3.5 py-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)]">
            <div className="flex items-center gap-2 text-xs">
              {revealAdminName ? (
                <Eye className="h-4 w-4 text-emerald-400 shrink-0" />
              ) : (
                <EyeOff className="h-4 w-4 text-amber-400 shrink-0" />
              )}
              <div className="leading-tight">
                <p className="font-semibold text-[var(--admin-text)]">
                  {revealAdminName ? `Visible: ${realAdminName}` : "Hidden: Navo's Admin"}
                </p>
                <p className="text-[11px] text-[var(--admin-muted)]">
                  {revealAdminName ? "Students see your real name" : "Students see Navo's Admin"}
                </p>
              </div>
            </div>
            <Switch
              checked={revealAdminName}
              disabled={togglingReveal || loading}
              onCheckedChange={(checked) => void handleToggleRevealName(checked)}
              aria-label="Reveal Admin Name"
            />
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadThreads()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[320px_1fr] min-h-[420px] max-h-[540px]">
        {/* Left Thread List */}
        <div
          className={`border-b md:border-b-0 md:border-r border-[var(--admin-border)] overflow-y-auto ${
            selectedThread ? "hidden md:block" : "block"
          }`}
        >
          {loading ? (
            <div className="p-8 flex justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
            </div>
          ) : threads.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--admin-muted)]">
              No student messages yet.
            </div>
          ) : (
            <div className="divide-y divide-[var(--admin-border)]">
              {threads.map((thread) => {
                const active = selectedThread?.id === thread.id;
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => void openThread(thread)}
                    className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                      active
                        ? "bg-indigo-500/15"
                        : "hover:bg-[var(--admin-hover-bg)]"
                    }`}
                  >
                    <Avatar className="h-10 w-10 shrink-0">
                      {thread.student.avatar_url && (
                        <AvatarImage src={thread.student.avatar_url} alt={thread.student.full_name} />
                      )}
                      <AvatarFallback className="bg-indigo-500/20 text-indigo-300 font-bold text-xs">
                        {thread.student.full_name.slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--admin-text)] truncate">
                          {thread.student.full_name}
                        </span>
                        {thread.unread_count > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                            {thread.unread_count}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--admin-muted)] truncate mt-0.5">
                        {thread.last_message || "Started conversation"}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Conversation Thread */}
        <div className={`flex flex-col min-h-0 h-full ${selectedThread ? "flex" : "hidden md:flex"}`}>
          {!selectedThread ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-[var(--admin-muted)]">
              <ShieldCheck className="h-8 w-8 mb-2 opacity-50 text-indigo-400" />
              <p>Select a student conversation to read and reply.</p>
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-[var(--admin-border)] flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedThread(null)}
                  className="md:hidden p-1.5 rounded-lg hover:bg-[var(--admin-hover-bg)] text-[var(--admin-text)]"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[var(--admin-text)] truncate">
                    {selectedThread.student.full_name}
                  </p>
                  {selectedThread.student.email && (
                    <p className="text-[11px] text-[var(--admin-muted)] truncate">
                      {selectedThread.student.email}
                    </p>
                  )}
                </div>
              </div>

              <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-2.5 min-h-[260px]">
                {loadingMessages ? (
                  <div className="py-10 flex justify-center">
                    <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
                  </div>
                ) : messages.length === 0 ? (
                  <p className="text-xs text-center text-[var(--admin-muted)] py-8">
                    No messages in this thread yet.
                  </p>
                ) : (
                  messages.map((msg) => {
                    const isAdminSender = adminIds.includes(msg.sender_id);
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          isAdminSender ? "items-end" : "items-start"
                        }`}
                      >
                        <div
                          className={`max-w-[80%] rounded-xl px-3.5 py-2 text-xs sm:text-sm leading-relaxed break-words ${
                            isAdminSender
                              ? "bg-indigo-600 text-white"
                              : "bg-[var(--admin-input-bg)] text-[var(--admin-text)] border border-[var(--admin-border)]"
                          }`}
                        >
                          {msg.message}
                        </div>
                        <span className="text-[10px] text-[var(--admin-muted)] mt-0.5 tabular-nums">
                          {new Date(msg.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="p-3 border-t border-[var(--admin-border)] flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleSendReply();
                  }}
                  placeholder="Reply to student..."
                  className="flex-1 h-10 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] px-3.5 text-sm text-[var(--admin-text)] outline-none focus:border-indigo-500"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={sending || !replyText.trim()}
                  onClick={() => void handleSendReply()}
                  className="h-10 px-4"
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span>Reply</span>
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
