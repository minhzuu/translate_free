import { z } from "zod";
import type { UploadRecord } from "@/types/upload";
import type { TranscriptionChunk } from "@/types/transcription";
import type { Segment } from "@/types/audio-project";

export class TranscriptionRequestError extends Error {
  constructor(message: string, public readonly code: string, public readonly status: number) { super(message); }
}

const segmentSchema = z.object({
  id: z.string().min(1).max(200), start: z.number().min(0).max(600), end: z.number().positive().max(600),
  originalText: z.string().max(10_000), translatedText: z.string(),
  status: z.enum(["pending", "processing", "completed", "error"]),
}).refine(value => value.end > value.start);
const responseSchema = z.object({
  chunk: z.object({ id: z.string(), index: z.number().int().min(0), start: z.number().min(0), end: z.number().positive() }),
  segments: z.array(segmentSchema).max(2_000),
  totalChunks: z.number().int().positive().max(24),
  assetId: z.string().min(1), assetVersion: z.number().int().positive(), duration: z.number().positive().max(600),
});

export interface TranscriptionChunkResponse {
  chunk: TranscriptionChunk; segments: Segment[]; totalChunks: number;
  assetId: string; assetVersion: number; duration: number;
}

function wait(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException("Aborted", "AbortError")); return; }
    const abort = () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, milliseconds);
    signal.addEventListener("abort", abort, { once: true });
  });
}

/** At most three attempts for transient errors; quota/configuration never auto-retry. */
export async function requestTranscriptionChunk(record: UploadRecord, chunkIndex: number, signal: AbortSignal): Promise<TranscriptionChunkResponse> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      let response: Response;
      try {
        response = await fetch("/api/transcribe", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ publicId: record.publicId, ownerToken: record.ownerToken, chunkIndex, language: "en" }),
          cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(110_000)]),
        });
      } catch (error) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (error instanceof Error && error.name === "TimeoutError") throw new TranscriptionRequestError("Xử lý quá thời gian cho phép. Kết quả trước đó vẫn được giữ lại.", "CLIENT_TIMEOUT", 504);
        throw new TranscriptionRequestError("Kết nối bị gián đoạn. Có thể tiếp tục từ đoạn chưa hoàn tất khi mạng ổn định.", "NETWORK_ERROR", 0);
      }
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new TranscriptionRequestError(body?.error?.message ?? "Không thể tạo transcript cho đoạn audio này.", body?.error?.code ?? "TRANSCRIPTION_FAILED", response.status);
      const parsed = responseSchema.safeParse(body);
      if (!parsed.success) throw new TranscriptionRequestError("Kết quả transcript không hợp lệ. Các đoạn đã lưu vẫn được giữ lại.", "INVALID_RESPONSE", 502);
      return parsed.data;
    } catch (error) {
      const retryable = error instanceof TranscriptionRequestError
        && ([502, 503, 504].includes(error.status) || error.code === "NETWORK_ERROR")
        && !["CONFIGURATION_ERROR", "RATE_LIMIT_UNAVAILABLE", "PROVIDER_QUOTA_EXCEEDED", "INVALID_RESPONSE", "INVALID_AUDIO_CHUNK", "TRANSCRIPT_TIMESTAMPS_MISSING"].includes(error.code);
      if (!retryable || attempt === 2 || signal.aborted) throw error;
      await wait(1_000 * 2 ** attempt, signal);
    }
  }
  throw new Error("Unreachable transcription retry state");
}
