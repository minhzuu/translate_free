import "server-only";

import { z } from "zod";
import { MAX_AUDIO_DURATION_SECONDS, MAX_TRANSLATION_TEXT_CHARS, TRANSCRIPTION_CHUNK_BYTES } from "@/lib/limits";

export const translationInputSchema = z.object({
  text: z.string().trim().min(1).max(MAX_TRANSLATION_TEXT_CHARS),
  source_lang: z.literal("en").default("en"),
  target_lang: z.literal("vi").default("vi"),
}).strict();

export const transcriptionInputSchema = z.object({
  audio: z.string().min(4).max(4 * Math.ceil(TRANSCRIPTION_CHUNK_BYTES / 3))
    .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/)
    .refine(value => Buffer.from(value, "base64").byteLength <= TRANSCRIPTION_CHUNK_BYTES),
  task: z.literal("transcribe").default("transcribe"),
  language: z.literal("en").default("en"),
}).strict();

export const translationResultSchema = z.object({
  translated_text: z.string().min(1).max(10_000),
});

export const transcriptionResultSchema = z.object({
  text: z.string().max(100_000),
  segments: z.array(z.object({
    start: z.number().min(0).max(MAX_AUDIO_DURATION_SECONDS),
    end: z.number().min(0).max(MAX_AUDIO_DURATION_SECONDS),
    text: z.string().max(10_000),
  }).refine(segment => segment.end > segment.start)).max(2_000)
    .refine(segments => segments.every((segment, index) => index === 0 || segment.start >= segments[index - 1].start)),
  vtt: z.string().max(200_000).optional(),
});

export type TranslationResult = z.infer<typeof translationResultSchema>;
export type TranscriptionResult = z.infer<typeof transcriptionResultSchema>;
