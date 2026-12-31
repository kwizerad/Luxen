import { NextRequest, NextResponse } from "next/server";
import {
  fetchDLInfoByNationalId,
  fetchTheoryExamDLInfo,
  fetchRegistrationCodes,
  fetchCodeDetailsDetailed,
  extractRegistrationCodes,
  runInBatches,
  createBaseCitizenProfile,
  mergeCitizenFromIremboPayload,
  applyCandidateToProfile,
  isLikelyPracticalCode,
  hydrateCitizenFromSavedRecord,
} from "@/lib/live-exam/irembo";
import { saveNationalIdRecord } from "@/lib/live-exam/save-record";
import { mergeAndSaveIremboSnapshot } from "@/lib/live-exam/snapshot-store";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureStoredAvatarUrl } from "@/lib/storage/avatar-uploader";
import { requirePrimaryAdmin } from "@/app/Admin/actions/_shared";
import type {
  DLInfoAPIResponse,
  ExamResultDetails,
  TheoryExamDLInfoAPIResponse,
} from "@/lib/live-exam/types";

export const dynamic = "force-dynamic";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface EndpointDiagnostic {
  ok: boolean;
  status: string;
  responseCode?: string;
  message?: string;
  count?: number;
  failedCount?: number;
}

function cleanStr(val?: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val).trim();
  return s && s !== "N/A" && s.toLowerCase() !== "null" ? s : "";
}

function classifyUpstreamFailure(
  responseCode?: string | null,
  rawMessage?: string | null,
  kind?: "dl" | "theory" | "exams"
): { status: string; message: string } {
  const code = cleanStr(responseCode);
  const msg = cleanStr(rawMessage);

  if (code === "3527") {
    return {
      status: "no_license",
      message: msg || "No Driving License issued yet on RNP registry (3527).",
    };
  }
  if (code === "10018") {
    return {
      status: "service_restricted",
      message:
        msg ||
        "Irembo restricted Theory Exam NIDA pre-fill for this ID (10018) — typically because the candidate already passed or is ineligible to re-register.",
    };
  }
  if (code === "100010") {
    return {
      status: "already_licensed",
      message: msg || "Citizen already holds a driving license (100010).",
    };
  }
  if (code === "3589") {
    return {
      status: "already_registered",
      message:
        msg ||
        "Irembo blocked NIDA pre-fill because this ID already has an active exam registration (3589). Dial *909# on MTN/Airtel to check the exam code.",
    };
  }
  if (code === "1306") {
    return {
      status: "no_codes",
      message: msg || "No driving exam registration codes found on Irembo (1306).",
    };
  }

  return {
    status: kind === "exams" ? "no_codes" : "not_found",
    message:
      msg ||
      (kind === "dl"
        ? "No Driving License record returned by Irembo."
        : kind === "exams"
        ? "No driving exam registration codes found on Irembo."
        : "No Theory Exam NIDA record returned by Irembo."),
  };
}

export async function POST(request: NextRequest) {
  try {
    try {
      await requirePrimaryAdmin();
    } catch {
      return NextResponse.json(
        { status: "error", message: "Forbidden: Primary Administrator access required." },
        { status: 403 }
      );
    }

    let body: Record<string, any> = {};
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { status: "error", message: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const rawId = body.national_id || body.nationalId;
    const rawUserId =
      typeof (body.user_id || body.userId) === "string"
        ? (body.user_id || body.userId).trim()
        : "";
    const validUserId = UUID_REGEX.test(rawUserId) ? rawUserId : undefined;

    const cleanId = String(rawId || "").replace(/\D/g, "").slice(0, 16);
    if (!cleanId || cleanId.length !== 16) {
      return NextResponse.json(
        { status: "error", message: "A valid 16-digit National ID is required." },
        { status: 400 }
      );
    }

    // 1. Fetch Driving License info, Theory Exam info, and Registration Codes in parallel with retries
    let dlErr: string | null = null;
    let theoryErr: string | null = null;
    let codesErr: string | null = null;
    let codesHttpStatus = 0;

    const [dlResult, theoryResult, codesResult] = await Promise.allSettled([
      fetchDLInfoByNationalId(cleanId).catch((err) => {
        dlErr = err instanceof Error ? err.message : "Failed to reach Irembo DL endpoint";
        return null;
      }),
      fetchTheoryExamDLInfo(cleanId).catch((err) => {
        theoryErr = err instanceof Error ? err.message : "Failed to reach Irembo Theory Exam endpoint";
        return null;
      }),
      fetchRegistrationCodes(cleanId)
        .then(async (r) => {
          codesHttpStatus = r.status;
          if (!r.ok) {
            codesErr = `Exam codes request returned HTTP ${r.status}`;
            return null;
          }
          return r.json();
        })
        .catch((err) => {
          codesErr = err instanceof Error ? err.message : "Failed to reach Irembo Exam Codes endpoint";
          return null;
        }),
    ]);

    const rawDl = dlResult.status === "fulfilled" ? dlResult.value : null;
    const rawTheory = theoryResult.status === "fulfilled" ? theoryResult.value : null;
    const rawCodesData = codesResult.status === "fulfilled" ? codesResult.value : null;

    // 2. Build unified Citizen Profile from all reachable live responses (including partial data objects)
    const citizenProfile = createBaseCitizenProfile(cleanId);
    const { hasDocument: hasLiveDocFields, hasLicense: hasLiveLicFields } =
      mergeCitizenFromIremboPayload(citizenProfile, rawDl, rawTheory);

    const hasLiveDlPayload = Boolean(rawDl?.data && (rawDl.data.document || rawDl.data.license));
    const hasLiveTheoryPayload = Boolean(rawTheory?.data && rawTheory.data.document);

    const dlDiag: EndpointDiagnostic = hasLiveDlPayload
      ? {
          ok: true,
          status: "found",
          responseCode: cleanStr(rawDl?.responseCode) || undefined,
          message: cleanStr(rawDl?.message) || "Driving license & NIDA record retrieved.",
        }
      : dlErr
      ? { ok: false, status: "error", message: dlErr }
      : {
          ok: false,
          responseCode: cleanStr(rawDl?.responseCode) || undefined,
          ...classifyUpstreamFailure(rawDl?.responseCode, rawDl?.message, "dl"),
        };

    const theoryDiag: EndpointDiagnostic = hasLiveTheoryPayload
      ? {
          ok: true,
          status: "found",
          responseCode: cleanStr(rawTheory?.responseCode) || undefined,
          message: cleanStr(rawTheory?.message) || "Theory exam NIDA record retrieved.",
        }
      : theoryErr
      ? { ok: false, status: "error", message: theoryErr }
      : {
          ok: false,
          responseCode: cleanStr(rawTheory?.responseCode) || undefined,
          ...classifyUpstreamFailure(rawTheory?.responseCode, rawTheory?.message, "theory"),
        };

    // Process Driving License response object
    let dlInfo: DLInfoAPIResponse | null = null;
    if (hasLiveDlPayload && rawDl?.data) {
      const cats = Array.isArray(rawDl.data.categoriesAllowed) ? rawDl.data.categoriesAllowed : [];
      dlInfo = {
        status: "success",
        license: rawDl.data.license,
        document: rawDl.data.document,
        categoriesAllowed: cats,
        categoryCount: cats.length,
      };
    }

    // Process Theory Exam info object
    let theoryExamInfo: TheoryExamDLInfoAPIResponse | null = null;
    if (hasLiveTheoryPayload && rawTheory?.data) {
      const cats = Array.isArray(rawTheory.data.categoriesAllowed) ? rawTheory.data.categoriesAllowed : [];
      theoryExamInfo = {
        status: "success",
        document: rawTheory.data.document,
        categoriesAllowed: cats,
        hasCategories: cats.length > 0,
      };
    }

    // 3. Process deduplicated Exam Codes in small batches to avoid upstream rate limiting
    const practicalCodes: string[] = [];
    const theoryCodes: string[] = [];
    const examResults: Record<string, ExamResultDetails> = {};
    const rawCodes = extractRegistrationCodes(rawCodesData);
    let failedCodeCount = 0;

    if (rawCodes.length > 0) {
      citizenProfile.hasOfficialRecord = true;
      const outcomes = await runInBatches(rawCodes, 3, (code) =>
        fetchCodeDetailsDetailed(code)
      );

      for (const outcome of outcomes) {
        const { details } = outcome;
        const code = details.registrationCode;

        if (outcome.candidate || outcome.document || outcome.license) {
          applyCandidateToProfile(
            citizenProfile,
            outcome.candidate,
            outcome.document,
            outcome.license
          );
        }

        if (!outcome.fetched) {
          failedCodeCount += 1;
          const likelyPractical = isLikelyPracticalCode(code);
          details.status = "FETCH_FAILED";
          details.examType = likelyPractical ? "Practical (Retry Needed)" : "Theory (Retry Needed)";
          details.examTypeRaw = "UNAVAILABLE";
          details.isPractical = likelyPractical;
          details.isTheory = !likelyPractical;
          details.grade = "PENDING";
          details.examDate = "Could not reach Irembo";
          details.testCenter = outcome.error || "Temporary upstream error";
        }

        if (details.isPractical) {
          if (!practicalCodes.includes(code)) practicalCodes.push(code);
        } else {
          if (!theoryCodes.includes(code)) theoryCodes.push(code);
        }

        examResults[code] = details;
      }
    }

    const examsDiag: EndpointDiagnostic =
      rawCodes.length > 0
        ? {
            ok: true,
            status: failedCodeCount > 0 ? "partial" : "found",
            count: rawCodes.length,
            failedCount: failedCodeCount,
            responseCode: cleanStr(rawCodesData?.responseCode) || undefined,
            message:
              failedCodeCount > 0
                ? `Found ${rawCodes.length} exam code(s); ${failedCodeCount} could not be fetched from Irembo — retry to load missing scores.`
                : cleanStr(rawCodesData?.message) || `Found ${rawCodes.length} exam registration code(s).`,
          }
        : codesErr && codesHttpStatus !== 404 && codesHttpStatus !== 400
        ? { ok: false, status: "error", count: 0, message: codesErr }
        : {
            ok: false,
            count: 0,
            responseCode: cleanStr(rawCodesData?.responseCode) || undefined,
            ...classifyUpstreamFailure(rawCodesData?.responseCode, rawCodesData?.message, "exams"),
          };

    // 4. Hydrate missing fields from saved Supabase records (national_id_records & user_profiles)
    //    so previously saved NIDA / license data is never lost when Irembo gates pre-fill endpoints.
    const supabase = createAdminClient();
    let existingDbRecord: Record<string, any> | null = null;
    let matchedUserProfile: Record<string, any> | null = null;
    let cachedFieldsRestored = false;

    try {
      const [{ data: nidRow }, { data: userRows }] = await Promise.all([
        supabase
          .from("national_id_records")
          .select("*")
          .eq("national_id", cleanId)
          .maybeSingle(),
        validUserId
          ? supabase
              .from("user_profiles")
              .select("*")
              .or(`id.eq.${validUserId},national_id.eq.${cleanId},email.eq.${cleanId}@nid.rw`)
              .limit(2)
          : supabase
              .from("user_profiles")
              .select("*")
              .or(`national_id.eq.${cleanId},email.eq.${cleanId}@nid.rw`)
              .limit(2),
      ]);

      existingDbRecord = nidRow || null;
      if (Array.isArray(userRows) && userRows.length > 0) {
        matchedUserProfile =
          userRows.find((u) => validUserId && u.id === validUserId) || userRows[0] || null;
      }

      cachedFieldsRestored = hydrateCitizenFromSavedRecord(
        citizenProfile,
        existingDbRecord,
        matchedUserProfile
      );

      // If live DL lookup was gated but DB holds saved license details, surface them on dlInfo
      if (!dlInfo && cleanStr(citizenProfile.licenseNumber)) {
        dlInfo = {
          status: "success",
          license: {
            licenseNumber: citizenProfile.licenseNumber || "",
            vehicleClass: citizenProfile.vehicleClass || "",
            status: citizenProfile.licenseStatus || "",
            placeOfIssue: citizenProfile.placeOfIssue || "",
            dateOfIssue: citizenProfile.dateOfIssue || "",
            expiryDate: citizenProfile.dateOfExpiry || "",
          },
          categoriesAllowed: [],
          categoryCount: 0,
        };
      }
    } catch (hydrateErr) {
      console.warn("DB hydration warning in sync-irembo:", hydrateErr);
    }

    // Construct combined full name & fallback DOB year only if an official record exists
    const nameParts = [citizenProfile.firstName, citizenProfile.middleName, citizenProfile.lastName]
      .map((s) => cleanStr(s))
      .filter(Boolean);
    if (nameParts.length > 0) {
      citizenProfile.fullName = nameParts.join(" ");
    }
    if (!cleanStr(citizenProfile.dateOfBirth) && citizenProfile.embeddedBirthYear && citizenProfile.hasOfficialRecord) {
      citizenProfile.dateOfBirth = citizenProfile.embeddedBirthYear;
    }

    // 5. Incrementally merge with saved irembo_citizen_snapshots table:
    //    - Recovers any field, image, license, category, exam code, or completed score Irembo stopped returning
    //    - Writes ONLY newly added or changed fields while keeping all unchanged data untouched
    const snapshotResult = await mergeAndSaveIremboSnapshot({
      nationalId: cleanId,
      source: "sync-irembo",
      citizenProfile,
      dlInfo,
      theoryExamInfo,
      examCodes: {
        practical: practicalCodes,
        theory: theoryCodes,
      },
      examResults,
      diagnostics: {
        dl: dlDiag,
        theory: theoryDiag,
        exams: examsDiag,
      },
    });

    const mergedCitizenProfile = {
      ...citizenProfile,
      ...snapshotResult.citizenProfile,
    };
    const mergedDlInfo = snapshotResult.dlInfo || dlInfo;
    const mergedTheoryExamInfo = snapshotResult.theoryExamInfo || theoryExamInfo;
    const mergedPracticalCodes = snapshotResult.examCodes.practical;
    const mergedTheoryCodes = snapshotResult.examCodes.theory;
    const mergedExamResults = snapshotResult.examResults;
    const recoveredFromSnapshot = snapshotResult.recoveredFields.length > 0;

    if (recoveredFromSnapshot) {
      cachedFieldsRestored = true;
    }

    const hasRecoveredAnyData =
      recoveredFromSnapshot ||
      Boolean(mergedDlInfo || mergedTheoryExamInfo) ||
      mergedPracticalCodes.length > 0 ||
      mergedTheoryCodes.length > 0 ||
      Object.keys(mergedExamResults).length > 0;

    const hasLiveDocument = Boolean(hasLiveDocFields || hasLiveLicFields || dlDiag.ok || theoryDiag.ok);
    const hasLiveExams = examsDiag.ok;
    const hasAnyDbInfo = Boolean(
      existingDbRecord || matchedUserProfile || hasRecoveredAnyData || cleanStr(mergedCitizenProfile.fullName)
    );

    const syncQuality: "full" | "partial" | "cached" | "none" = hasLiveDocument
      ? "full"
      : hasLiveExams
      ? "partial"
      : hasAnyDbInfo
      ? "cached"
      : "none";

    const allEndpointsErrored =
      dlDiag.status === "error" && theoryDiag.status === "error" && examsDiag.status === "error";

    if (syncQuality === "none" && allEndpointsErrored) {
      return NextResponse.json(
        {
          status: "error",
          syncQuality: "none",
          message:
            dlDiag.message ||
            theoryDiag.message ||
            examsDiag.message ||
            "Unable to reach Irembo API endpoints right now.",
          national_id: cleanId,
          iremboDiagnostics: {
            dl: dlDiag,
            theory: theoryDiag,
            exams: examsDiag,
            cachedFieldsRestored: false,
            summary:
              "All Irembo API endpoints failed or timed out while querying this National ID.",
          },
          snapshotMeta: {
            available: snapshotResult.available,
            saved: snapshotResult.saved,
            changedCount: 0,
            changedFields: [],
            recoveredCount: 0,
            recoveredFields: [],
            lastChangedAt: snapshotResult.lastChangedAt,
            syncCount: snapshotResult.syncCount,
            fieldHistory: snapshotResult.fieldHistory.slice(0, 12),
          },
        },
        { status: 502 }
      );
    }

    // Build clear human-readable explanation for why NIDA/DL document fields may be absent
    let diagnosticSummary = "Full NIDA & Police driving records retrieved live from Irembo.";
    if (!hasLiveDocument) {
      const reasons: string[] = [];
      if (dlDiag.status === "no_license") {
        reasons.push("No Driving License issued yet on RNP registry (code 3527)");
      } else if (dlDiag.status === "already_registered") {
        reasons.push("Active exam registration blocks DL pre-fill (code 3589)");
      } else if (dlDiag.message) {
        reasons.push(`Driving License lookup: ${dlDiag.message}`);
      }
      if (theoryDiag.status === "service_restricted") {
        reasons.push(
          "Theory Exam NIDA pre-fill blocked by Irembo eligibility rules (code 10018 — candidate already passed Theory or is ineligible for new Theory registration)"
        );
      } else if (theoryDiag.status === "already_registered") {
        reasons.push("Active exam registration blocks Theory NIDA pre-fill (code 3589)");
      } else if (theoryDiag.message) {
        reasons.push(`Theory Exam NIDA lookup: ${theoryDiag.message}`);
      }

      if (hasLiveExams) {
        diagnosticSummary = `Retrieved ${rawCodes.length} exam registration code(s) live from Irembo${
          failedCodeCount > 0 ? ` (${failedCodeCount} score lookup(s) timed out — retry to fetch)` : ""
        }, but official photo, signature, parents, and NIDA document fields were not returned because: ${reasons.join("; ")}.`;
      } else if (cachedFieldsRestored) {
        diagnosticSummary = `Live NIDA document lookup returned restricted/empty (${reasons.join("; ")}); restored previously saved profile fields from database.`;
      } else {
        diagnosticSummary = `No live NIDA/DL document returned by Irembo (${reasons.join("; ")}).`;
      }
    } else if (failedCodeCount > 0) {
      diagnosticSummary = `NIDA & Police profile retrieved live from Irembo. ${failedCodeCount} of ${rawCodes.length} exam score lookup(s) timed out — click Update from Irembo to retry.`;
    }

    // 6. Persist updated record into Supabase safely (incremental updates only)
    const now = new Date().toISOString();
    const shouldMarkVerified =
      mergedCitizenProfile.hasOfficialRecord ||
      Boolean(
        existingDbRecord?.verified ||
          existingDbRecord?.is_verified ||
          existingDbRecord?.verified_user_id
      );

    try {
      await saveNationalIdRecord(cleanId, validUserId, {
        isVerified: shouldMarkVerified,
        userName: mergedCitizenProfile.fullName || undefined,
        citizen: mergedCitizenProfile,
      });

      let targetUserId = validUserId;
      if (!targetUserId && matchedUserProfile?.id) {
        const isTargetAdmin =
          matchedUserProfile.role === "Admin" ||
          matchedUserProfile.role === "admin" ||
          matchedUserProfile.email === "navo@admin.jn";
        if (!isTargetAdmin) {
          targetUserId = matchedUserProfile.id;
        }
      }

      let isTargetAdmin = false;
      if (targetUserId) {
        const { data: checkTarget } = await supabase
          .from("user_profiles")
          .select("role, email")
          .eq("id", targetUserId)
          .maybeSingle();
        if (
          checkTarget?.role === "Admin" ||
          checkTarget?.role === "admin" ||
          checkTarget?.email === "navo@admin.jn"
        ) {
          isTargetAdmin = true;
        }
      }

      if (!isTargetAdmin && targetUserId) {
        const updateFields: Record<string, any> = {};

        const setIfChanged = (col: string, nextVal: string) => {
          if (!nextVal) return;
          const prevVal = cleanStr(matchedUserProfile?.[col]);
          if (prevVal !== nextVal) {
            updateFields[col] = nextVal;
          }
        };

        setIfChanged("national_id", cleanId);
        setIfChanged("full_name", cleanStr(mergedCitizenProfile.fullName));
        setIfChanged("first_name", cleanStr(mergedCitizenProfile.firstName));
        setIfChanged("last_name", cleanStr(mergedCitizenProfile.lastName));
        const resolvedDob = cleanStr(mergedCitizenProfile.dateOfBirth);
        if (resolvedDob && /^\d{4}-\d{2}-\d{2}$/.test(resolvedDob)) {
          setIfChanged("birthdate", resolvedDob);
        }
        const resolvedGender =
          mergedCitizenProfile.gender && mergedCitizenProfile.gender !== "Other"
            ? mergedCitizenProfile.gender
            : "";
        setIfChanged("gender", resolvedGender);
        setIfChanged("nationality", cleanStr(mergedCitizenProfile.nationality));
        if (cleanStr(mergedCitizenProfile.photoUrl) && !matchedUserProfile?.avatar_url) {
          const storedAvatarUrl = await ensureStoredAvatarUrl(
            supabase,
            targetUserId,
            mergedCitizenProfile.photoUrl
          );
          if (storedAvatarUrl) updateFields.avatar_url = storedAvatarUrl;
        }

        // Only update user_profiles when at least one field actually changed
        if (Object.keys(updateFields).length > 0) {
          updateFields.updated_at = now;
          await supabase
            .from("user_profiles")
            .update(updateFields)
            .eq("id", targetUserId);
        }
      }
    } catch (dbError) {
      console.warn("Supabase persistence warning in sync-irembo:", dbError);
    }

    return NextResponse.json(
      {
        status: "success",
        syncQuality,
        message: diagnosticSummary,
        national_id: cleanId,
        citizenProfile: mergedCitizenProfile,
        dlInfo: mergedDlInfo,
        theoryExamInfo: mergedTheoryExamInfo,
        examCodes: {
          practical: mergedPracticalCodes,
          theory: mergedTheoryCodes,
        },
        examResults: mergedExamResults,
        iremboDiagnostics: {
          dl: dlDiag,
          theory: theoryDiag,
          exams: examsDiag,
          cachedFieldsRestored,
          summary: diagnosticSummary,
        },
        snapshotMeta: {
          available: snapshotResult.available,
          saved: snapshotResult.saved,
          changedCount: snapshotResult.changedFields.length,
          changedFields: snapshotResult.changedFields.slice(0, 12).map((c) => ({
            scope: c.scope,
            field: c.field,
            action: c.action,
          })),
          recoveredCount: snapshotResult.recoveredFields.length,
          recoveredFields: snapshotResult.recoveredFields.slice(0, 12),
          lastChangedAt: snapshotResult.lastChangedAt,
          syncCount: snapshotResult.syncCount,
          fieldHistory: snapshotResult.fieldHistory.slice(0, 12),
        },
        lastSyncedAt: now,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to sync data from Irembo API.";
    return NextResponse.json({ status: "error", message: msg }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const nationalId = searchParams.get("national_id") || searchParams.get("nationalId") || "";
  const userId = searchParams.get("user_id") || searchParams.get("userId") || undefined;

  const mockPostReq = new NextRequest(request.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ national_id: nationalId, user_id: userId }),
  });

  return POST(mockPostReq);
}
