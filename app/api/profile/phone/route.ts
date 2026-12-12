import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const PHONE_CHARS_REGEX = /^[+\d\s().-]+$/;

async function handleSavePhone(request: NextRequest) {
  try {
    const user = await getAuthUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const rawPhone =
      typeof (body as any).phone_number === "string"
        ? (body as any).phone_number.trim().slice(0, 24)
        : "";
    const digits = rawPhone.replace(/\D/g, "");

    if (
      !rawPhone ||
      rawPhone.length < 7 ||
      !PHONE_CHARS_REGEX.test(rawPhone) ||
      digits.length < 7
    ) {
      return NextResponse.json(
        { error: "Please enter a valid phone number with at least 7 digits." },
        { status: 400 }
      );
    }

    const adminClient = createAdminClient();
    const now = new Date().toISOString();

    const { data: updatedRows, error: profileErr } = await adminClient
      .from("user_profiles")
      .update({
        phone_number: rawPhone,
        phone: rawPhone,
        updated_at: now,
      })
      .eq("id", user.id)
      .select("id");

    if (profileErr || !updatedRows || updatedRows.length === 0) {
      // Fallback upsert if profile row wasn't created yet (or if phone column differs)
      const upsertPayload: Record<string, unknown> = {
        id: user.id,
        email: user.email || null,
        full_name:
          (typeof user.user_metadata?.full_name === "string" &&
            user.user_metadata.full_name.trim()) ||
          user.email?.split("@")[0] ||
          "Student",
        phone_number: rawPhone,
        phone: rawPhone,
        role: "Student",
        updated_at: now,
      };
      const { error: upsertErr } = await adminClient
        .from("user_profiles")
        .upsert(upsertPayload, { onConflict: "id" });

      if (upsertErr) {
        const { error: fallbackErr } = await adminClient
          .from("user_profiles")
          .upsert(
            {
              id: user.id,
              email: user.email || null,
              phone_number: rawPhone,
              updated_at: now,
            },
            { onConflict: "id" }
          );
        if (fallbackErr) {
          return NextResponse.json({ error: fallbackErr.message }, { status: 500 });
        }
      }
    }

    try {
      await adminClient.auth.admin.updateUserById(user.id, {
        user_metadata: {
          ...(user.user_metadata || {}),
          phone_number: rawPhone,
        },
      });
    } catch {
      // Non-fatal if metadata sync fails after DB update succeeded
    }

    return NextResponse.json({
      success: true,
      phone_number: rawPhone,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to save phone number";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  return handleSavePhone(request);
}

export async function PATCH(request: NextRequest) {
  return handleSavePhone(request);
}
