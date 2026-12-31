import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeIremboImageSrc, type CitizenFullProfile } from "./irembo";
import type {
  DLInfoAPIResponse,
  ExamResultDetails,
  TheoryExamDLInfoAPIResponse,
} from "./types";

const TABLE_NAME = "irembo_citizen_snapshots";
const MAX_HISTORY_ENTRIES = 50;

const IMAGE_KEYS = new Set(["photoUrl", "photo", "signatureUrl", "signature"]);
const PLACEHOLDER_EXAM_VALUES = new Set([
  "",
  "N/A",
  "NULL",
  "—",
  "-",
  "UNDEFINED",
  "PENDING",
  "PENDING_APPROVAL",
  "FETCH_FAILED",
  "UNAVAILABLE",
  "SCHEDULED",
  "COULD NOT REACH IREMBO",
  "TEMPORARY UPSTREAM ERROR",
  "RNP EXAMINATION CENTER",
]);

export interface SnapshotFieldChange {
  at: string;
  source: string;
  scope: "citizen" | "dl_document" | "dl_license" | "dl_categories" | "theory_document" | "theory_categories" | "exam_codes" | "exam_results";
  field: string;
  action: "added" | "updated";
  previous?: string | number | boolean | null;
  next?: string | number | boolean | null;
}

export interface SnapshotRow {
  national_id: string;
  citizen_profile: Partial<CitizenFullProfile>;
  dl_info: DLInfoAPIResponse | null;
  theory_exam_info: TheoryExamDLInfoAPIResponse | null;
  exam_codes: { practical: string[]; theory: string[] };
  exam_results: Record<string, ExamResultDetails>;
  field_history: SnapshotFieldChange[];
  last_diagnostics: Record<string, any> | null;
  sync_count: number;
  first_synced_at: string;
  last_synced_at: string;
  last_changed_at: string | null;
  updated_at: string;
}

export interface MergeSnapshotInput {
  nationalId: string;
  source: "sync-irembo" | "dl-info" | "theory-exam-dl-info" | "check-marks";
  citizenProfile?: Partial<CitizenFullProfile> | null;
  dlInfo?: DLInfoAPIResponse | null;
  theoryExamInfo?: TheoryExamDLInfoAPIResponse | null;
  examCodes?: { practical?: string[]; theory?: string[] } | null;
  examResults?: Record<string, ExamResultDetails> | null;
  diagnostics?: Record<string, any> | null;
}

export interface MergeSnapshotResult {
  available: boolean;
  saved: boolean;
  created: boolean;
  citizenProfile: Partial<CitizenFullProfile>;
  dlInfo: DLInfoAPIResponse | null;
  theoryExamInfo: TheoryExamDLInfoAPIResponse | null;
  examCodes: { practical: string[]; theory: string[] };
  examResults: Record<string, ExamResultDetails>;
  changedFields: SnapshotFieldChange[];
  recoveredFields: string[];
  lastChangedAt: string | null;
  fieldHistory: SnapshotFieldChange[];
  syncCount: number;
}

function isMissingTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = String(error.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

function isMeaningfulString(val: unknown): val is string {
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return lower !== "n/a" && lower !== "null" && lower !== "undefined" && trimmed !== "—";
}

function isMeaningfulValue(val: unknown): boolean {
  if (val === null || val === undefined) return false;
  if (typeof val === "string") return isMeaningfulString(val);
  if (typeof val === "number") return Number.isFinite(val);
  if (typeof val === "boolean") return true;
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === "object") return Object.keys(val as object).length > 0;
  return false;
}

function isPlaceholderExamString(val: unknown): boolean {
  if (typeof val !== "string") return val === null || val === undefined;
  return PLACEHOLDER_EXAM_VALUES.has(val.trim().toUpperCase());
}

function sanitizeImageValue(key: string, val: unknown): unknown {
  if (!IMAGE_KEYS.has(key)) return val;
  if (typeof val !== "string") return "";
  return normalizeIremboImageSrc(val);
}

function summarizeValueForHistory(key: string, val: unknown): string | number | boolean | null {
  if (val === null || val === undefined) return null;
  if (IMAGE_KEYS.has(key)) {
    return isMeaningfulString(val) ? "[image data]" : null;
  }
  if (typeof val === "boolean" || typeof val === "number") return val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed.length > 120 ? `${trimmed.slice(0, 117)}...` : trimmed;
  }
  if (Array.isArray(val)) return `${val.length} item(s)`;
  return "[object]";
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "string" && typeof b === "string") {
    return a.trim() === b.trim();
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function isProtectedDowngrade(key: string, prevVal: unknown, nextVal: unknown): boolean {
  // Never replace a full YYYY-MM-DD DOB with a bare 4-digit year
  if (key === "dateOfBirth" || key === "dob") {
    const prevStr = typeof prevVal === "string" ? prevVal.trim() : "";
    const nextStr = typeof nextVal === "string" ? nextVal.trim() : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(prevStr) && /^\d{4}$/.test(nextStr)) {
      return true;
    }
  }
  // Never replace a known gender with "Other"
  if (key === "gender" || key === "sex") {
    const prevStr = typeof prevVal === "string" ? prevVal.trim().toLowerCase() : "";
    const nextStr = typeof nextVal === "string" ? nextVal.trim().toLowerCase() : "";
    if ((prevStr === "male" || prevStr === "female") && nextStr === "other") {
      return true;
    }
  }
  // Never replace a specific nationality with default "Rwandan" if already set to something else
  if (key === "nationality") {
    const prevStr = typeof prevVal === "string" ? prevVal.trim() : "";
    const nextStr = typeof nextVal === "string" ? nextVal.trim() : "";
    if (isMeaningfulString(prevStr) && prevStr !== "Rwandan" && nextStr === "Rwandan") {
      return true;
    }
  }
  // Never flip hasOfficialRecord from true back to false
  if (key === "hasOfficialRecord" && prevVal === true && nextVal === false) {
    return true;
  }
  // Never downgrade embeddedBirthYear or lose a valid image
  if (IMAGE_KEYS.has(key) && isMeaningfulString(prevVal) && !isMeaningfulString(nextVal)) {
    return true;
  }
  return false;
}

function mergeRecordFields(
  prevObj: Record<string, any> | null | undefined,
  nextObj: Record<string, any> | null | undefined,
  scope: SnapshotFieldChange["scope"],
  source: string,
  now: string,
  ignoredKeys: Set<string> = new Set()
): {
  merged: Record<string, any>;
  changes: SnapshotFieldChange[];
  recovered: string[];
  dirty: boolean;
} {
  const prev = prevObj && typeof prevObj === "object" ? prevObj : {};
  const next = nextObj && typeof nextObj === "object" ? nextObj : {};
  const merged: Record<string, any> = { ...prev };
  const changes: SnapshotFieldChange[] = [];
  const recovered: string[] = [];
  let dirty = false;

  const allKeys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  for (const key of allKeys) {
    if (ignoredKeys.has(key)) continue;

    const prevVal = prev[key];
    const hasNextKey = Object.prototype.hasOwnProperty.call(next, key);
    const rawNextVal = hasNextKey ? sanitizeImageValue(key, next[key]) : undefined;
    const prevMeaningful = isMeaningfulValue(prevVal);
    const nextMeaningful = hasNextKey && isMeaningfulValue(rawNextVal);

    if (!nextMeaningful) {
      if (prevMeaningful) {
        recovered.push(`${scope}.${key}`);
      }
      continue;
    }

    if (prevMeaningful && isProtectedDowngrade(key, prevVal, rawNextVal)) {
      recovered.push(`${scope}.${key}`);
      continue;
    }

    const normalizedNext =
      typeof rawNextVal === "string" ? rawNextVal.trim() : rawNextVal;

    if (!prevMeaningful) {
      merged[key] = normalizedNext;
      dirty = true;
      changes.push({
        at: now,
        source,
        scope,
        field: key,
        action: "added",
        previous: null,
        next: summarizeValueForHistory(key, normalizedNext),
      });
    } else if (!valuesEqual(prevVal, normalizedNext)) {
      // Do not overwrite an existing non-empty fullName with a shorter single-word name
      if (key === "fullName" && typeof prevVal === "string" && typeof normalizedNext === "string") {
        const prevWords = prevVal.trim().split(/\s+/).length;
        const nextWords = normalizedNext.trim().split(/\s+/).length;
        if (prevWords > 1 && nextWords === 1 && prevVal.toLowerCase().includes(normalizedNext.toLowerCase())) {
          recovered.push(`${scope}.${key}`);
          continue;
        }
      }

      merged[key] = normalizedNext;
      dirty = true;
      changes.push({
        at: now,
        source,
        scope,
        field: key,
        action: "updated",
        previous: summarizeValueForHistory(key, prevVal),
        next: summarizeValueForHistory(key, normalizedNext),
      });
    }
  }

  return { merged, changes, recovered, dirty };
}

function unionStringArray(
  prevArr: unknown,
  nextArr: unknown
): { merged: string[]; added: string[]; dirty: boolean } {
  const seen = new Set<string>();
  const merged: string[] = [];
  const added: string[] = [];

  if (Array.isArray(prevArr)) {
    for (const item of prevArr) {
      const s = typeof item === "string" ? item.trim() : String(item || "").trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        merged.push(s);
      }
    }
  }

  if (Array.isArray(nextArr)) {
    for (const item of nextArr) {
      const s = typeof item === "string" ? item.trim() : String(item || "").trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        merged.push(s);
        added.push(s);
      }
    }
  }

  return { merged, added, dirty: added.length > 0 };
}

function unionCategoriesArray(
  prevArr: unknown,
  nextArr: unknown
): { merged: any[]; addedCount: number; dirty: boolean } {
  const keyOf = (item: any): string => {
    if (typeof item === "string" || typeof item === "number") return String(item).trim().toUpperCase();
    if (item && typeof item === "object") {
      return String(item.code || item.name || item.category || JSON.stringify(item)).trim().toUpperCase();
    }
    return "";
  };

  const merged: any[] = [];
  const seen = new Set<string>();

  if (Array.isArray(prevArr)) {
    for (const item of prevArr) {
      const k = keyOf(item);
      if (k && !seen.has(k)) {
        seen.add(k);
        merged.push(item);
      }
    }
  }

  let addedCount = 0;
  if (Array.isArray(nextArr)) {
    for (const item of nextArr) {
      const k = keyOf(item);
      if (k && !seen.has(k)) {
        seen.add(k);
        merged.push(item);
        addedCount += 1;
      }
    }
  }

  return { merged, addedCount, dirty: addedCount > 0 };
}

function isCompletedExamResult(res?: Partial<ExamResultDetails> | null): boolean {
  if (!res) return false;
  const status = String(res.status || "").trim().toUpperCase();
  const grade = String(res.grade || "").trim().toUpperCase();
  return (
    status === "COMPLETED" ||
    status === "PASSED" ||
    status === "FAILED" ||
    grade === "PASS" ||
    grade === "PASSED" ||
    grade === "FAIL" ||
    grade === "FAILED"
  );
}

function isFailedOrPendingExamResult(res?: Partial<ExamResultDetails> | null): boolean {
  if (!res) return true;
  const status = String(res.status || "").trim().toUpperCase();
  const grade = String(res.grade || "").trim().toUpperCase();
  return (
    status === "FETCH_FAILED" ||
    status === "PENDING_APPROVAL" ||
    status === "N/A" ||
    status === "" ||
    grade === "PENDING" ||
    grade === "N/A"
  );
}

function mergeExamResults(
  prevMap: Record<string, ExamResultDetails> | null | undefined,
  nextMap: Record<string, ExamResultDetails> | null | undefined,
  source: string,
  now: string
): {
  merged: Record<string, ExamResultDetails>;
  changes: SnapshotFieldChange[];
  recovered: string[];
  dirty: boolean;
} {
  const prev = prevMap && typeof prevMap === "object" ? prevMap : {};
  const next = nextMap && typeof nextMap === "object" ? nextMap : {};
  const merged: Record<string, ExamResultDetails> = { ...prev };
  const changes: SnapshotFieldChange[] = [];
  const recovered: string[] = [];
  let dirty = false;

  for (const [rawCode, incoming] of Object.entries(next)) {
    const code = rawCode.trim().toUpperCase();
    if (!code || !incoming || typeof incoming !== "object") continue;

    const existing = prev[code];
    if (!existing) {
      merged[code] = { ...incoming, registrationCode: code };
      dirty = true;
      changes.push({
        at: now,
        source,
        scope: "exam_results",
        field: code,
        action: "added",
        previous: null,
        next: `${incoming.examType || "Exam"}: ${incoming.grade || incoming.status || "RECORDED"}`,
      });
      continue;
    }

    const prevComplete = isCompletedExamResult(existing);
    const nextWeak = isFailedOrPendingExamResult(incoming);

    // Never overwrite a completed exam score/status with a failed/pending lookup
    if (prevComplete && nextWeak) {
      recovered.push(`exam_results.${code}`);
      continue;
    }

    const updated: Record<string, any> = { ...existing };
    let codeDirty = false;
    const compareKeys: Array<keyof ExamResultDetails> = [
      "status",
      "examType",
      "examTypeRaw",
      "isPractical",
      "isTheory",
      "licenseCategory",
      "examDate",
      "testCenter",
      "marksObtained",
      "totalMarks",
      "passMark",
      "passed",
      "grade",
      "candidateName",
      "nationalId",
    ];

    for (const key of compareKeys) {
      const prevVal = (existing as any)[key];
      const nextVal = (incoming as any)[key];

      if (typeof nextVal === "string" && isPlaceholderExamString(nextVal)) {
        if (typeof prevVal === "string" && !isPlaceholderExamString(prevVal)) {
          recovered.push(`exam_results.${code}.${String(key)}`);
        }
        continue;
      }

      if (nextVal === undefined || nextVal === null) continue;

      // Never downgrade an existing non-zero mark/passed flag when incoming result is weak
      if (nextWeak && (key === "marksObtained" || key === "passed")) {
        continue;
      }

      if (
        (key === "examType" || key === "examTypeRaw") &&
        typeof prevVal === "string" &&
        !isPlaceholderExamString(prevVal) &&
        typeof nextVal === "string" &&
        nextVal.toLowerCase().includes("retry needed")
      ) {
        continue;
      }

      if (!valuesEqual(prevVal, nextVal)) {
        const wasEmpty =
          prevVal === undefined ||
          prevVal === null ||
          (typeof prevVal === "string" && isPlaceholderExamString(prevVal));
        updated[key] = nextVal;
        codeDirty = true;
        changes.push({
          at: now,
          source,
          scope: "exam_results",
          field: `${code}.${String(key)}`,
          action: wasEmpty ? "added" : "updated",
          previous: summarizeValueForHistory(String(key), prevVal),
          next: summarizeValueForHistory(String(key), nextVal),
        });
      }
    }

    if (codeDirty) {
      merged[code] = updated as ExamResultDetails;
      dirty = true;
    }
  }

  for (const prevCode of Object.keys(prev)) {
    if (!Object.prototype.hasOwnProperty.call(next, prevCode)) {
      recovered.push(`exam_results.${prevCode}`);
    }
  }

  return { merged, changes, recovered, dirty };
}

export async function getIremboSnapshot(
  nationalId: string
): Promise<{ available: boolean; snapshot: SnapshotRow | null }> {
  const cleanId = String(nationalId || "").replace(/\D/g, "").slice(0, 16);
  if (cleanId.length !== 16) return { available: true, snapshot: null };

  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from(TABLE_NAME)
      .select("*")
      .eq("national_id", cleanId)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        return { available: false, snapshot: null };
      }
      console.warn("getIremboSnapshot warning:", error.message);
      return { available: false, snapshot: null };
    }

    return { available: true, snapshot: (data as SnapshotRow) || null };
  } catch (err) {
    console.warn("getIremboSnapshot exception:", err);
    return { available: false, snapshot: null };
  }
}

export async function mergeAndSaveIremboSnapshot(
  input: MergeSnapshotInput
): Promise<MergeSnapshotResult> {
  const cleanId = String(input.nationalId || "").replace(/\D/g, "").slice(0, 16);
  const now = new Date().toISOString();

  const emptyResult: MergeSnapshotResult = {
    available: false,
    saved: false,
    created: false,
    citizenProfile: input.citizenProfile ? { ...input.citizenProfile } : {},
    dlInfo: input.dlInfo || null,
    theoryExamInfo: input.theoryExamInfo || null,
    examCodes: {
      practical: input.examCodes?.practical || [],
      theory: input.examCodes?.theory || [],
    },
    examResults: input.examResults ? { ...input.examResults } : {},
    changedFields: [],
    recoveredFields: [],
    lastChangedAt: null,
    fieldHistory: [],
    syncCount: 1,
  };

  if (cleanId.length !== 16) return emptyResult;

  const { available, snapshot: existing } = await getIremboSnapshot(cleanId);
  if (!available) return emptyResult;

  const changedFields: SnapshotFieldChange[] = [];
  const recoveredFields: string[] = [];

  // 1. Merge citizen_profile field-by-field
  const citizenMerge = mergeRecordFields(
    existing?.citizen_profile as Record<string, any> | undefined,
    input.citizenProfile as Record<string, any> | undefined,
    "citizen",
    input.source,
    now
  );
  changedFields.push(...citizenMerge.changes);
  recoveredFields.push(...citizenMerge.recovered);

  const mergedCitizen = citizenMerge.merged as Partial<CitizenFullProfile>;
  if (
    mergedCitizen.firstName ||
    mergedCitizen.middleName ||
    mergedCitizen.lastName
  ) {
    const computedFull = [
      mergedCitizen.firstName,
      mergedCitizen.middleName,
      mergedCitizen.lastName,
    ]
      .filter((p) => isMeaningfulString(p))
      .join(" ")
      .trim();
    if (computedFull && computedFull !== mergedCitizen.fullName) {
      mergedCitizen.fullName = computedFull;
    }
  }

  // 2. Merge dl_info (document, license, categoriesAllowed)
  const prevDl = existing?.dl_info || null;
  const nextDl = input.dlInfo || null;
  let mergedDl: DLInfoAPIResponse | null = prevDl;
  let dlDirty = false;

  if (nextDl) {
    const dlDocMerge = mergeRecordFields(
      prevDl?.document as Record<string, any> | undefined,
      nextDl.document as Record<string, any> | undefined,
      "dl_document",
      input.source,
      now
    );
    const dlLicMerge = mergeRecordFields(
      prevDl?.license as Record<string, any> | undefined,
      nextDl.license as Record<string, any> | undefined,
      "dl_license",
      input.source,
      now
    );
    const dlCatsMerge = unionCategoriesArray(
      prevDl?.categoriesAllowed,
      nextDl.categoriesAllowed
    );

    changedFields.push(...dlDocMerge.changes, ...dlLicMerge.changes);
    recoveredFields.push(...dlDocMerge.recovered, ...dlLicMerge.recovered);

    if (dlCatsMerge.dirty) {
      changedFields.push({
        at: now,
        source: input.source,
        scope: "dl_categories",
        field: "categoriesAllowed",
        action: Array.isArray(prevDl?.categoriesAllowed) && prevDl!.categoriesAllowed.length > 0 ? "updated" : "added",
        previous: Array.isArray(prevDl?.categoriesAllowed) ? `${prevDl!.categoriesAllowed.length} category(ies)` : null,
        next: `${dlCatsMerge.merged.length} category(ies)`,
      });
    }

    dlDirty = !prevDl || dlDocMerge.dirty || dlLicMerge.dirty || dlCatsMerge.dirty;
    if (dlDirty) {
      mergedDl = {
        status: "success",
        ...(Object.keys(dlDocMerge.merged).length > 0 ? { document: dlDocMerge.merged as any } : {}),
        ...(Object.keys(dlLicMerge.merged).length > 0 ? { license: dlLicMerge.merged as any } : {}),
        categoriesAllowed: dlCatsMerge.merged,
        categoryCount: dlCatsMerge.merged.length,
      };
    }
  } else if (prevDl) {
    recoveredFields.push("dl_info");
  }

  // 3. Merge theory_exam_info (document, categoriesAllowed)
  const prevTheory = existing?.theory_exam_info || null;
  const nextTheory = input.theoryExamInfo || null;
  let mergedTheory: TheoryExamDLInfoAPIResponse | null = prevTheory;
  let theoryDirty = false;

  if (nextTheory) {
    const thDocMerge = mergeRecordFields(
      prevTheory?.document as Record<string, any> | undefined,
      nextTheory.document as Record<string, any> | undefined,
      "theory_document",
      input.source,
      now
    );
    const thCatsMerge = unionCategoriesArray(
      prevTheory?.categoriesAllowed,
      nextTheory.categoriesAllowed
    );

    changedFields.push(...thDocMerge.changes);
    recoveredFields.push(...thDocMerge.recovered);

    if (thCatsMerge.dirty) {
      changedFields.push({
        at: now,
        source: input.source,
        scope: "theory_categories",
        field: "categoriesAllowed",
        action: Array.isArray(prevTheory?.categoriesAllowed) && prevTheory!.categoriesAllowed.length > 0 ? "updated" : "added",
        previous: Array.isArray(prevTheory?.categoriesAllowed) ? `${prevTheory!.categoriesAllowed.length} category(ies)` : null,
        next: `${thCatsMerge.merged.length} category(ies)`,
      });
    }

    theoryDirty = !prevTheory || thDocMerge.dirty || thCatsMerge.dirty;
    if (theoryDirty) {
      mergedTheory = {
        status: "success",
        ...(Object.keys(thDocMerge.merged).length > 0 ? { document: thDocMerge.merged as any } : {}),
        categoriesAllowed: thCatsMerge.merged,
        hasCategories: thCatsMerge.merged.length > 0,
      };
    }
  } else if (prevTheory) {
    recoveredFields.push("theory_exam_info");
  }

  // 4. Union-merge exam_codes so previously seen codes are never dropped
  const prevCodes = existing?.exam_codes || { practical: [], theory: [] };
  const practicalMerge = unionStringArray(prevCodes.practical, input.examCodes?.practical);
  const theoryMerge = unionStringArray(prevCodes.theory, input.examCodes?.theory);
  const mergedExamCodes = {
    practical: practicalMerge.merged,
    theory: theoryMerge.merged,
  };
  const examCodesDirty = practicalMerge.dirty || theoryMerge.dirty;

  if (practicalMerge.added.length > 0) {
    changedFields.push({
      at: now,
      source: input.source,
      scope: "exam_codes",
      field: "practical",
      action: prevCodes.practical?.length ? "updated" : "added",
      previous: prevCodes.practical?.length ? `${prevCodes.practical.length} code(s)` : null,
      next: `+${practicalMerge.added.join(", ")}`,
    });
  }
  if (theoryMerge.added.length > 0) {
    changedFields.push({
      at: now,
      source: input.source,
      scope: "exam_codes",
      field: "theory",
      action: prevCodes.theory?.length ? "updated" : "added",
      previous: prevCodes.theory?.length ? `${prevCodes.theory.length} code(s)` : null,
      next: `+${theoryMerge.added.join(", ")}`,
    });
  }

  // 5. Merge exam_results per registration code (never downgrading completed results)
  const examResultsMerge = mergeExamResults(
    existing?.exam_results,
    input.examResults,
    input.source,
    now
  );
  changedFields.push(...examResultsMerge.changes);
  recoveredFields.push(...examResultsMerge.recovered);

  const hasAnyDataToStore =
    Object.keys(mergedCitizen).length > 0 ||
    Boolean(mergedDl) ||
    Boolean(mergedTheory) ||
    mergedExamCodes.practical.length > 0 ||
    mergedExamCodes.theory.length > 0 ||
    Object.keys(examResultsMerge.merged).length > 0;

  if (!existing && !hasAnyDataToStore) {
    return {
      ...emptyResult,
      available: true,
    };
  }

  const prevHistory = Array.isArray(existing?.field_history) ? existing!.field_history : [];
  const nextHistory =
    changedFields.length > 0
      ? [...changedFields, ...prevHistory].slice(0, MAX_HISTORY_ENTRIES)
      : prevHistory;

  const supabase = createAdminClient();
  const nextSyncCount = (existing?.sync_count || 0) + 1;
  const nextLastChangedAt =
    changedFields.length > 0 ? now : existing?.last_changed_at || null;

  try {
    if (!existing) {
      const insertPayload: Record<string, any> = {
        national_id: cleanId,
        citizen_profile: mergedCitizen,
        dl_info: mergedDl,
        theory_exam_info: mergedTheory,
        exam_codes: mergedExamCodes,
        exam_results: examResultsMerge.merged,
        field_history: nextHistory,
        last_diagnostics: input.diagnostics || null,
        sync_count: 1,
        first_synced_at: now,
        last_synced_at: now,
        last_changed_at: changedFields.length > 0 ? now : null,
        updated_at: now,
      };

      const { error } = await supabase.from(TABLE_NAME).insert(insertPayload);
      if (error) {
        if (isMissingTableError(error)) {
          return {
            ...emptyResult,
            available: false,
            citizenProfile: mergedCitizen,
            dlInfo: mergedDl,
            theoryExamInfo: mergedTheory,
            examCodes: mergedExamCodes,
            examResults: examResultsMerge.merged,
          };
        }
        console.warn("mergeAndSaveIremboSnapshot insert warning:", error.message);
        return {
          available: true,
          saved: false,
          created: false,
          citizenProfile: mergedCitizen,
          dlInfo: mergedDl,
          theoryExamInfo: mergedTheory,
          examCodes: mergedExamCodes,
          examResults: examResultsMerge.merged,
          changedFields,
          recoveredFields,
          lastChangedAt: nextLastChangedAt,
          fieldHistory: nextHistory,
          syncCount: 1,
        };
      }

      return {
        available: true,
        saved: true,
        created: true,
        citizenProfile: mergedCitizen,
        dlInfo: mergedDl,
        theoryExamInfo: mergedTheory,
        examCodes: mergedExamCodes,
        examResults: examResultsMerge.merged,
        changedFields,
        recoveredFields,
        lastChangedAt: changedFields.length > 0 ? now : null,
        fieldHistory: nextHistory,
        syncCount: 1,
      };
    }

    // Incremental update: send ONLY columns whose data actually changed or was added
    const patch: Record<string, any> = {
      sync_count: nextSyncCount,
      last_synced_at: now,
      updated_at: now,
    };
    if (input.diagnostics) {
      patch.last_diagnostics = input.diagnostics;
    }
    if (citizenMerge.dirty) {
      patch.citizen_profile = mergedCitizen;
    }
    if (dlDirty) {
      patch.dl_info = mergedDl;
    }
    if (theoryDirty) {
      patch.theory_exam_info = mergedTheory;
    }
    if (examCodesDirty) {
      patch.exam_codes = mergedExamCodes;
    }
    if (examResultsMerge.dirty) {
      patch.exam_results = examResultsMerge.merged;
    }
    if (changedFields.length > 0) {
      patch.field_history = nextHistory;
      patch.last_changed_at = now;
    }

    const { error } = await supabase
      .from(TABLE_NAME)
      .update(patch)
      .eq("national_id", cleanId);

    if (error) {
      console.warn("mergeAndSaveIremboSnapshot update warning:", error.message);
      return {
        available: true,
        saved: false,
        created: false,
        citizenProfile: mergedCitizen,
        dlInfo: mergedDl,
        theoryExamInfo: mergedTheory,
        examCodes: mergedExamCodes,
        examResults: examResultsMerge.merged,
        changedFields,
        recoveredFields,
        lastChangedAt: nextLastChangedAt,
        fieldHistory: nextHistory,
        syncCount: nextSyncCount,
      };
    }

    return {
      available: true,
      saved: true,
      created: false,
      citizenProfile: mergedCitizen,
      dlInfo: mergedDl,
      theoryExamInfo: mergedTheory,
      examCodes: mergedExamCodes,
      examResults: examResultsMerge.merged,
      changedFields,
      recoveredFields,
      lastChangedAt: nextLastChangedAt,
      fieldHistory: nextHistory,
      syncCount: nextSyncCount,
    };
  } catch (err) {
    console.warn("mergeAndSaveIremboSnapshot exception:", err);
    return {
      available: true,
      saved: false,
      created: false,
      citizenProfile: mergedCitizen,
      dlInfo: mergedDl,
      theoryExamInfo: mergedTheory,
      examCodes: mergedExamCodes,
      examResults: examResultsMerge.merged,
      changedFields,
      recoveredFields,
      lastChangedAt: nextLastChangedAt,
      fieldHistory: nextHistory,
      syncCount: nextSyncCount,
    };
  }
}
