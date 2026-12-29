import "server-only";

import { z } from "zod";
import { ApiError } from "@/lib/api-error";
import { getCloudflareEnvironment } from "@/lib/env";

const responseSchema = z.object({
  success: z.boolean(),
  result: z.unknown(),
});

/** Provider transport only; model input/output validation belongs to each pipeline. */
export async function runWorkersAi(
  task: "transcription" | "translation",
  input: Record<string, unknown>,
): Promise<unknown> {
  const env = getCloudflareEnvironment();
  const model = task === "transcription"
    ? env.CLOUDFLARE_TRANSCRIPTION_MODEL
    : env.CLOUDFLARE_TRANSLATION_MODEL;
  if (!/^@cf\/[a-z0-9_-]+\/[a-z0-9._-]+$/i.test(model)) {
    throw new ApiError("CONFIGURATION_ERROR", "Model Cloudflare không hợp lệ.", 503);
  }

  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${model}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
        cache: "no-store",
        signal: AbortSignal.timeout(45_000),
      },
    );

    if (response.status === 429) {
      throw new ApiError("PROVIDER_RATE_LIMIT", "Cloudflare đang giới hạn yêu cầu. Thử lại sau.", 429);
    }
    if (!response.ok) {
      throw new ApiError("PROVIDER_ERROR", "Không thể xử lý yêu cầu với Cloudflare.", 502);
    }

    const body = responseSchema.safeParse(await response.json());
    if (!body.success || !body.data.success || body.data.result == null) {
      throw new ApiError("PROVIDER_ERROR", "Cloudflare trả về kết quả không hợp lệ.", 502);
    }
    return body.data.result;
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
