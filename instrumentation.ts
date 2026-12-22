export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NODE_ENV === "production" &&
    process.env.VERCEL !== "1"
  ) {
    // Defer non-critical background jobs on long-lived Node servers
    setTimeout(async () => {
      try {
        const [
          { startExamCleanupRecurringJob },
          { startExamReminderRecurringJob },
          { sanitizeAdminProfiles },
        ] = await Promise.all([
          import("@/lib/exam-cleanup"),
          import("@/lib/exam-reminder"),
          import("@/lib/admin-cleanup"),
        ]);

        startExamCleanupRecurringJob(15);
        startExamReminderRecurringJob(10);
        sanitizeAdminProfiles().catch(() => {});
      } catch {
        // Ignore background job initialization errors
      }
    }, 15000);
  }
}
