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
} from "@/lib/live-exam/irembo";
import { saveNationalIdRecord } from "@/lib/live-exam/save-record";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function POST(request: NextRequest) {
  let body: { national_id?: string; exam_type?: "theory" | "practical" };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { status: "error", message: "Invalid request body." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const nationalId = String(body.national_id || "").replace(/\D/g, "").slice(0, 16);
  const examType = body.exam_type;

  if (!nationalId || nationalId.length !== 16) {
    return NextResponse.json(
      { status: "error", message: "Invalid National ID. Please enter a valid 16-digit ID." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!examType || !["theory", "practical"].includes(examType)) {
    return NextResponse.json(
      { status: "error", message: "Invalid exam type. Must be 'theory' or 'practical'." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { status: "error", message: "Unauthorized" },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    // Fetch each Irembo endpoint at most once in parallel (eliminating duplicate requests)
    const [dlSettled, theorySettled] = await Promise.allSettled([
      fetchDLInfoByNationalId(nationalId).catch(() => null),
      examType === "theory"
        ? fetchTheoryExamDLInfo(nationalId).catch(() => null)
        : Promise.resolve(null),
    ]);

    const dlResponse = dlSettled.status === "fulfilled" ? dlSettled.value : null;
    const theoryResponse = theorySettled.status === "fulfilled" ? theorySettled.value : null;

    let hasExam = false;
    let iremboResponse: Record<string, unknown> = {};
    let allowedCategories: { category: string; description: string }[] = [];

    if (examType === "theory") {
      iremboResponse = (theoryResponse || dlResponse || {}) as unknown as Record<string, unknown>;

      if (theoryResponse?.data) {
        const categories = Array.isArray(theoryResponse.data.categoriesAllowed)
          ? theoryResponse.data.categoriesAllowed
          : [];
        hasExam = categories.length > 0;
      }

      if (!hasExam) {
        const { count: passedTheoryCount } = await supabase
          .from("exam_attempts")
          .select("*", { count: "exact", head: true })
          .eq("user_id", user.id)
          .eq("status", "completed")
          .gte("score_percentage", 50);

        if (passedTheoryCount && passedTheoryCount > 0) {
          hasExam = true;
        }
      }

      if (!hasExam && dlResponse?.data) {
        const dlCategories = Array.isArray(dlResponse.data.categoriesAllowed)
          ? dlResponse.data.categoriesAllowed
          : [];
        const hasPractical = dlCategories.some(
          (c) => (c.category || "").toUpperCase() !== "P"
        );
        if (hasPractical) {
          hasExam = true;
        }
      }
    } else {
      iremboResponse = (dlResponse || {}) as unknown as Record<string, unknown>;

      if (dlResponse?.data) {
        const categories = Array.isArray(dlResponse.data.categoriesAllowed)
          ? dlResponse.data.categoriesAllowed
          : [];
        allowedCategories = categories.map((c) => ({
          category: c.category || "",
          description: c.description || "",
        }));
        hasExam = categories.some(
          (c) => (c.category || "").toUpperCase() !== "P"
        );
      }
    }

    // Build unified citizen profile from the single set of responses
    const citizenProfile = createBaseCitizenProfile(nationalId);
    mergeCitizenFromIremboPayload(citizenProfile, dlResponse, theoryResponse);

    // Only look up registration codes if identity fields are still missing
    if (!citizenProfile.firstName || !citizenProfile.lastName) {
      try {
        const codesRes = await fetchRegistrationCodes(nationalId);
        if (codesRes.ok) {
          const codesPayload = await codesRes.json();
          const codes = extractRegistrationCodes(codesPayload);
          if (codes.length > 0) {
            citizenProfile.hasOfficialRecord = true;
            const outcomes = await runInBatches(codes.slice(0, 3), 3, (code) =>
              fetchCodeDetailsDetailed(code)
            );
            for (const outcome of outcomes) {
              if (outcome.candidate || outcome.document || outcome.license) {
                applyCandidateToProfile(
                  citizenProfile,
                  outcome.candidate,
                  outcome.document,
                  outcome.license
                );
              }
              if (citizenProfile.firstName && citizenProfile.lastName && citizenProfile.photoUrl) break;
            }
            citizenProfile.fullName = [
              citizenProfile.firstName,
              citizenProfile.middleName,
              citizenProfile.lastName,
            ]
              .map((s) => (s || "").trim())
              .filter(Boolean)
              .join(" ");
          }
        }
      } catch {
        // Ignore fallback exam code failure
      }
    }

    await saveNationalIdRecord(nationalId, user.id, {
      isVerified: Boolean(
        citizenProfile.firstName || citizenProfile.lastName || citizenProfile.fullName
      ),
      citizen: citizenProfile.hasOfficialRecord ? citizenProfile : null,
      userEmail: user.email,
      userName:
        citizenProfile.fullName ||
        user.user_metadata?.full_name ||
        user.user_metadata?.username,
    }).catch(() => {});

    if (hasExam) {
      const message =
        examType === "theory"
          ? "You have already successfully completed the theory exam. Your provisional driving license (Category P) has been granted. You can now proceed to request a practical exam."
          : "You already have a practical exam record. Please select a category below to continue.";

      return NextResponse.json(
        {
          status: "success",
          has_exam: true,
          message,
          ...(examType === "practical" && allowedCategories.length > 0
            ? { allowed_categories: allowedCategories }
            : {}),
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    const { data: feeConfig } = await supabase
      .from("system_config")
      .select("value")
      .eq("key", examType === "theory" ? "theory_exam_request_fee" : "practical_exam_request_fee")
      .single();

    const amount = feeConfig ? parseFloat(feeConfig.value) : 0;

    const { data: payment } = await supabase
      .from("exam_request_payments")
      .insert([
        {
          user_id: user.id,
          exam_type: examType,
          national_id: nationalId,
          amount,
          payment_status: "pending",
          irembo_verified: true,
          irembo_response: iremboResponse,
        },
      ])
      .select()
      .single();

    return NextResponse.json(
      {
        status: "success",
        has_exam: false,
        message: `You do not have a ${examType} exam record. You can request one.`,
        amount,
        payment_id: payment?.id,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to process exam request.";
    return NextResponse.json(
      { status: "error", message },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
