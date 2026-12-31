import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  fetchCitizenFullDetails,
  hydrateCitizenFromSavedRecord,
  normalizeIremboImageSrc,
} from "@/lib/live-exam/irembo";
import { isPrimaryAdmin } from "@/lib/permissions";
import { ensureStoredAvatarUrl } from "@/lib/storage/avatar-uploader";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    // Never sync citizen ID avatars for admins or primary admins
    if (isPrimaryAdmin(user) || user.email === "navo@admin.jn") {
      return NextResponse.json({
        avatar_url: null,
        message: "Admins do not sync citizen ID avatar",
      });
    }

    const adminClient = createAdminClient();

    // Check existing profile
    const { data: profile } = await adminClient
      .from("user_profiles")
      .select("id, national_id, avatar_url, email, full_name, role, first_name, last_name, birthdate, gender, nationality")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.role === "Admin" || profile?.role === "admin") {
      return NextResponse.json({
        avatar_url: null,
        message: "Admins do not sync citizen ID avatar",
      });
    }

    // If profile already has a valid avatar, return it
    const existingAvatar = normalizeIremboImageSrc(profile?.avatar_url);
    if (existingAvatar) {
      return NextResponse.json({ avatar_url: existingAvatar });
    }

    // Determine national ID from profile, user_metadata, or synthetic email
    let cleanId = (profile?.national_id || user.user_metadata?.national_id || "")
      .trim()
      .replace(/\D/g, "");
    if (!cleanId && user.email?.includes("@nid.rw")) {
      cleanId = user.email.split("@")[0].replace(/\D/g, "");
    }

    if (!cleanId || cleanId.length !== 16) {
      return NextResponse.json({
        avatar_url: null,
        message: "No 16-digit national ID found",
      });
    }

    // Fetch live details from Irembo and saved canonical record in parallel
    const [citizenDoc, { data: existingNidRecord }] = await Promise.all([
      fetchCitizenFullDetails(cleanId).catch(() => null),
      adminClient
        .from("national_id_records")
        .select("*")
        .eq("national_id", cleanId)
        .maybeSingle(),
    ]);

    if (citizenDoc) {
      hydrateCitizenFromSavedRecord(citizenDoc, existingNidRecord, profile);
    }

    const resolvedPhoto = normalizeIremboImageSrc(
      citizenDoc?.photoUrl ||
        existingNidRecord?.photo_url ||
        (existingNidRecord?.citizen_info && typeof existingNidRecord.citizen_info === "object"
          ? existingNidRecord.citizen_info.photo_url
          : null)
    );
    const resolvedFullName =
      citizenDoc?.fullName ||
      existingNidRecord?.full_name ||
      existingNidRecord?.user_name ||
      profile?.full_name ||
      null;

    if (resolvedPhoto) {
      const storedAvatarUrl = await ensureStoredAvatarUrl(adminClient, user.id, resolvedPhoto);
      if (storedAvatarUrl) {
        await adminClient
          .from("user_profiles")
          .update({
            avatar_url: storedAvatarUrl,
            national_id: cleanId,
            ...(resolvedFullName && !profile?.full_name ? { full_name: resolvedFullName } : {}),
          })
          .eq("id", user.id);

        return NextResponse.json({
          avatar_url: storedAvatarUrl,
          full_name: resolvedFullName,
        });
      }
    }

    return NextResponse.json({ avatar_url: null });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to sync avatar";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
