"use client";

import dynamic from "next/dynamic";
import { useLanguage } from "@/lib/language-context";
import { Lesson } from "@/lib/courses-store";
import type { Editor } from "@tiptap/core";

const RichEditor = dynamic(
  () => import("./rich-editor").then((m) => m.RichEditor),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-[360px] w-full rounded-xl border border-border/50 bg-muted/30 animate-pulse" />
    ),
  }
);

interface LessonEditorProps {
  lesson: Lesson;
  onChange: (lesson: Lesson) => void;
  onEditorReady?: (editor: Editor | null) => void;
}

export function LessonEditor({ lesson, onChange, onEditorReady }: LessonEditorProps) {
  const { t } = useLanguage();

  return (
    <RichEditor
      content={lesson.content || ""}
      onChange={(content) => onChange({ ...lesson, content })}
      placeholder={t("lessonContentPlaceholder") || "Write the lesson content here..."}
      onEditorReady={onEditorReady}
    />
  );
}
