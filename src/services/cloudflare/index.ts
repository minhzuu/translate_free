import "server-only";

import { z } from "zod";
import { ApiError } from "@/lib/api-error";
import { getCloudflareEnvironment } from "@/lib/env";
import { consumeProviderBudget } from "@/lib/provider-budget";
import {
  transcriptionInputSchema, transcriptionResultSchema,
  translationInputSchema, translationResultSchema,
  type TranscriptionResult, type TranslationResult,
} from "@/lib/provider-schemas";

const responseSchema = z.object({
  success: z.boolean(),
  result: z.unknown(),
});

export function runWorkersAi(task: "transcription", input: unknown): Promise<TranscriptionResult>;
export function runWorkersAi(task: "translation", input: unknown): Promise<TranslationResult>;
/** Bounded provider transport; HTTP endpoints additionally use the request guard. */
export async function runWorkersAi(
  task: "transcription" | "translation",
  input: unknown,
): Promise<TranscriptionResult | TranslationResult> {
  const parsedInput = (task === "transcription" ? transcriptionInputSchema : translationInputSchema).safeParse(input);
  if (!parsedInput.success) throw new ApiError("VALIDATION_ERROR", "Dữ liệu xử lý audio hoặc bản dịch không hợp lệ.", 422);
  const env = getCloudflareEnvironment();
  const model = task === "transcription"
    ? env.CLOUDFLARE_TRANSCRIPTION_MODEL
    : env.CLOUDFLARE_TRANSLATION_MODEL;
  if (!/^@cf\/[a-z0-9_-]+\/[a-z0-9._-]+$/i.test(model)) {
    throw new ApiError("CONFIGURATION_ERROR", "Model Cloudflare không hợp lệ.", 503);
  }

  await consumeProviderBudget();

  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${model}`,
      {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(parsedInput.data),
        cache: "no-store",
        signal: AbortSignal.timeout(45_000),
      },
    );

    if (!response.ok) {
      const details: unknown = await response.json().catch(() => null);
      const errors = z.object({ errors: z.array(z.object({ code: z.number() })).optional() }).safeParse(details);
      if (errors.success && errors.data.errors?.some(error => error.code === 3036)) {
        const secondsToNextUtcDay = Math.max(1, Math.ceil((Math.floor(Date.now() / 86_400_000) * 86_400_000 + 86_400_000 - Date.now()) / 1_000));
        throw new ApiError("PROVIDER_QUOTA_EXCEEDED", "Đã hết hạn mức Workers AI miễn phí trong ngày. Tiến độ đã được giữ lại; có thể tiếp tục sau khi quota đặt lại lúc 07:00 giờ Việt Nam.", 429, secondsToNextUtcDay);
      }
    }
    if (response.status === 429) {
      const delay = Number(response.headers.get("retry-after") ?? 60);
      throw new ApiError("PROVIDER_RATE_LIMIT", "Cloudflare đang giới hạn yêu cầu. Thử lại sau.", 429,
        Number.isFinite(delay) ? Math.max(1, Math.min(3_600, Math.ceil(delay))) : 60);
    }
    if (!response.ok) {
      if ([400, 401, 403, 404, 410, 413].includes(response.status)) {
        throw new ApiError("PROVIDER_REQUEST_REJECTED", "Cloudflare từ chối yêu cầu. Hãy kiểm tra model, quyền API hoặc định dạng audio trước khi thử lại.", 422);
      }
      throw new ApiError("PROVIDER_ERROR", "Không thể xử lý yêu cầu với Cloudflare.", 502);
    }

    const body = responseSchema.safeParse(await response.json());
    if (!body.success || !body.data.success || body.data.result == null) {
      throw new ApiError("PROVIDER_ERROR", "Cloudflare trả về kết quả không hợp lệ.", 502);
    }
    const result = (task === "transcription" ? transcriptionResultSchema : translationResultSchema).safeParse(body.data.result);
    if (!result.success) throw new ApiError("PROVIDER_ERROR", "Cloudflare trả về kết quả không hợp lệ.", 502);
    return result.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const timedOut = error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name);
    throw new ApiError(
      timedOut ? "PROVIDER_TIMEOUT" : "PROVIDER_ERROR",
      timedOut ? "Cloudflare phản hồi quá thời gian cho phép." : "Không thể kết nối Cloudflare.",
      timedOut ? 504 : 502,
    );
  }
}
