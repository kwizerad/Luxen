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
  responseFormat?: Record<string, any>;
  timeoutMs?: number;
}): Promise<string> {
  if (!isAiConfigured()) {
    throw new Error("AI answers require GEMINI_API_KEY to be configured on the server.");
  }
  const aiClient = getAiClient();
  const timeoutMs = params.timeoutMs ?? 14000;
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
      if (params.responseFormat) {
        payload.response_format = params.responseFormat;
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
  term?: string | null;
  options?: RotaOptionItem[];
  referenceAnswer?: string | null;
  explanation?: string | null;
  hasImage?: boolean;
}): Promise<string> {
  const cleanBotName = params.botName.replace(/\s*\(Bot\)$/i, "").trim() || "Sofia";
  const langName = languageFullName(params.language);

  const contextParts: string[] = [];
  if (params.term) contextParts.push(`Topic / Term: ${params.term}`);
  contextParts.push(`Question: ${params.prompt}`);
  if (params.hasImage) {
    contextParts.push("Note: This question accompanies a road sign or driving scene illustration.");
  }
  if (Array.isArray(params.options) && params.options.length > 0) {
    contextParts.push(
      `Options:\n${params.options.map((o) => `${o.letter}. ${o.text}`).join("\n")}`
    );
  }
  if (params.referenceAnswer) {
    contextParts.push(`Reference context (summarize accurately in ${langName} if helpful): ${params.referenceAnswer}`);
  } else if (params.explanation) {
    contextParts.push(`Rule context (use if relevant): ${params.explanation}`);
  }

  const raw = await runRotaInteraction({
    systemInstruction: [
      `You are ${cleanBotName}, an expert, quick-thinking driving instructor and player competing in the Navo Rota quiz game.`,
      languageScriptRule(params.language),
      "Even if the user's question is phrased in another language or mixes languages, always answer strictly in the required room language above.",
      "Give a direct, accurate, clear answer in 2 to 4 concise sentences (under 550 characters).",
      "For Rwanda road rules or general driving theory, give the exact legal rule and practical safety reason. For custom/random trivia or scenario questions on any subject, answer accurately and intelligently.",
      "Never use markdown, bullet points, asterisks, quotes around your whole message, or emojis.",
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
  term?: string | null;
  referenceAnswer?: string | null;
  explanation?: string | null;
  playerAnswer: string;
}): Promise<{ isCorrect: boolean; feedback: string }> {
  const langName = languageFullName(params.language);
  const inputLines = [
    params.term ? `Term: ${params.term}` : null,
    `Question: ${params.prompt}`,
    params.referenceAnswer ? `Expected answer / reference: ${params.referenceAnswer}` : null,
    params.explanation ? `Rule explanation: ${params.explanation}` : null,
    `Student reply: ${params.playerAnswer}`,
    `Respond in JSON with boolean "isCorrect" and concise 1-sentence "feedback" written strictly in ${langName}.`,
  ]
    .filter(Boolean)
    .join("\n");

  const raw = await runRotaInteraction({
    systemInstruction: [
      "You are Sofia, an impartial Rwanda Highway Code and driving theory examiner grading a student's short open-ended answer.",
      languageScriptRule(params.language),
      "Evaluate the core meaning fairly: if the student states the correct core rule or answer (even briefly or with minor spelling typos), mark isCorrect=true. If factually wrong, dangerous on the road, or irrelevant/gibberish, mark isCorrect=false.",
      'Return ONLY a JSON object with keys "isCorrect" (boolean) and "feedback" (string, max 160 chars, no markdown).',
    ].join(" "),
    input: inputLines,
    responseFormat: {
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

  const raw = await runRotaInteraction({
    systemInstruction: [
      "You are Sofia, an experienced driving instructor creating an original, practical quiz question for Navo Rota.",
      languageScriptRule(params.language),
      `Write the question, all 4 options, referenceAnswer, and explanation strictly in ${langName}.`,
      "Make the question crystal clear, unambiguous, realistic, and accurate to Rwanda/international traffic laws (or the specific custom topic requested).",
      "Return ONLY valid JSON matching the schema with no markdown fences.",
    ].join(" "),
    input: [
      `Language: ${langName}`,
      `Format: ${responseType}`,
      `Category: ${catHint}`,
      `Difficulty: ${diffHint}`,
      topicText ? `Custom topic requested by player: ${topicText}` : "Topic: any high-value driving safety or road rule.",
    ].join("\n"),
    responseFormat: {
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
    referenceAnswer: cleanAiText(parsed.referenceAnswer || parsed.explanation, 240),
    explanation: cleanAiText(parsed.explanation || parsed.referenceAnswer, 240),
  };
}
