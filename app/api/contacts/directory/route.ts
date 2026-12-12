import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const CONFIG_KEY = "admin_contacts_directory";

export interface PublicDirectoryContact {
  id: string;
  full_name: string;
  phone_number: string;
  email: string | null;
  updated_at: string | null;
}

export async function GET(_request: NextRequest) {
  try {
    const adminSupabase = createAdminClient();
    const { data, error } = await adminSupabase
      .from("system_config")
      .select("value")
      .eq("key", CONFIG_KEY)
      .maybeSingle();

    if (error || !data?.value) {
      return NextResponse.json(
        { contacts: [] },
        { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }

    let contacts: PublicDirectoryContact[] = [];
    try {
      const parsed = JSON.parse(String(data.value));
      if (Array.isArray(parsed)) {
        contacts = parsed
          .filter((item) => item && item.full_name && item.phone_number)
          .map((item, index) => ({
            id: String(item.id || `dir_${index}`),
            full_name: String(item.full_name).trim(),
            phone_number: String(item.phone_number).trim(),
            email: item.email ? String(item.email).trim() : null,
            updated_at: item.updated_at ? String(item.updated_at) : null,
          }));
      }
    } catch {
      contacts = [];
    }

    return NextResponse.json(
      { contacts },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to load directory contacts";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
