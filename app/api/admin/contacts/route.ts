import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyAdminRequest } from "@/lib/admin-auth-server";
import { CACHE_KEYS, invalidateCache } from "@/lib/server-cache";
import { canRead, canWrite, isPrimaryAdmin, type User as PermUser } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const CONFIG_KEY = "admin_contacts_directory";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_CHARS_REGEX = /^[+\d\s().-]+$/;

export interface AdminContactRecord {
  id: string;
  full_name: string;
  email: string | null;
  phone_number: string;
  created_at: string;
  updated_at: string;
}

export interface StudentPhoneContactRecord {
  id: string;
  full_name: string;
  username: string | null;
  email: string | null;
  phone_number: string;
  role: string;
  updated_at: string | null;
}

async function readAdminContacts(): Promise<AdminContactRecord[]> {
  const adminClient = createAdminClient();
  const { data, error } = await adminClient
    .from("system_config")
    .select("value")
    .eq("key", CONFIG_KEY)
    .maybeSingle();

  if (error || !data?.value) return [];
  try {
    const parsed = JSON.parse(data.value);
    return Array.isArray(parsed) ? (parsed as AdminContactRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeAdminContacts(contacts: AdminContactRecord[]) {
  const adminClient = createAdminClient();
  const now = new Date().toISOString();
  const serialized = JSON.stringify(contacts);
  const { error } = await adminClient.from("system_config").upsert(
    {
      key: CONFIG_KEY,
      value: serialized,
      description: "Admin-managed Contacts directory entries",
      updated_at: now,
    },
    { onConflict: "key" }
  );
  if (error) {
    if (error.code === "42703" || /description/i.test(error.message || "")) {
      const { error: fallbackErr } = await adminClient.from("system_config").upsert(
        {
          key: CONFIG_KEY,
          value: serialized,
          updated_at: now,
        },
        { onConflict: "key" }
      );
      if (fallbackErr) throw fallbackErr;
    } else {
      throw error;
    }
  }
  invalidateCache(CACHE_KEYS.SYSTEM_CONFIG_ALL);
}

function validateContactInput(body: Record<string, unknown>) {
  const fullName =
    typeof body.full_name === "string" ? body.full_name.trim().slice(0, 120) : "";
  if (!fullName) {
    return { error: "Full Names is required" } as const;
  }

  const rawPhone =
    typeof body.phone_number === "string" ? body.phone_number.trim().slice(0, 24) : "";
  const digits = rawPhone.replace(/\D/g, "");
  if (!rawPhone || rawPhone.length < 3 || !PHONE_CHARS_REGEX.test(rawPhone) || digits.length < 3) {
    return { error: "A valid Phone number is required (at least 3 digits)" } as const;
  }

  const rawEmail = typeof body.email === "string" ? body.email.trim().slice(0, 160) : "";
  if (rawEmail && !EMAIL_REGEX.test(rawEmail)) {
    return { error: "Please provide a valid Email address or leave it blank" } as const;
  }

  return {
    full_name: fullName,
    phone_number: rawPhone,
    email: rawEmail || null,
  } as const;
}

function hasCustomPermissionsMap(user: PermUser): boolean {
  const perms = user?.user_metadata?.permissions;
  return Boolean(perms && typeof perms === "object" && Object.keys(perms).length > 0);
}

function hasContactReadAccess(user: PermUser, isAdminUser: boolean) {
  if (!isAdminUser) return false;
  if (isPrimaryAdmin(user) || !hasCustomPermissionsMap(user)) return true;
  return (
    canRead(user, "students") ||
    canRead(user, "notifications") ||
    canRead(user, "settings")
  );
}

function hasContactWriteAccess(user: PermUser, isAdminUser: boolean) {
  if (!isAdminUser) return false;
  if (isPrimaryAdmin(user) || !hasCustomPermissionsMap(user)) return true;
  return (
    canWrite(user, "students") ||
    canWrite(user, "notifications") ||
    canWrite(user, "settings")
  );
}

export async function GET(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!hasContactReadAccess(user as PermUser, isAdminUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const adminClient = createAdminClient();
    const [contacts, profilesRes] = await Promise.all([
      readAdminContacts(),
      adminClient
        .from("user_profiles")
        .select("id, full_name, first_name, last_name, username, email, phone_number, phone, role, updated_at")
        .or("phone_number.not.is.null,phone.not.is.null")
        .order("updated_at", { ascending: false }),
    ]);

    const studentContacts: StudentPhoneContactRecord[] = (profilesRes.data || [])
      .map((p: any) => {
        const resolvedPhone =
          (typeof p.phone_number === "string" ? p.phone_number.trim() : "") ||
          (typeof p.phone === "string" ? p.phone.trim() : "");
        return { p, resolvedPhone };
      })
      .filter(({ resolvedPhone }) => resolvedPhone.length > 0)
      .map(({ p, resolvedPhone }) => ({
        id: p.id,
        full_name:
          p.full_name?.trim() ||
          [p.first_name, p.last_name].filter(Boolean).join(" ").trim() ||
          p.username ||
          p.email?.split("@")[0] ||
          "Student",
        username: p.username || null,
        email: p.email || null,
        phone_number: resolvedPhone,
        role: p.role || "Student",
        updated_at: p.updated_at || null,
      }));

    return NextResponse.json(
      { contacts, studentContacts },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load contacts";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!hasContactWriteAccess(user as PermUser, isAdminUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const validated = validateContactInput(body as Record<string, unknown>);
    if ("error" in validated) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const now = new Date().toISOString();
    const newContact: AdminContactRecord = {
      id: `contact_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      full_name: validated.full_name,
      email: validated.email,
      phone_number: validated.phone_number,
      created_at: now,
      updated_at: now,
    };

    const existing = await readAdminContacts();
    const updated = [newContact, ...existing];
    await writeAdminContacts(updated);

    return NextResponse.json({ contact: newContact, contacts: updated }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create contact";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!hasContactWriteAccess(user as PermUser, isAdminUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }

    const id = typeof (body as any).id === "string" ? (body as any).id.trim() : "";
    if (!id) {
      return NextResponse.json({ error: "Contact ID is required" }, { status: 400 });
    }

    const validated = validateContactInput(body as Record<string, unknown>);
    if ("error" in validated) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const existing = await readAdminContacts();
    const index = existing.findIndex((c) => c.id === id);
    if (index === -1) {
      return NextResponse.json({ error: "Contact not found" }, { status: 404 });
    }

    const updatedContact: AdminContactRecord = {
      ...existing[index],
      full_name: validated.full_name,
      email: validated.email,
      phone_number: validated.phone_number,
      updated_at: new Date().toISOString(),
    };

    const updated = existing.map((c) => (c.id === id ? updatedContact : c));
    await writeAdminContacts(updated);

    return NextResponse.json({ contact: updatedContact, contacts: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update contact";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { user, isAdminUser } = await verifyAdminRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!hasContactWriteAccess(user as PermUser, isAdminUser)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json({ error: "Contact ID is required" }, { status: 400 });
    }

    const existing = await readAdminContacts();
    if (!existing.some((c) => c.id === id)) {
      return NextResponse.json({ error: "Contact not found" }, { status: 404 });
    }

    const updated = existing.filter((c) => c.id !== id);
    await writeAdminContacts(updated);

    return NextResponse.json({ contacts: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete contact";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
