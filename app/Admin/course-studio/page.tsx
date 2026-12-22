"use client";

export const dynamic = "force-dynamic";

import { Suspense } from "react";
import { CourseStudioView } from "./CourseStudioView";

export default function CourseStudioPage() {
  return (
    <Suspense fallback={null}>
      <CourseStudioView />
    </Suspense>
  );
}
