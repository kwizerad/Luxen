import type {
  ExamResultDetails,
  DLInfoResponse,
  TheoryExamDLInfoResponse,
  DocumentInfo,
  LicenseInfo,
  TheoryExamDocumentInfo,
} from "./types";
import { getCachedResult, setCachedResult } from "./cache";

export const IREMBO_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9,rw;q=0.8",
  Origin: "https://irembo.gov.rw",
  Referer:
    "https://irembo.gov.rw/user/citizen/service/rnp/registration_for_driving_license_test_supplementary",
  "x-irembo-service-code":
    "REGISTRATION_FOR_DRIVING_LICENSE_TEST_SUPPLEMENTARY",
  Servicecode: "CHECK_EXAM_RESULT",
  "X-Requested-With": "XMLHttpRequest",
  nls: "Kinyarwanda",
  rpk: "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCjEaaCYCJ31M/7sVj8/HKeK2bBiiq9hZrWgA2DHbdsgdc9bOpA7mtufZsCW6JmNOp+GswSMGvQGm5HIApjeR9WPmf1NryVzQ2bEo0dGK3IgLqL/MvC7Svp8hEOajXo9QHlF7gjGPX3Jpo4Aywlxuzg2AYpPF21CuT4e85sYOW9vwIDAQAB",
  "Sec-Ch-Ua":
    '"Not=A?Brand";v="99", "Google Chrome";v="131", "Chromium";v="131"',
  "Sec-Ch-Ua-Mobile": "?0",
  "Sec-Ch-Ua-Platform": '"Windows"',
  "Sec-Fetch-Dest": "empty",
  "Sec-Fetch-Mode": "cors",
  "Sec-Fetch-Site": "same-origin",
};

const IREMBO_BASE = "https://irembo.gov.rw/irembo/rest/public/police/v2";
const REGISTRATION_CODE_URL = `${IREMBO_BASE}/request/exam/registration/registration-code`;
const APPLICANT_CODE_URL = `${IREMBO_BASE}/request/applicant-dl-registration-code`;
const DL_INFO_URL = `${IREMBO_BASE}/request/get-dl-by-national-id`;
const THEORY_EXAM_DL_INFO_URL = `${IREMBO_BASE}/request/theory-exam/get-dl-by-national-id`;

const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const RASTER_DATA_URI_RE = /^data:image\/(jpeg|jpg|png|gif|webp|bmp|avif);base64,/i;

function sanitizeHeaderValue(value: string): string {
  return String(value || "").replace(/[\r\n]+/g, "").trim();
}

function cleanStr(val?: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val).trim();
  return s && s !== "N/A" && s.toLowerCase() !== "null" ? s : "";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUSES.has(status);
}

async function fetchWithRetry(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 15000,
  maxAttempts = 3
): Promise<Response> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await fetch(url, {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.ok || !isRetryableStatus(response.status) || attempt === maxAttempts - 1) {
        return response;
      }

      const retryAfterHeader = response.headers.get("retry-after");
      const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
      const waitMs =
        !isNaN(retryAfterSec) && retryAfterSec > 0 && retryAfterSec <= 5
          ? retryAfterSec * 1000
          : 400 * (attempt + 1) + Math.floor(Math.random() * 200);
      await delay(waitMs);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt === maxAttempts - 1) {
        throw lastError;
      }
      await delay(400 * (attempt + 1) + Math.floor(Math.random() * 200));
    }
  }

  throw lastError || new Error("Upstream Irembo request failed");
}

export async function runInBatches<T, R>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  const safeBatch = Math.max(1, batchSize);
  for (let i = 0; i < items.length; i += safeBatch) {
    const chunk = items.slice(i, i + safeBatch);
    const chunkResults = await Promise.all(chunk.map(worker));
    results.push(...chunkResults);
  }
  return results;
}

export function normalizeGender(raw?: string | null): string {
  const val = cleanStr(raw).toLowerCase();
  if (!val) return "";
  if (val === "male" || val === "m" || val === "gabo" || val === "boy") return "Male";
  if (val === "female" || val === "f" || val === "gore" || val === "girl") return "Female";
  return cleanStr(raw);
}

export function normalizeNationality(raw?: string | null): string {
  const val = cleanStr(raw);
  if (!val) return "";
  if (val.toUpperCase() === "RW" || val.toUpperCase() === "RWA") return "Rwandan";
  return val;
}

export function extractRegistrationCodes(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as Record<string, any>;
  const data = root.data;

  let rawList: unknown[] = [];
  if (Array.isArray(data?.registrationCodes)) {
    rawList = data.registrationCodes;
  } else if (Array.isArray(data?.codes)) {
    rawList = data.codes;
  } else if (Array.isArray(data?.examCodes)) {
    rawList = data.examCodes;
  } else if (Array.isArray(data)) {
    rawList = data;
  } else if (Array.isArray(root.registrationCodes)) {
    rawList = root.registrationCodes;
  }

  const seen = new Set<string>();
  const codes: string[] = [];
  for (const item of rawList) {
    let codeStr = "";
    if (typeof item === "string" || typeof item === "number") {
      codeStr = String(item);
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, any>;
      codeStr = String(obj.registrationCode || obj.code || obj.examCode || "");
    }
    const cleaned = codeStr.trim().toUpperCase().replace(/\s+/g, "");
    if (cleaned && /^[A-Z0-9_-]{4,40}$/.test(cleaned) && !seen.has(cleaned)) {
      seen.add(cleaned);
      codes.push(cleaned);
    }
  }
  return codes;
}

export function formatExamDate(dateStr: string): string {
  if (!dateStr) return "N/A";

  const cleaned = String(dateStr).trim().replace("T", " ").replace(/\.\d+Z?$/, "");
  const formats: { pattern: RegExp; parts: number }[] = [
    { pattern: /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::\d{2})?$/, parts: 5 },
    { pattern: /^(\d{4})-(\d{2})-(\d{2})$/, parts: 3 },
  ];

  for (const fmt of formats) {
    const match = cleaned.match(fmt.pattern);
    if (match) {
      const [, year, month, day, hour, minute] = match;
      const monthIdx = parseInt(month, 10) - 1;
      const months = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December",
      ];
      const monthName = months[monthIdx];
      if (!monthName) return dateStr;

      if (fmt.parts === 5) {
        let h = parseInt(hour, 10);
        const ampm = h >= 12 ? "PM" : "AM";
        h = h % 12 || 12;
        return `${monthName} ${parseInt(day, 10)}, ${year} at ${h}:${minute} ${ampm}`;
      }
      return `${monthName} ${parseInt(day, 10)}, ${year}`;
    }
  }

  return dateStr;
}

interface ExamCenter {
  name?: string;
  locationName?: string;
}

export function formatTestCenter(examCenters?: ExamCenter[]): string {
  if (!examCenters || examCenters.length === 0) return "N/A";

  const center = examCenters[0];
  const centerName = center.name || "";
  const locationName = center.locationName || "";

  if (centerName && locationName) {
    return `${centerName} (${locationName})`;
  }
  return centerName || locationName || "N/A";
}

export function isLikelyPracticalCode(code: string): boolean {
  const trimmed = (code || "").trim().toUpperCase();
  if (!trimmed) return false;
  // Irembo registration code format: [3-letter Center][2-digit Type][Date/Seq]
  // e.g. MUS0125082507071 -> Type "01" = PRACTICAL
  // e.g. NYG0211122413018 -> Type "02" = THEORY
  const typeMatch = trimmed.match(/^[A-Z]{3}(\d{2})/);
  if (typeMatch) {
    if (typeMatch[1] === "01") return true;
    if (typeMatch[1] === "02") return false;
  }
  // Legacy numeric or category-suffixed codes (e.g. "0050125951635B15")
  if (/^\d+[A-Z]+\d*$/.test(trimmed)) {
    return true;
  }
  return false;
}

function createDefaultDetails(code: string): ExamResultDetails {
  const likelyPractical = isLikelyPracticalCode(code);
  return {
    registrationCode: code,
    status: "N/A",
    examType: likelyPractical ? "Practical" : "Theory",
    examTypeRaw: likelyPractical ? "PRACTICAL" : "THEORY",
    isPractical: likelyPractical,
    isTheory: !likelyPractical,
    licenseCategory: "N/A",
    examDate: "N/A",
    testCenter: "N/A",
    marksObtained: 0,
    totalMarks: 20,
    passMark: likelyPractical ? 20 : 12,
    passed: false,
    grade: "N/A",
    candidateName: "N/A",
    nationalId: "N/A",
  };
}

export interface CodeDetailFetchOutcome {
  details: ExamResultDetails;
  fetched: boolean;
  hasRegistration: boolean;
  responseCode?: string;
  message?: string;
  candidate?: Record<string, any> | null;
  document?: Record<string, any> | null;
  license?: Record<string, any> | null;
  error?: string;
  fromCache?: boolean;
}

export async function fetchCodeDetailsDetailed(
  code: string
): Promise<CodeDetailFetchOutcome> {
  const cleanCode = sanitizeHeaderValue(code).toUpperCase();
  const headers: Record<string, string> = {
    ...IREMBO_HEADERS,
    Registrationcode: cleanCode,
  };

  const details = createDefaultDetails(cleanCode);

  try {
    const response = await fetchWithRetry(REGISTRATION_CODE_URL, headers, 15000, 3);

    if (!response.ok) {
      const cached = getCachedResult(cleanCode);
      if (cached) {
        return { details: cached, fetched: true, hasRegistration: true, fromCache: true };
      }
      return {
        details,
        fetched: false,
        hasRegistration: false,
        error: `HTTP ${response.status}`,
      };
    }

    const detailData = await response.json();
    const reg = detailData?.data?.dlExamRegistration || detailData?.data?.examRegistration;

    if (reg) {
      const schedule = reg.dlExamSchedule || reg.examSchedule || {};
      const exam = reg.dlExamination || reg.examination || {};
      const candidate = reg.dlExamCandidate || reg.candidate || {};

      const rawType = String(schedule.examType || reg.examType || "").trim().toUpperCase();
      const isPractical =
        rawType === "PRACTICAL"
          ? true
          : rawType === "THEORY"
          ? false
          : isLikelyPracticalCode(cleanCode);
      const isTheory = !isPractical;

      const totalMark =
        typeof exam.totalMark === "number" && exam.totalMark > 0 ? exam.totalMark : 20;
      const passMark =
        typeof exam.passMark === "number" && exam.passMark > 0
          ? exam.passMark
          : isPractical
          ? 20
          : 12;
      const rawMark = exam.gainedMark ?? exam.marks ?? exam.score;
      const gainedMark = typeof rawMark === "number" ? rawMark : Number(rawMark) || 0;
      const rawGrade = cleanStr(exam.grade).toUpperCase();
      const passed =
        rawGrade === "PASS" ||
        rawGrade === "PASSED" ||
        (passMark > 0 && rawMark !== undefined && rawMark !== null && gainedMark >= passMark);

      const firstName = cleanStr(candidate.firstName);
      const middleName = cleanStr(candidate.middleName);
      const lastName = cleanStr(candidate.lastName);
      const fullCandidateName =
        [firstName, middleName, lastName].filter(Boolean).join(" ").trim() ||
        cleanStr(candidate.names || candidate.fullName) ||
        "N/A";

      details.status = cleanStr(reg.status) || "COMPLETED";
      details.examType = isPractical ? "Practical" : "Theory";
      details.examTypeRaw = rawType || (isPractical ? "PRACTICAL" : "THEORY");
      details.isPractical = isPractical;
      details.isTheory = isTheory;
      details.licenseCategory =
        cleanStr(schedule.licenseCategoryName || schedule.categoryName || reg.licenseCategory) ||
        "N/A";
      details.examDate = formatExamDate(
        schedule.examStartDate || schedule.examEndDate || reg.examDate || ""
      );
      details.testCenter = formatTestCenter(schedule.examCenters) || cleanStr(reg.testCenter) || "N/A";
      details.marksObtained = gainedMark;
      details.totalMarks = totalMark;
      details.passMark = passMark;
      details.passed = passed;
      details.grade =
        rawGrade ||
        (rawMark !== undefined && rawMark !== null ? (passed ? "PASS" : "FAIL") : "PENDING");
      details.candidateName = fullCandidateName;
      details.nationalId = cleanStr(candidate.nid || candidate.nationalId) || "N/A";

      setCachedResult(cleanCode, details);
      return {
        details,
        fetched: true,
        hasRegistration: true,
        responseCode: cleanStr(detailData?.responseCode) || undefined,
        message: cleanStr(detailData?.message) || undefined,
        candidate,
        document: detailData?.data?.document || reg?.document || null,
        license: detailData?.data?.license || reg?.license || null,
      };
    }

    // Valid HTTP response, but no nested dlExamRegistration object (check if doc/license/candidate still present)
    const fallbackDoc = detailData?.data?.document || null;
    const fallbackLic = detailData?.data?.license || null;
    const likelyPractical = isLikelyPracticalCode(cleanCode);
    details.status = "PENDING_APPROVAL";
    details.examType = likelyPractical ? "Practical (Registered)" : "Theory (Registered)";
    details.examTypeRaw = "PENDING";
    details.isPractical = likelyPractical;
    details.isTheory = !likelyPractical;
    details.passMark = likelyPractical ? 20 : 12;
    details.examDate = "Scheduled";
    details.testCenter = "RNP Examination Center";
    details.grade = "PENDING";
    details.licenseCategory = "—";

    return {
      details,
      fetched: true,
      hasRegistration: false,
      responseCode: cleanStr(detailData?.responseCode) || undefined,
      message: cleanStr(detailData?.message) || undefined,
      document: fallbackDoc,
      license: fallbackLic,
    };
  } catch (err) {
    const cached = getCachedResult(cleanCode);
    if (cached) {
      return { details: cached, fetched: true, hasRegistration: true, fromCache: true };
    }
    return {
      details,
      fetched: false,
      hasRegistration: false,
      error: err instanceof Error ? err.message : "Request failed",
    };
  }
}

export async function fetchCodeDetails(code: string): Promise<ExamResultDetails> {
  const outcome = await fetchCodeDetailsDetailed(code);
  return outcome.details;
}

export async function fetchRegistrationCodes(
  nationalId: string
): Promise<Response> {
  const cleanId = sanitizeHeaderValue(nationalId).replace(/\D/g, "");
  const headers: Record<string, string> = {
    ...IREMBO_HEADERS,
    Nationalid: cleanId,
  };

  return fetchWithRetry(APPLICANT_CODE_URL, headers, 15000, 3);
}

export async function fetchMarksByCode(
  registrationCode: string
): Promise<Response> {
  const cleanCode = sanitizeHeaderValue(registrationCode).toUpperCase();
  const headers: Record<string, string> = {
    ...IREMBO_HEADERS,
    Registrationcode: cleanCode,
  };

  return fetchWithRetry(REGISTRATION_CODE_URL, headers, 15000, 3);
}

export function parseVehicleClass(vehicleClass: string): string[] {
  if (!vehicleClass) return [];
  return vehicleClass
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
}

export function normalizeIremboImageSrc(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed === "N/A" || trimmed.toLowerCase() === "null") return "";

  const lower = trimmed.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("vbscript:") || lower.startsWith("data:image/svg")) {
    return "";
  }
  if (RASTER_DATA_URI_RE.test(trimmed)) {
    return trimmed.replace(/\s+/g, "");
  }
  if (trimmed.startsWith("data:")) {
    return "";
  }
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  if (trimmed.startsWith("//")) {
    return "";
  }

  const compact = trimmed.replace(/\s+/g, "");
  if (compact.startsWith("/9j/")) {
    return `data:image/jpeg;base64,${compact}`;
  }
  if (trimmed.startsWith("/")) {
    return trimmed;
  }
  if (compact.startsWith("iVBOR")) {
    return `data:image/png;base64,${compact}`;
  }
  if (compact.startsWith("R0lGOD")) {
    return `data:image/gif;base64,${compact}`;
  }
  if (compact.startsWith("UklGR")) {
    return `data:image/webp;base64,${compact}`;
  }
  // Only wrap as base64 JPEG if it actually looks like base64 content
  if (compact.length >= 32 && /^[A-Za-z0-9+/=_-]+$/.test(compact)) {
    return `data:image/jpeg;base64,${compact}`;
  }
  return "";
}

export async function fetchDLInfoByNationalId(
  nationalId: string
): Promise<DLInfoResponse> {
  const cleanId = sanitizeHeaderValue(nationalId).replace(/\D/g, "");
  const headers: Record<string, string> = {
    ...IREMBO_HEADERS,
    Nationalid: cleanId,
  };

  const response = await fetchWithRetry(DL_INFO_URL, headers, 15000, 3);
  if (!response.ok) {
    throw new Error(`DL info request failed with status ${response.status}`);
  }
  const data = await response.json();
  return data as DLInfoResponse;
}

export async function fetchTheoryExamDLInfo(
  nationalId: string
): Promise<TheoryExamDLInfoResponse> {
  const cleanId = sanitizeHeaderValue(nationalId).replace(/\D/g, "");
  const headers: Record<string, string> = {
    ...IREMBO_HEADERS,
    Nationalid: cleanId,
  };

  const response = await fetchWithRetry(THEORY_EXAM_DL_INFO_URL, headers, 15000, 3);
  if (!response.ok) {
    throw new Error(`Theory exam DL info request failed with status ${response.status}`);
  }
  const data = await response.json();
  return data as TheoryExamDLInfoResponse;
}

export interface CitizenFullProfile {
  nationalId: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  fullName: string;
  dateOfBirth: string;
  embeddedBirthYear?: string;
  gender: string;
  photoUrl: string;
  signatureUrl?: string;
  nationality: string;
  hasOfficialRecord: boolean;
  fatherNames?: string;
  motherNames?: string;
  placeOfBirth?: string;
  placeOfIssue?: string;
  civilStatus?: string;
  spouse?: string | null;
  province?: string;
  district?: string;
  sector?: string;
  cell?: string;
  village?: string;
  villageId?: string;
  licenseNumber?: string;
  vehicleClass?: string;
  licenseStatus?: string;
  dateOfIssue?: string;
  dateOfExpiry?: string;
  applicationNumber?: string;
  documentType?: string;
  issueNumber?: string;
  timeSubmitted?: string | null;
}

export function createBaseCitizenProfile(nationalId: string): CitizenFullProfile {
  const cleanId = (nationalId || "").trim().replace(/\D/g, "");
  const profile: CitizenFullProfile = {
    nationalId: cleanId,
    firstName: "",
    lastName: "",
    middleName: "",
    fullName: "",
    dateOfBirth: "",
    gender: "Other",
    photoUrl: "",
    signatureUrl: "",
    nationality: "Rwandan",
    hasOfficialRecord: false,
  };

  // Decode Rwandan National ID embedded data:
  // Format: 1 YYYY G NNNNNNN C (e.g. 1 2005 8 00491500 2 5)
  // Digits 2-5 = Birth Year, Digit 6 = Gender (8: Male, 7: Female)
  if (cleanId.length === 16) {
    const yearStr = cleanId.substring(1, 5);
    const genderDigit = cleanId.substring(5, 6);
    const yearNum = Number(yearStr);
    const maxYear = new Date().getFullYear();
    if (!isNaN(yearNum) && yearNum >= 1900 && yearNum <= maxYear) {
      profile.embeddedBirthYear = yearStr;
    }
    if (genderDigit === "8") profile.gender = "Male";
    else if (genderDigit === "7") profile.gender = "Female";
  }

  return profile;
}

function splitCombinedName(rawName?: string | null): { firstName: string; lastName: string } {
  const cleaned = cleanStr(rawName);
  if (!cleaned) return { firstName: "", lastName: "" };
  const parts = cleaned.split(/\s+/);
  return {
    firstName: parts[0] || "",
    lastName: parts.slice(1).join(" ") || "",
  };
}

function applyDocumentToProfile(
  profile: CitizenFullProfile,
  doc?: (Partial<DocumentInfo> & Partial<Omit<TheoryExamDocumentInfo, "id" | "issueNumber" | "dateOfIssue" | "dateOfExpiry" | "placeOfIssue" | "timeSubmitted">>) | null
): boolean {
  if (!doc || typeof doc !== "object") return false;
  let applied = false;

  const setIfEmpty = <K extends keyof CitizenFullProfile>(
    key: K,
    value: unknown
  ) => {
    const s = cleanStr(value);
    if (!s) return;
    const current = cleanStr(profile[key]);
    if (!current) {
      (profile as any)[key] = s;
      applied = true;
    }
  };

  setIfEmpty("firstName", doc.firstName);
  setIfEmpty("lastName", doc.lastName);
  if (!cleanStr(profile.firstName) && !cleanStr(profile.lastName) && doc.names) {
    const split = splitCombinedName(doc.names);
    if (split.firstName) {
      profile.firstName = split.firstName;
      applied = true;
    }
    if (split.lastName) {
      profile.lastName = split.lastName;
      applied = true;
    }
  }

  const dob = cleanStr(doc.dateOfBirth);
  if (dob) {
    const currentDob = cleanStr(profile.dateOfBirth);
    // Prefer full YYYY-MM-DD date over a bare 4-digit year
    if (!currentDob || (/^\d{4}$/.test(currentDob) && dob.length > 4)) {
      profile.dateOfBirth = dob;
      applied = true;
    }
  }

  const gender = normalizeGender(doc.sex);
  if (gender && (!profile.gender || profile.gender === "Other")) {
    profile.gender = gender;
    applied = true;
  }

  const nationality = normalizeNationality(doc.nationality);
  if (nationality && (!cleanStr(profile.nationality) || profile.nationality === "Rwandan")) {
    profile.nationality = nationality;
    applied = true;
  }

  setIfEmpty("civilStatus", doc.civilStatus);
  setIfEmpty("spouse", doc.spouse);
  setIfEmpty("fatherNames", doc.fatherNames);
  setIfEmpty("motherNames", doc.motherNames);
  setIfEmpty("placeOfBirth", doc.placeOfBirth);
  setIfEmpty("placeOfIssue", doc.placeOfIssue);
  setIfEmpty("dateOfIssue", doc.dateOfIssue);
  setIfEmpty("dateOfExpiry", doc.dateOfExpiry);
  setIfEmpty("province", doc.province);
  setIfEmpty("district", doc.district);
  setIfEmpty("sector", doc.sector);
  setIfEmpty("cell", doc.cell);
  setIfEmpty("village", doc.village);
  setIfEmpty("villageId", doc.villageId);
  setIfEmpty("applicationNumber", doc.applicationNumber);
  setIfEmpty("documentType", doc.documentType);
  setIfEmpty("issueNumber", doc.issueNumber != null ? String(doc.issueNumber) : "");
  setIfEmpty("timeSubmitted", doc.timeSubmitted);

  if (!cleanStr(profile.photoUrl) && doc.photo) {
    const photo = normalizeIremboImageSrc(doc.photo);
    if (photo) {
      profile.photoUrl = photo;
      applied = true;
    }
  }
  if (!cleanStr(profile.signatureUrl) && doc.signature) {
    const sig = normalizeIremboImageSrc(doc.signature);
    if (sig) {
      profile.signatureUrl = sig;
      applied = true;
    }
  }

  if (applied) profile.hasOfficialRecord = true;
  return applied;
}

function applyLicenseToProfile(
  profile: CitizenFullProfile,
  lic?: Partial<LicenseInfo> | null
): boolean {
  if (!lic || typeof lic !== "object") return false;
  let applied = false;

  const setIfEmpty = <K extends keyof CitizenFullProfile>(
    key: K,
    value: unknown
  ) => {
    const s = cleanStr(value);
    if (!s) return;
    if (!cleanStr(profile[key])) {
      (profile as any)[key] = s;
      applied = true;
    }
  };

  setIfEmpty("firstName", lic.firstName);
  setIfEmpty("lastName", lic.lastName);
  const dob = cleanStr(lic.dob);
  if (dob) {
    const currentDob = cleanStr(profile.dateOfBirth);
    if (!currentDob || (/^\d{4}$/.test(currentDob) && dob.length > 4)) {
      profile.dateOfBirth = dob;
      applied = true;
    }
  }
  const gender = normalizeGender(lic.sex);
  if (gender && (!profile.gender || profile.gender === "Other")) {
    profile.gender = gender;
    applied = true;
  }
  const nationality = normalizeNationality(lic.nationality);
  if (nationality && (!cleanStr(profile.nationality) || profile.nationality === "Rwandan")) {
    profile.nationality = nationality;
    applied = true;
  }
  setIfEmpty("civilStatus", lic.civilStatus);
  setIfEmpty("placeOfBirth", lic.placeOfBirth);
  setIfEmpty("placeOfIssue", lic.placeOfIssue);
  setIfEmpty("province", lic.province);
  setIfEmpty("district", lic.district);
  setIfEmpty("sector", lic.sector);
  setIfEmpty("village", lic.village);
  setIfEmpty("applicationNumber", lic.applicationNumber);
  setIfEmpty("documentType", lic.documentType);
  setIfEmpty("issueNumber", lic.issueNumber != null ? String(lic.issueNumber) : "");
  setIfEmpty("dateOfIssue", lic.dateOfIssue);
  setIfEmpty("dateOfExpiry", lic.expiryDate);

  if (cleanStr(lic.licenseNumber)) {
    profile.licenseNumber = cleanStr(lic.licenseNumber);
    applied = true;
  }
  if (cleanStr(lic.vehicleClass)) {
    profile.vehicleClass = cleanStr(lic.vehicleClass);
    applied = true;
  }
  if (cleanStr(lic.status)) {
    profile.licenseStatus = cleanStr(lic.status);
    applied = true;
  }

  if (applied) profile.hasOfficialRecord = true;
  return applied;
}

export function applyCandidateToProfile(
  profile: CitizenFullProfile,
  cand?: Record<string, any> | null,
  extraDoc?: Record<string, any> | null,
  extraLic?: Record<string, any> | null
): boolean {
  let applied = false;

  if (extraDoc && applyDocumentToProfile(profile, extraDoc)) {
    applied = true;
  }
  if (extraLic && applyLicenseToProfile(profile, extraLic)) {
    applied = true;
  }

  if (cand && typeof cand === "object") {
    // Also copy any standard NIDA document fields (photo, signature, parents, address, etc.) if present on candidate
    if (applyDocumentToProfile(profile, cand)) {
      applied = true;
    }

    const first = cleanStr(cand.firstName);
    const middle = cleanStr(cand.middleName);
    const last = cleanStr(cand.lastName);
    if (first && !cleanStr(profile.firstName)) {
      profile.firstName = first;
      applied = true;
    }
    if (middle && !cleanStr(profile.middleName)) {
      profile.middleName = middle;
      applied = true;
    }
    if (last && !cleanStr(profile.lastName)) {
      profile.lastName = last;
      applied = true;
    }
    if (!cleanStr(profile.firstName) && !cleanStr(profile.lastName) && (cand.names || cand.fullName)) {
      const split = splitCombinedName(cand.names || cand.fullName);
      if (split.firstName) {
        profile.firstName = split.firstName;
        applied = true;
      }
      if (split.lastName) {
        profile.lastName = split.lastName;
        applied = true;
      }
    }
    const dob = cleanStr(cand.dob || cand.dateOfBirth);
    if (dob && (!cleanStr(profile.dateOfBirth) || (/^\d{4}$/.test(cleanStr(profile.dateOfBirth)) && dob.length > 4))) {
      profile.dateOfBirth = dob;
      applied = true;
    }
    const gender = normalizeGender(cand.sex || cand.gender);
    if (gender && (!profile.gender || profile.gender === "Other")) {
      profile.gender = gender;
      applied = true;
    }
  }

  if (applied) profile.hasOfficialRecord = true;
  return applied;
}

export function mergeCitizenFromIremboPayload(
  profile: CitizenFullProfile,
  rawDl?: Partial<DLInfoResponse> | null,
  rawTheory?: Partial<TheoryExamDLInfoResponse> | null
): { hasDocument: boolean; hasLicense: boolean } {
  let hasDocument = false;
  let hasLicense = false;

  // Read data.document / data.license even if upstream returned status: false alongside partial data
  if (rawDl?.data) {
    if (rawDl.data.document && applyDocumentToProfile(profile, rawDl.data.document)) {
      hasDocument = true;
    }
    if (rawDl.data.license && applyLicenseToProfile(profile, rawDl.data.license)) {
      hasLicense = true;
    }
  }

  if (rawTheory?.data?.document && applyDocumentToProfile(profile, rawTheory.data.document)) {
    hasDocument = true;
  }

  profile.fullName = [profile.firstName, profile.middleName, profile.lastName]
    .map((s) => cleanStr(s))
    .filter(Boolean)
    .join(" ");

  return { hasDocument, hasLicense };
}

/**
 * Hydrate any missing fields on a CitizenFullProfile from saved Supabase rows
 * (national_id_records and optional user_profiles) without overwriting live values,
 * except when replacing a bare 4-digit year with a full YYYY-MM-DD birthdate.
 */
export function hydrateCitizenFromSavedRecord(
  profile: CitizenFullProfile,
  existingDbRecord?: Record<string, any> | null,
  matchedUserProfile?: Record<string, any> | null
): boolean {
  if (!existingDbRecord && !matchedUserProfile) return false;

  const cachedInfo =
    existingDbRecord?.citizen_info && typeof existingDbRecord.citizen_info === "object"
      ? (existingDbRecord.citizen_info as Record<string, any>)
      : {};

  let restored = false;

  const pickSaved = (...candidates: unknown[]) => {
    for (const c of candidates) {
      const val = cleanStr(c);
      if (val) return val;
    }
    return "";
  };

  const hydrateField = (field: keyof CitizenFullProfile, ...candidates: unknown[]) => {
    const current = cleanStr(profile[field]);
    const val = pickSaved(...candidates);
    if (!val) return;
    if (field === "dateOfBirth" && /^\d{4}$/.test(current) && val.length > 4) {
      (profile as any)[field] = val;
      restored = true;
      return;
    }
    if (!current) {
      (profile as any)[field] = val;
      restored = true;
    }
  };

  hydrateField("firstName", existingDbRecord?.first_name, cachedInfo.first_name, matchedUserProfile?.first_name);
  hydrateField("lastName", existingDbRecord?.last_name, cachedInfo.last_name, matchedUserProfile?.last_name);
  hydrateField("middleName", cachedInfo.middle_name);
  hydrateField("dateOfBirth", existingDbRecord?.date_of_birth, cachedInfo.date_of_birth, matchedUserProfile?.birthdate);

  if (!profile.gender || profile.gender === "Other") {
    const savedGender = normalizeGender(
      pickSaved(existingDbRecord?.gender, cachedInfo.gender, matchedUserProfile?.gender)
    );
    if (savedGender) {
      profile.gender = savedGender;
      restored = true;
    }
  }

  hydrateField("civilStatus", cachedInfo.civil_status, existingDbRecord?.civil_status);
  hydrateField("spouse", cachedInfo.spouse, existingDbRecord?.spouse);
  hydrateField("fatherNames", cachedInfo.father_names, existingDbRecord?.father_names);
  hydrateField("motherNames", cachedInfo.mother_names, existingDbRecord?.mother_names);
  hydrateField("placeOfBirth", cachedInfo.place_of_birth, existingDbRecord?.place_of_birth);
  hydrateField("placeOfIssue", cachedInfo.place_of_issue, existingDbRecord?.place_of_issue);
  hydrateField("dateOfIssue", cachedInfo.date_of_issue, existingDbRecord?.date_of_issue);
  hydrateField("dateOfExpiry", cachedInfo.date_of_expiry, existingDbRecord?.date_of_expiry);
  hydrateField("province", existingDbRecord?.province, cachedInfo.province);
  hydrateField("district", existingDbRecord?.district, cachedInfo.district);
  hydrateField("sector", existingDbRecord?.sector, cachedInfo.sector);
  hydrateField("cell", cachedInfo.cell, existingDbRecord?.cell);
  hydrateField("village", existingDbRecord?.village, cachedInfo.village);
  hydrateField("villageId", cachedInfo.village_id);
  hydrateField("licenseNumber", existingDbRecord?.license_number, cachedInfo.license_number);
  hydrateField("vehicleClass", existingDbRecord?.vehicle_class, cachedInfo.vehicle_class);
  hydrateField("licenseStatus", existingDbRecord?.license_status, cachedInfo.license_status);
  hydrateField("applicationNumber", cachedInfo.application_number);
  hydrateField("documentType", cachedInfo.document_type);
  hydrateField("issueNumber", cachedInfo.issue_number);
  hydrateField("timeSubmitted", cachedInfo.time_submitted);

  const savedNationality = normalizeNationality(
    pickSaved(existingDbRecord?.nationality, cachedInfo.nationality, matchedUserProfile?.nationality)
  );
  if (savedNationality && (!cleanStr(profile.nationality) || profile.nationality === "Rwandan")) {
    profile.nationality = savedNationality;
    restored = true;
  }

  if (!cleanStr(profile.photoUrl)) {
    const savedPhoto = normalizeIremboImageSrc(
      pickSaved(existingDbRecord?.photo_url, cachedInfo.photo_url, matchedUserProfile?.avatar_url)
    );
    if (savedPhoto) {
      profile.photoUrl = savedPhoto;
      restored = true;
    }
  }

  if (!cleanStr(profile.signatureUrl)) {
    const savedSig = normalizeIremboImageSrc(
      pickSaved(existingDbRecord?.signature_url, cachedInfo.signature_url)
    );
    if (savedSig) {
      profile.signatureUrl = savedSig;
      restored = true;
    }
  }

  if (!cleanStr(profile.fullName)) {
    const savedFullName = pickSaved(
      existingDbRecord?.full_name,
      cachedInfo.full_name,
      existingDbRecord?.user_name,
      matchedUserProfile?.full_name
    );
    if (savedFullName) {
      profile.fullName = savedFullName;
      restored = true;
    }
  }

  return restored;
}

/**
 * Robust, multi-endpoint citizen details resolution for Rwanda National IDs.
 * Queries Driving License Info, Theory Exam DL Info, and Applicant Exam Registration Codes.
 */
export async function fetchCitizenFullDetails(
  nationalId: string
): Promise<CitizenFullProfile> {
  const cleanId = (nationalId || "").trim().replace(/\D/g, "");
  const profile = createBaseCitizenProfile(cleanId);
  if (cleanId.length !== 16) return profile;

  const [dlResult, theoryResult, codesResult] = await Promise.allSettled([
    fetchDLInfoByNationalId(cleanId).catch(() => null),
    fetchTheoryExamDLInfo(cleanId).catch(() => null),
    fetchRegistrationCodes(cleanId)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);

  const rawDl = dlResult.status === "fulfilled" ? dlResult.value : null;
  const rawTheory = theoryResult.status === "fulfilled" ? theoryResult.value : null;
  const rawCodesPayload = codesResult.status === "fulfilled" ? codesResult.value : null;

  mergeCitizenFromIremboPayload(profile, rawDl, rawTheory);

  // Pull candidate info from exam registration codes whenever identity fields are still incomplete
  const codes = extractRegistrationCodes(rawCodesPayload);
  if (codes.length > 0) {
    profile.hasOfficialRecord = true;
    const needsIdentity =
      !cleanStr(profile.firstName) ||
      !cleanStr(profile.lastName) ||
      !cleanStr(profile.dateOfBirth) ||
      /^\d{4}$/.test(cleanStr(profile.dateOfBirth));

    if (needsIdentity) {
      const outcomes = await runInBatches(codes.slice(0, 6), 3, (code) =>
        fetchCodeDetailsDetailed(code)
      );
      for (const outcome of outcomes) {
        if (outcome.candidate || outcome.document || outcome.license) {
          applyCandidateToProfile(profile, outcome.candidate, outcome.document, outcome.license);
        }
        if (
          cleanStr(profile.firstName) &&
          cleanStr(profile.lastName) &&
          cleanStr(profile.dateOfBirth) &&
          !/^\d{4}$/.test(cleanStr(profile.dateOfBirth)) &&
          cleanStr(profile.photoUrl)
        ) {
          break;
        }
      }
    }
  }

  // Fallback date of birth to embedded birth year only if an official record actually exists
  if (!cleanStr(profile.dateOfBirth) && profile.embeddedBirthYear && profile.hasOfficialRecord) {
    profile.dateOfBirth = profile.embeddedBirthYear;
  }

  profile.fullName = [profile.firstName, profile.middleName, profile.lastName]
    .map((s) => cleanStr(s))
    .filter(Boolean)
    .join(" ");

  return profile;
}
