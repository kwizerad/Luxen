"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { ScenarioPuzzlesReview } from "@/components/admin/scenario-puzzles-review";
import { getCurrentUser } from "@/lib/auth-utils";
import { canRead, isAdmin } from "@/lib/permissions";

export default function AdminScenarioPuzzlesPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    let active = true;
    const verify = async () => {
      const user = await getCurrentUser();
      if (!active) return;
      if (!user || !isAdmin(user)) {
        router.push("/Admin");
        return;
      }
      setAuthorized(canRead(user, "exams"));
      setLoading(false);
    };
    void verify();
    return () => {
      active = false;
    };
  }, [router]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] px-4">
        <Card className="max-w-md w-full">
          <CardContent className="flex items-start gap-3 p-6">
            <AlertTriangle className="h-5 w-5 text-destructive mt-0.5 shrink-0" />
            <div>
              <h2 className="font-semibold text-destructive">Access Denied</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Exam read permission is required to open the Scenario Puzzles verification console.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <ScenarioPuzzlesReview />;
}
