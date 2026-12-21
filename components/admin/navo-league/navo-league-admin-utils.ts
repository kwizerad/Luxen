import {
  KIGALI_TZ_LABEL,
  formatKigaliDateTime,
  type NavoLeagueAdminStudentRow,
} from "@/lib/navo-league";

export interface NoticeTemplate {
  label: string;
  message: string;
}

export const UPDATE_NOTICE_TEMPLATES: NoticeTemplate[] = [
  {
    label: "Exam Rescheduled",
    message:
      "The official Navo League exam date has been updated. Please check the new schedule in Kigali time and keep studying to stay ready.",
  },
  {
    label: "Rules Updated",
    message:
      "Qualification rules for this Navo League have been updated. Review your updated course, study day, and exam targets on your dashboard.",
  },
  {
    label: "Deadline Extended",
    message:
      "Good news! The join deadline has been extended so more students can qualify and participate. Check the updated closing date.",
  },
  {
    label: "Final Reminder",
    message:
      "The Navo League exam is coming up soon. Complete your remaining courses and practice exams before the scheduled start time.",
  },
];

export const DELETION_NOTICE_TEMPLATES: NoticeTemplate[] = [
  {
    label: "Closing Early",
    message:
      "This Navo League season is closing early. Please save any results you need and join an upcoming active league.",
  },
  {
    label: "Moved to New League",
    message:
      "This league is being replaced by a newer championship season. Please switch to the new active league before this one is removed.",
  },
  {
    label: "Maintenance Removal",
    message:
      "This league is scheduled for removal following administrative review. Reach out via Contact if you have any questions.",
  },
];

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const trimmedLeading = raw.replace(/^\s+/, "");
  const safe =
    trimmedLeading.length > 0 && /^[=+\-@\t\r]/.test(trimmedLeading)
      ? `'${raw}`
      : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildStudentsCsv(students: NavoLeagueAdminStudentRow[]): string {
  const headers = [
    "Student Name",
    "Email",
    "Username",
    "Phone",
    "Joined",
    `Joined Date (${KIGALI_TZ_LABEL})`,
    "Courses Passed",
    "Required Courses",
    "Study Days",
    "Required Days",
    "Passed Practice Exams",
    "Required Exams",
    "Readiness (%)",
    "Status",
    "Best Score (%)",
    "Attempts",
  ];
  const rows = students.map((st) => {
    const statusLabel = st.isWinner
      ? "Winner"
      : !st.hasJoined
      ? "Not Joined"
      : st.adminUnlocked && !st.autoQualified
      ? "Unlocked"
      : st.isQualified
      ? "Qualified"
      : "In Progress";
    return [
      st.displayName,
      st.email || "",
      st.username || "",
      st.phoneNumber || "",
      st.hasJoined ? "Yes" : "No",
      st.joinedAt ? formatKigaliDateTime(st.joinedAt, false) : "",
      st.coursesPassed,
      st.requiredCourses,
      st.studyDays,
      st.requiredDays,
      st.examsPassed,
      st.requiredExams,
      st.readinessPercent,
      statusLabel,
      st.bestScore !== null ? st.bestScore : "",
      st.attemptsCount,
    ]
      .map(escapeCsvCell)
      .join(",");
  });
  return [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");
}

export function formatTabDeleteCountdown(
  scheduledDeleteAt: string | null | undefined,
  nowMs: number = Date.now()
): string | null {
  if (!scheduledDeleteAt) return null;
  const targetMs = new Date(scheduledDeleteAt).getTime();
  if (!Number.isFinite(targetMs)) return null;
  const msLeft = Math.max(0, targetMs - nowMs);
  if (msLeft === 0) return "Removing";
  const totalMins = Math.floor(msLeft / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h`;
  return `${Math.max(1, mins)}m`;
}
