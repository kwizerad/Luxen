"use client";

export const dynamic = "force-dynamic";

import { AdminNavoLeagueView } from "@/components/admin/admin-navo-league-view";

export default function AdminNavoLeaguePage() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <AdminNavoLeagueView />
    </div>
  );
}
