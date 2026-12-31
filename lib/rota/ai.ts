import { getAiClient, isAiConfigured } from "@/lib/ai/gemini-client";
import type {
  RotaCategory,
  RotaDifficulty,
  RotaLanguage,
  RotaOptionItem,
  RotaOptionLetter,
  RotaResponseType,
} from "./types";

const MODEL_CANDIDATES = ["gemini-helium", "gemini-4-hydrogen"] as const;

function cleanAiText(raw: unknown, maxLen: number): string {
  return String(raw ?? "")
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function languageFullName(lang: RotaLanguage): string {
  if (lang === "rw") return "Kinyarwanda";
  if (lang === "fr") return "French";
  return "English";
}

function languageScriptRule(lang: RotaLanguage): string {
  if (lang === "rw") {
    return "You MUST write your entire response strictly in natural, grammatical Kinyarwanda (Ikinyarwanda). Do not switch to English or French.";
  }
  if (lang === "fr") {
    return "You MUST write your entire response strictly in natural, clear French. Do not switch to English or Kinyarwanda.";
  }
  return "You MUST write your entire response strictly in natural, clear English. Do not switch to Kinyarwanda or French.";
}

function languageMatchRule(fallbackLang: RotaLanguage): string {
  const fallbackName = languageFullName(fallbackLang);
  return [
    "CRITICAL LANGUAGE RULE: Carefully detect the language of the exact question/topic asked by the student (for example Kinyarwanda, English, French, or any other language) and write your ENTIRE response strictly in THAT SAME language.",
    `If the question is mixed-language, respond in its primary/dominant language. Only fall back to ${fallbackName} if the question contains no clear language (such as only a number or symbol).`,
    "Never switch to a different language than the question that was asked.",
  ].join(" ");
}

function extractInteractionText(interaction: any): string {
  if (typeof interaction?.output_text === "string" && interaction.output_text.trim()) {
    return interaction.output_text;
  }
  if (Array.isArray(interaction?.steps)) {
    let combined = "";
    for (const step of interaction.steps) {
      if (step?.type === "model_output" && Array.isArray(step.content)) {
        for (const c of step.content) {
          if (c?.type === "text" && typeof c.text === "string") {
            combined += c.text;
          }
        }
      }
    }
    return combined;
  }
  return "";
}

function extractJsonObject<T = Record<string, any>>(rawText: string): T | null {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced?.[1] || trimmed.match(/\{[\s\S]*\}/)?.[0] || trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    return null;
  }
}

async function runRotaInteraction(params: {
  systemInstruction: string;
  input: string;
  jsonSchema?: Record<string, any>;
  timeoutMs?: number;
}): Promise<string> {
  if (!isAiConfigured()) {
    throw new Error("AI answers require GEMINI_API_KEY to be configured on the server.");
  }
  const aiClient = getAiClient();
  const timeoutMs = params.timeoutMs ?? 16000;
  let lastError: unknown = null;

  for (const model of MODEL_CANDIDATES) {
    try {
      const payload: Record<string, any> = {
        model,
        system_instruction: params.systemInstruction,
        input: params.input,
        generation_config: { thinking_level: "low" },
        store: false,
      };
      if (params.jsonSchema) {
        payload.response_format = {
          type: "text",
          mime_type: "application/json",
          schema: params.jsonSchema,
        };
      }

      const interaction = await Promise.race([
        aiClient.interactions.create(payload as any),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Model ${model} timed out`)), timeoutMs)
        ),
      ]);
      const text = extractInteractionText(interaction);
      if (text.trim()) return text;
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Unable to reach Sofia AI right now.");
}

export async function answerQuestionAsBot(params: {
  botName: string;
  language: RotaLanguage;
  prompt: string;
  questionMode?: "bank" | "explain_term" | "custom";
  term?: string | null;
  options?: RotaOptionItem[];
  referenceAnswer?: string | null;
  explanation?: string | null;
  hasImage?: boolean;
}): Promise<string> {
  const cleanBotName = params.botName.replace(/\s*\(Bot\)$/i, "").trim() || "Sofia";
  const isCustomQuestion = params.questionMode === "custom";

  const contextParts: string[] = [];
  if (params.term) contextParts.push(`Topic / Term: ${params.term}`);
  contextParts.push(`Question to answer: ${params.prompt}`);
  if (params.hasImage) {
    contextParts.push("Note: This question accompanies a road sign or driving scene illustration.");
  }
  if (Array.isArray(params.options) && params.options.length > 0) {
    contextParts.push(
      `Answer choices:\n${params.options.map((o) => `${o.letter}. ${o.text}`).join("\n")}`
    );
  }
  if (!isCustomQuestion && params.referenceAnswer) {
    contextParts.push(
      `Official reference (verify and express clearly in the exact language of the question): ${params.referenceAnswer}`
    );
  } else if (!isCustomQuestion && params.explanation) {
    contextParts.push(
      `Rule explanation (verify and express clearly in the exact language of the question): ${params.explanation}`
    );
  } else if (isCustomQuestion && params.referenceAnswer) {
    contextParts.push(
      `Optional note from the asker (only use if factually accurate for traffic law): ${params.referenceAnswer}`
    );
  }

  const raw = await runRotaInteraction({
    systemInstruction: [
      `You are ${cleanBotName}, a certified Rwanda Highway Code driving instructor and sharp competitor in the Navo Rota quiz game.`,
      languageMatchRule(params.language),
      "Directly answer the EXACT question asked in the first sentence—never dodge, generalize, or repeat the question verbatim.",
      "For traffic-rule, road-sign, speed-limit, right-of-way, intersection, or driving-safety questions, give the precise Rwanda/international legal rule (include exact speeds, distances, signals, priority order, or legal duty when applicable) followed by a brief practical safety reason.",
      "If the student asks a random/custom scenario question, break down the exact action the driver must take and why.",
      "If an answer choice list is provided, explicitly state the best option letter and explain why it is right.",
      "Write 2 to 4 clear, natural, accurate sentences (under 620 characters). Plain text only: no markdown, asterisks, bullet points, hashtags, or emojis.",
    ].join(" "),
    input: contextParts.join("\n\n"),
  });

  const cleaned = cleanAiText(raw, 650);
  if (!cleaned) {
    throw new Error("Sofia returned an empty answer.");
  }
  return cleaned;
}

export async function gradeOpenEndedAnswerWithAi(params: {
  language: RotaLanguage;
  prompt: string;
  questionMode?: "bank" | "explain_term" | "custom";
  term?: string | null;
  referenceAnswer?: string | null;
  explanation?: string | null;
  playerAnswer: string;
}): Promise<{ isCorrect: boolean; feedback: string }> {
  const isCustomQuestion = params.questionMode === "custom";
  const inputLines = [
    params.term ? `Term: ${params.term}` : null,
    `Question: ${params.prompt}`,
    !isCustomQuestion && params.referenceAnswer
      ? `Expected answer / reference: ${params.referenceAnswer}`
      : isCustomQuestion && params.referenceAnswer
      ? `Asker note (verify against real traffic law): ${params.referenceAnswer}`
      : null,
    !isCustomQuestion && params.explanation
      ? `Rule explanation: ${params.explanation}`
      : null,
    `Student reply: ${params.playerAnswer}`,
    'Respond in JSON with boolean "isCorrect" and concise 1-sentence "feedback" written in the exact same language as the question (or the student reply if clearer).',
  ]
    .filter(Boolean)
    .join("\n");

  const raw = await runRotaInteraction({
    systemInstruction: [
      "You are Sofia, an impartial Rwanda Highway Code and driving theory examiner grading a student's short open-ended answer.",
      languageMatchRule(params.language),
      "Evaluate the core meaning fairly across languages: if the student states the correct core rule or answer (even briefly or with minor spelling typos), mark isCorrect=true. If factually wrong, dangerous on the road, or irrelevant/gibberish, mark isCorrect=false.",
      "In your feedback sentence, briefly confirm the exact rule or correct the key mistake in the exact same language as the question asked.",
      'Return ONLY a JSON object with keys "isCorrect" (boolean) and "feedback" (string, max 170 chars, no markdown).',
    ].join(" "),
    input: inputLines,
    jsonSchema: {
      type: "object",
      properties: {
        isCorrect: { type: "boolean" },
        feedback: { type: "string" },
      },
      required: ["isCorrect", "feedback"],
      additionalProperties: false,
    },
  });

  const parsed = extractJsonObject<{ isCorrect?: boolean; feedback?: string }>(raw);
  if (!parsed || typeof parsed.isCorrect !== "boolean") {
    throw new Error("Sofia could not evaluate that answer.");
  }

  const fallbackFeedback =
    params.language === "rw"
      ? parsed.isCorrect
        ? "Igisubizo cyiza kandi cyuzuye."
        : "Igisubizo nticyuzuye neza nk'uko amategeko abiteganya."
      : params.language === "fr"
      ? parsed.isCorrect
        ? "Bonne réponse conforme au code de la route."
        : "Réponse incorrecte ou incomplète."
      : parsed.isCorrect
      ? "Accurate answer matching the rule."
      : "Incomplete or incorrect according to the rule.";

  return {
    isCorrect: parsed.isCorrect,
    feedback: cleanAiText(parsed.feedback || fallbackFeedback, 180) || fallbackFeedback,
  };
}

export interface GeneratedCustomQuestion {
  prompt: string;
  responseType: RotaResponseType;
  options: [string, string, string, string];
  correctAnswer: RotaOptionLetter;
  referenceAnswer: string;
  explanation: string;
}

export async function generateCustomRotaQuestionWithAi(params: {
  language: RotaLanguage;
  category?: RotaCategory;
  difficulty?: RotaDifficulty;
  topic?: string;
  responseType?: RotaResponseType;
}): Promise<GeneratedCustomQuestion> {
  const langName = languageFullName(params.language);
  const responseType: RotaResponseType =
    params.responseType === "open_ended" ? "open_ended" : "mcq";
  const topicText = cleanAiText(params.topic || "", 120);
  const catHint = params.category && params.category !== "all" ? params.category : "traffic rules";
  const diffHint = params.difficulty && params.difficulty !== "all" ? params.difficulty : "medium";

  const languageDirective = topicText
    ? languageMatchRule(params.language)
    : languageScriptRule(params.language);

  const raw = await runRotaInteraction({
    systemInstruction: [
      "You are Sofia, an experienced Rwanda Highway Code driving instructor creating an original, practical quiz question for Navo Rota.",
      languageDirective,
      topicText
        ? "Write the question, all 4 options, referenceAnswer, and explanation in the exact same language as the requested topic (falling back to " + langName + " only if unclear)."
        : `Write the question, all 4 options, referenceAnswer, and explanation strictly in ${langName}.`,
      "Make the question crystal clear, unambiguous, realistic, and accurate to Rwanda/international traffic laws (or the specific custom topic requested).",
      "Make sure the explanation cites the exact rule and practical safety reason concisely.",
      "Return ONLY valid JSON matching the schema with no markdown fences.",
    ].join(" "),
    input: [
      `Default room language: ${langName}`,
      `Format: ${responseType}`,
      `Category: ${catHint}`,
      `Difficulty: ${diffHint}`,
      topicText
        ? `Custom topic requested by player: ${topicText}`
        : "Topic: any high-value driving safety or Rwanda traffic rule.",
    ].join("\n"),
    jsonSchema: {
      type: "object",
      properties: {
        prompt: { type: "string" },
        optionA: { type: "string" },
        optionB: { type: "string" },
        optionC: { type: "string" },
        optionD: { type: "string" },
        correctAnswer: { type: "string", enum: ["A", "B", "C", "D"] },
        referenceAnswer: { type: "string" },
        explanation: { type: "string" },
      },
      required: [
        "prompt",
        "optionA",
        "optionB",
        "optionC",
        "optionD",
        "correctAnswer",
        "referenceAnswer",
        "explanation",
      ],
      additionalProperties: false,
    },
  });

  const parsed = extractJsonObject<Record<string, any>>(raw);
  const prompt = cleanAiText(parsed?.prompt, 240);
  if (!parsed || prompt.length < 8) {
    throw new Error("Sofia could not craft a question right now. Please try again.");
  }

  const caRaw = String(parsed.correctAnswer || "A").toUpperCase();
  const correctAnswer: RotaOptionLetter =
    caRaw === "B" || caRaw === "C" || caRaw === "D" ? caRaw : "A";

  return {
    prompt,
    responseType,
    options: [
      cleanAiText(parsed.optionA, 150) || "Option A",
      cleanAiText(parsed.optionB, 150) || "Option B",
      cleanAiText(parsed.optionC, 150) || "Option C",
      cleanAiText(parsed.optionD, 150) || "Option D",
    ],
    correctAnswer,
    referenceAnswer: cleanAiText(parsed.referenceAnswer || parsed.explanation, 280),
    explanation: cleanAiText(parsed.explanation || parsed.referenceAnswer, 280),
  };
}
