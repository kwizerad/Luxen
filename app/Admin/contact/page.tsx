"use client";

export const dynamic = "force-dynamic";

import { AdminContactsView } from "@/components/admin/admin-contacts-view";

export default function AdminContactPage() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <AdminContactsView />
    </div>
  );
}
