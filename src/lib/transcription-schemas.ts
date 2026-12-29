import "server-only";

import { z } from "zod";
import { MAX_AUDIO_DURATION_SECONDS } from "@/lib/limits";
import { TRANSCRIPTION_CHUNK_SECONDS, TRANSCRIPTION_OVERLAP_SECONDS } from "@/lib/transcription-core";

const TRANSCRIPTION_CHUNK_STEP_SECONDS = TRANSCRIPTION_CHUNK_SECONDS - TRANSCRIPTION_OVERLAP_SECONDS;

const publicIdSchema = z.string().regex(
  /^audio-translator\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
);

/** Only an upload capability and a bounded chunk index may cross this route. */
export const transcriptionChunkRequestSchema = z.object({
  publicId: publicIdSchema,
  ownerToken: z.string().min(32).max(2_048).regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/),
  chunkIndex: z.number().int().min(0).max(Math.ceil(MAX_AUDIO_DURATION_SECONDS / TRANSCRIPTION_CHUNK_STEP_SECONDS) - 1),
  language: z.literal("en"),
}).strict();

export type TranscriptionChunkRequest = z.infer<typeof transcriptionChunkRequestSchema>;
