import { z } from "zod";
import type { UploadRecord } from "@/types/upload";

export interface TranslationRequestSegment { id: string; text: string }
export type TranslationResult =
  | { id: string; translatedText: string; status: "completed" }
  | { id: string; status: "error"; error: { code: string; message: string } };

export class TranslationRequestError extends Error {
  constructor(message: string, public readonly code: string, public readonly status: number) {
    super(message);
    this.name = "TranslationRequestError";
  }
}

const responseSchema = z.object({
  results: z.array(z.union([
    z.object({ id: z.string().min(1).max(200), translatedText: z.string().min(1).max(10_000), status: z.literal("completed") }).strict(),
    z.object({ id: z.string().min(1).max(200), status: z.literal("error"), error: z.object({ code: z.string().min(1).max(100), message: z.string().min(1).max(500) }).strict() }).strict(),
  ])).max(5),
}).strict();

/** Sends one bounded batch. Failed requests are not retried because they may have reached the provider. */
export async function requestTranslationBatch(record: UploadRecord, segments: TranslationRequestSegment[], signal?: AbortSignal): Promise<TranslationResult[]> {
  if (segments.length < 1 || segments.length > 5) throw new TranslationRequestError("Mỗi lượt dịch cần có từ 1 đến 5 đoạn.", "INVALID_BATCH", 400);
  const ids = new Set<string>();
  for (const segment of segments) {
    if (!segment.id || segment.id.length > 200 || ids.has(segment.id) || !segment.text.trim() || segment.text.length > 1_000) {
      throw new TranslationRequestError("Đoạn dịch không hợp lệ hoặc vượt giới hạn 1.000 ký tự.", "INVALID_SEGMENT", 400);
    }
    ids.add(segment.id);
  }

  let response: Response;
  try {
    response = await fetch("/api/translate", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ publicId: record.publicId, ownerToken: record.ownerToken, segments }),
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(250_000)]) : AbortSignal.timeout(250_000),
    });
  } catch (error) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (error instanceof Error && error.name === "TimeoutError") throw new TranslationRequestError("Yêu cầu dịch quá thời gian cho phép. Hãy thử lại đoạn này.", "CLIENT_TIMEOUT", 504);
    throw new TranslationRequestError("Kết nối bị gián đoạn. Hãy kiểm tra mạng rồi thử lại.", "NETWORK_ERROR", 0);
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) throw new TranslationRequestError(
    typeof body?.error?.message === "string" ? body.error.message : "Không thể dịch các đoạn đã chọn.",
    typeof body?.error?.code === "string" ? body.error.code : "TRANSLATION_FAILED",
    response.status,
  );
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) throw new TranslationRequestError("Kết quả dịch không hợp lệ. Bản chép hiện tại vẫn được giữ.", "INVALID_RESPONSE", 502);

  const returned = new Set<string>();
  for (const result of parsed.data.results) {
    if (!ids.has(result.id) || returned.has(result.id)) throw new TranslationRequestError("Kết quả dịch không khớp với các đoạn đã gửi.", "INVALID_RESPONSE", 502);
    returned.add(result.id);
  }
  if (returned.size !== ids.size) throw new TranslationRequestError("Máy chủ trả thiếu kết quả dịch. Hãy thử lại các đoạn còn thiếu.", "INVALID_RESPONSE", 502);
  return parsed.data.results;
}
