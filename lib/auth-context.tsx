"use client";

import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { createClient, setAdminSessionFlag } from "@/lib/supabase/client";
import { getCurrentUser } from "@/lib/auth-utils";
import { isAdmin, isPrimaryAdmin, isStrictlyStudentEmail } from "@/lib/permissions";
import { clearOneTapDismissal } from "@/lib/auth/google";
import { secureApiPost, syncClientSessionMirror } from "@/lib/e2e-crypto";
import { claimPendingGuestExamIfAny } from "@/lib/guest-exam-client";
import { purgePrivateStudentCache, syncActiveStudentCacheUser } from "@/lib/student-cache";
import { spaCache } from "@/lib/spa-cache";
import { toast } from "sonner";

interface User {
  id: string;
  email?: string;
  user_metadata?: {
    role?: string;
    [key: string]: any;
  };
}

interface Session {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = async () => {
    try {
      const supabase = createClient();
      const [userResult, sessionResult] = await Promise.all([
        getCurrentUser(),
        supabase.auth.getSession().catch(() => ({ data: { session: null }, error: null })),
      ]);
      setUser(userResult as User | null);
      syncActiveStudentCacheUser((userResult as User | null)?.id || null);
      const nextSession = (sessionResult?.data?.session || null) as Session | null;
      setSession(nextSession);
      if (nextSession?.access_token) {
        syncClientSessionMirror(nextSession);
      }
    } catch (error: any) {
      const msg = String(error?.message || "");
      const name = String(error?.name || "");
      if (msg.includes("Auth session missing") || name === "AuthSessionMissingError") {
        setUser(null);
        setSession(null);
        syncClientSessionMirror(null);
        return;
      }
      // Suppress lock errors and transient network fetch errors - keep existing state
      if (
        msg.includes("lock") ||
        msg.includes("Lock") ||
        name === "AuthRetryableFetchError" ||
        msg.includes("Failed to fetch") ||
        msg.includes("NetworkError")
      ) {
        console.warn("Supabase auth transient warning (non-critical):", msg || name);
        return;
      }
      console.error("Auth context error:", error);
      setUser(null);
      setSession(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Instant local session check from Supabase client cache (0ms frame)
    const supabase = createClient();
    supabase.auth.getSession().then(({ data: { session: localSession } }) => {
      if (localSession?.user) {
        setUser((prev) => prev || ({
          id: localSession.user.id,
          email: localSession.user.email,
          user_metadata: localSession.user.user_metadata,
          avatar_url: localSession.user.user_metadata?.avatar_url || null,
          role: localSession.user.user_metadata?.role || "Student",
        } as User));
        setSession({
          access_token: localSession.access_token,
          refresh_token: localSession.refresh_token,
          expires_at: localSession.expires_at,
        });
        syncClientSessionMirror(localSession);
      }
    }).catch(() => {});

    refreshUser();

    // Fast safety timeout: if auth hasn't resolved in 1.5s, unblock UI
    const timeout = setTimeout(() => {
      setLoading(false);
    }, 1500);

    // Listen for auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (
      event,
      session
    ) => {
      if (event === "SIGNED_OUT" || !session) {
        syncClientSessionMirror(null);
        clearOneTapDismissal();
        spaCache.clear();
        syncActiveStudentCacheUser(null);
        void purgePrivateStudentCache();
        if (typeof window !== "undefined") {
          try {
            document.cookie = "g_state=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
            window.google?.accounts?.id?.disableAutoSelect?.();
          } catch {
            // ignore
          }
        }
      } else if (session.access_token) {
        syncClientSessionMirror(session);
      }

      let sessionUser: any = session?.user ? {
        id: session.user.id,
        email: session.user.email,
        user_metadata: session.user.user_metadata,
        avatar_url:
          session.user.user_metadata?.avatar_url ||
          session.user.user_metadata?.google_avatar_url ||
          session.user.user_metadata?.picture ||
          null,
      } : null;

      if (session?.user?.id) {
        try {
          let profile: any = null;
          if (typeof window !== "undefined") {
            const { ok, data: secData } = await secureApiPost("/api/e2e", {
              action: "get_secure_user",
            });
            if (ok && secData?.profile) {
              profile = secData.profile;
            }
          }
          if (!profile) {
            const { data: fallbackProfile } = await supabase
              .from("user_profiles")
              .select("avatar_url, full_name, first_name, last_name, username, role, national_id, birthdate, gender, nationality")
              .eq("id", session.user.id)
              .maybeSingle();
            profile = fallbackProfile;
          }

          if (profile) {
            const isStrictlyStudent = isStrictlyStudentEmail(session.user.email);
            const isAdminUser =
              !isStrictlyStudent &&
              (profile.role === "Admin" ||
                profile.role === "admin" ||
                session.user.email === "navo@admin.jn");

            let resolvedAvatar =
              profile.avatar_url ||
              session.user.user_metadata?.avatar_url ||
              session.user.user_metadata?.google_avatar_url ||
              session.user.user_metadata?.picture ||
              null;

            if (isAdminUser && resolvedAvatar && (
              resolvedAvatar.includes("irembo.gov.rw") ||
              resolvedAvatar.includes("nida.gov.rw") ||
              resolvedAvatar.includes("citizen-photos")
            )) {
              resolvedAvatar =
                session.user.user_metadata?.google_avatar_url ||
                session.user.user_metadata?.picture ||
                null;
            }

            const resolvedRole = isStrictlyStudent
              ? "Student"
              : isPrimaryAdmin(session.user as any)
              ? "Admin"
              : profile.role || session.user.user_metadata?.role || "Student";

            if (isStrictlyStudent && (profile.role === "Admin" || session.user.user_metadata?.role === "Admin")) {
              supabase.from("user_profiles").update({ role: "Student" }).eq("id", session.user.id).then(() => {});
              supabase.auth.updateUser({ data: { role: "Student", permissions: null } }).catch(() => {});
            }

            sessionUser = {
              ...sessionUser,
              role: resolvedRole,
              avatar_url: resolvedAvatar,
              user_metadata: {
                ...session.user.user_metadata,
                ...(resolvedAvatar ? { avatar_url: resolvedAvatar } : {}),
                ...(profile.full_name ? { full_name: profile.full_name } : {}),
                ...(profile.first_name ? { first_name: profile.first_name } : {}),
                ...(profile.last_name ? { last_name: profile.last_name } : {}),
                ...(profile.username ? { username: profile.username } : {}),
                ...(profile.national_id && !isAdminUser ? { national_id: profile.national_id } : {}),
                role: resolvedRole,
                ...(profile.birthdate ? { birthdate: profile.birthdate } : {}),
                ...(profile.gender ? { gender: profile.gender } : {}),
                ...(profile.nationality ? { nationality: profile.nationality } : {}),
              },
            };
          }
        } catch {
          // ignore error
        }
      }

      setUser(sessionUser);
      syncActiveStudentCacheUser(sessionUser?.id || null);
      setSession(session ? {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_at: session.expires_at,
      } : null);
      setLoading(false);

      // Set admin session flag so auth token is stored in sessionStorage (cleared on tab close)
      if (sessionUser && isAdmin(sessionUser as any)) {
        setAdminSessionFlag(true);
      } else if (sessionUser) {
        setAdminSessionFlag(false);
        void claimPendingGuestExamIfAny().then((res) => {
          if (res.claimed && res.is_saved) {
            toast.success("Amateka n'amanota y'ikizamini wakoze yabitswe muri konti yawe.");
          }
        });
      }
    });

    return () => {
      clearTimeout(timeout);
      subscription.unsubscribe();
    };
  }, []);

  // When user is resolved, set the admin session flag for storage routing
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (loading || !user) return;
    if (isAdmin(user as any)) {
      setAdminSessionFlag(true);
    } else {
      setAdminSessionFlag(false);
    }
  }, [user, loading]);

  return (
    <AuthContext.Provider value={{ user, session, loading, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
