import { NextRequest, NextResponse } from "next/server";
import {
  fetchTheoryExamDLInfo,
  createBaseCitizenProfile,
  mergeCitizenFromIremboPayload,
} from "@/lib/live-exam/irembo";
import { saveNationalIdRecord } from "@/lib/live-exam/save-record";
import { mergeAndSaveIremboSnapshot } from "@/lib/live-exam/snapshot-store";
import { createClient } from "@/lib/supabase/server";
import { requirePrimaryAdmin } from "@/app/Admin/actions/_shared";
import type { TheoryExamDLInfoAPIResponse } from "@/lib/live-exam/types";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let body: { national_id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json<TheoryExamDLInfoAPIResponse>(
      {
        status: "error",
        message:
          "Invalid request body. Please send a JSON object with a national_id field.",
      },
      { status: 400 }
    );
  }

  const nationalId = String(body.national_id || "").trim().replace(/\D/g, "");
  if (!nationalId || nationalId.length !== 16) {
    return NextResponse.json<TheoryExamDLInfoAPIResponse>(
      {
        status: "error",
        message: "Invalid National ID. Please enter a valid 16-digit ID.",
      },
      { status: 400 }
    );
  }

  const url = new URL(request.url);
  const includeFull = url.searchParams.get("full") === "true";

  if (includeFull) {
    try {
      await requirePrimaryAdmin();
    } catch {
      return NextResponse.json<TheoryExamDLInfoAPIResponse>(
        {
          status: "error",
          message: "Forbidden: Primary Administrator access required for full document images.",
        },
        { status: 403 }
      );
    }
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const userId = user?.id;

    const response = await fetchTheoryExamDLInfo(nationalId);
    const hasDoc = Boolean(response?.data?.document);

    if (!response?.status && !hasDoc) {
      return NextResponse.json<TheoryExamDLInfoAPIResponse>(
        {
          status: "error",
          message: response?.message || "No data found for this National ID.",
        },
        { status: 404 }
      );
    }

    const { document, categoriesAllowed } = response.data || {};

    const citizen = createBaseCitizenProfile(nationalId);
    mergeCitizenFromIremboPayload(citizen, null, response);

    const theoryPayload: TheoryExamDLInfoAPIResponse = {
      status: "success",
      document,
      categoriesAllowed: categoriesAllowed || [],
      hasCategories: (categoriesAllowed?.length || 0) > 0,
    };

    const snapshotResult = await mergeAndSaveIremboSnapshot({
      nationalId,
      source: "theory-exam-dl-info",
      citizenProfile: document ? citizen : undefined,
      theoryExamInfo: theoryPayload,
    });

    const responseDoc = snapshotResult.theoryExamInfo?.document || document;
    const finalSanitizedDoc = includeFull
      ? responseDoc
      : responseDoc
      ? { ...responseDoc, photo: "", signature: "" }
      : undefined;

    await saveNationalIdRecord(nationalId, userId, {
      userEmail: user?.email || undefined,
      citizen:
        Object.keys(snapshotResult.citizenProfile).length > 0
          ? snapshotResult.citizenProfile
          : document
          ? citizen
          : undefined,
    });

    return NextResponse.json<TheoryExamDLInfoAPIResponse>(
      {
        status: "success",
        document: finalSanitizedDoc,
        categoriesAllowed: snapshotResult.theoryExamInfo?.categoriesAllowed || categoriesAllowed || [],
        hasCategories: ((snapshotResult.theoryExamInfo?.categoriesAllowed || categoriesAllowed || []).length) > 0,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch theory exam DL info.";
    return NextResponse.json<TheoryExamDLInfoAPIResponse>(
      {
        status: "error",
        message,
      },
      { status: 500 }
    );
  }
}
