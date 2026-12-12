import { NextRequest } from "next/server";
import { getAuthUserFromRequest } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdmin, isStrictlyStudentEmail } from "@/lib/permissions";
import { DEFAULT_ADMIN_EMAIL } from "@/lib/server-config";
import { CACHE_KEYS, invalidateCache } from "@/lib/server-cache";

export const DEFAULT_HIDDEN_ADMIN_NAME = "Navo's Admin";
const ADMIN_REVEAL_NAME_KEY = "admin_reveal_name";

export async function isAdminNameRevealed(): Promise<boolean> {
  try {
    const adminClient = createAdminClient();
    const { data } = await adminClient
      .from("system_config")
      .select("value")
      .eq("key", ADMIN_REVEAL_NAME_KEY)
      .maybeSingle();
    return data?.value === "true";
  } catch {
    return false;
  }
}

export async function setAdminNameRevealed(reveal: boolean): Promise<boolean> {
  const adminClient = createAdminClient();
  const nextVal = reveal ? "true" : "false";
  const { error } = await adminClient.from("system_config").upsert(
    {
      key: ADMIN_REVEAL_NAME_KEY,
      value: nextVal,
      description: "Whether Admin's real profile name is revealed to students in Agora & chat",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" }
  );
  if (error) throw error;
  invalidateCache(CACHE_KEYS.SYSTEM_CONFIG_ALL);
  return reveal;
}

export async function verifyAdminRequest(request: NextRequest) {
  const user = await getAuthUserFromRequest(request);
  if (!user) return { user: null, isAdminUser: false };

  if (isStrictlyStudentEmail(user.email)) {
    return { user, isAdminUser: false };
  }

  if (isAdmin(user as any)) {
    return { user, isAdminUser: true };
  }

  try {
    const adminClient = createAdminClient();
    const { data: profile } = await adminClient
      .from("user_profiles")
      .select("role, email, permissions")
      .eq("id", user.id)
      .maybeSingle();

    if (
      profile &&
      !isStrictlyStudentEmail(profile.email) &&
      (profile.role?.toLowerCase() === "admin" ||
        profile.email?.toLowerCase() === DEFAULT_ADMIN_EMAIL.toLowerCase())
    ) {
      const mergedUser = {
        ...user,
        role: profile.role || (user as any).role || "Admin",
        user_metadata: {
          ...(user.user_metadata || {}),
          role: user.user_metadata?.role || profile.role || "Admin",
          permissions:
            user.user_metadata?.permissions &&
            Object.keys(user.user_metadata.permissions).length > 0
              ? user.user_metadata.permissions
              : (profile as any).permissions,
        },
      };
      return { user: mergedUser, isAdminUser: true };
    }
  } catch {
    // ignore lookup failure
  }

  return { user, isAdminUser: false };
}

export async function checkUserIdIsAdmin(userId: string): Promise<boolean> {
  try {
    const adminClient = createAdminClient();
    const { data: profile } = await adminClient
      .from("user_profiles")
      .select("role, email")
      .eq("id", userId)
      .maybeSingle();
    if (!profile || isStrictlyStudentEmail(profile.email)) return false;
    return (
      profile.role?.toLowerCase() === "admin" ||
      profile.email?.toLowerCase() === DEFAULT_ADMIN_EMAIL.toLowerCase()
    );
  } catch {
    return false;
  }
}

export async function getPrimaryAdminProfile(options?: { includeRealName?: boolean }) {
  const adminClient = createAdminClient();
  const targetEmail = (process.env.NEXT_PUBLIC_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).toLowerCase();
  const revealed = options?.includeRealName ? true : await isAdminNameRevealed();

  // First try exact primary admin email
  const { data: exactAdmin } = await adminClient
    .from("user_profiles")
    .select("id, full_name, username, avatar_url, last_seen, email, role")
    .ilike("email", targetEmail)
    .limit(1)
    .maybeSingle();

  if (exactAdmin && !isStrictlyStudentEmail(exactAdmin.email)) {
    return {
      id: exactAdmin.id,
      full_name: revealed
        ? exactAdmin.full_name?.trim() || DEFAULT_HIDDEN_ADMIN_NAME
        : DEFAULT_HIDDEN_ADMIN_NAME,
      username: revealed ? exactAdmin.username?.trim() || "admin" : "admin",
      avatar_url: exactAdmin.avatar_url || undefined,
      last_seen: exactAdmin.last_seen || undefined,
      email: undefined,
      is_admin_friend: true as const,
      is_name_revealed: revealed,
    };
  }

  // Fallback to any Admin role profile
  const { data: anyAdmins } = await adminClient
    .from("user_profiles")
    .select("id, full_name, username, avatar_url, last_seen, email, role")
    .eq("role", "Admin")
    .order("created_at", { ascending: true })
    .limit(5);

  const validAdmin = (anyAdmins || []).find((a) => !isStrictlyStudentEmail(a.email));
  if (!validAdmin) return null;

  return {
    id: validAdmin.id,
    full_name: revealed
      ? validAdmin.full_name?.trim() || DEFAULT_HIDDEN_ADMIN_NAME
      : DEFAULT_HIDDEN_ADMIN_NAME,
    username: revealed ? validAdmin.username?.trim() || "admin" : "admin",
    avatar_url: validAdmin.avatar_url || undefined,
    last_seen: validAdmin.last_seen || undefined,
    email: undefined,
    is_admin_friend: true as const,
    is_name_revealed: revealed,
  };
}
