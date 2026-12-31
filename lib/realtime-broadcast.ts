/**
 * Sends a lightweight, stateless Supabase Realtime Broadcast message over HTTP
 * (no persistent WebSocket opened inside serverless API routes).
 */
export async function sendRealtimeBroadcast(
  topic: string,
  event: string,
  payload: Record<string, unknown> = {}
): Promise<void> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey || !topic || !event) return;

  try {
    await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        messages: [
          {
            topic,
            event,
            payload,
            private: false,
          },
        ],
      }),
    });
  } catch {
    // Non-critical realtime hint; clients have fallback sync
  }
}
