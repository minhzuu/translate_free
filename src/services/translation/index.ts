import "server-only";

import { ApiError } from "@/lib/api-error";
import { verifyAudioUpload } from "@/services/cloudinary";
import { runWorkersAi } from "@/services/cloudflare";
import type { TranslationRequest } from "@/lib/translation-schemas";
import type { TranslationResult } from "@/lib/provider-schemas";
import type { AssetAccessRequest } from "@/lib/cloudinary-schemas";

export type TranslatedSegmentResult =
  | { id: string; translatedText: string; status: "completed" }
  | { id: string; status: "error"; error: { code: string; message: string } };

const BATCH_WALL_CLOCK_BUDGET_MS = 190_000;
const MINIMUM_PROVIDER_CALL_REMAINDER_MS = 55_000;

interface Dependencies {
  verifyAudioUpload: (input: AssetAccessRequest) => Promise<unknown>;
  runWorkersAi: (task: "translation", input: unknown) => Promise<TranslationResult>;
  now: () => number;
}

function safeSegmentError(error: unknown): { code: string; message: string } {
  if (error instanceof ApiError) return { code: error.code, message: error.message };
  return { code: "TRANSLATION_FAILED", message: "Không thể dịch đoạn này." };
}

function shouldStopBatch(error: unknown): boolean {
  return error instanceof ApiError && (
    error.status === 429
    || error.code === "CONFIGURATION_ERROR"
    || error.code === "RATE_LIMIT_UNAVAILABLE"
    || error.code === "PROVIDER_REQUEST_REJECTED"
  );
}

function makeService(overrides: Partial<Dependencies> = {}) {
  const dependencies: Dependencies = {
    verifyAudioUpload,
    runWorkersAi: (task, input) => runWorkersAi(task, input),
    now: Date.now,
    ...overrides,
  };

  async function translateSegments(input: TranslationRequest): Promise<{ results: TranslatedSegmentResult[] }> {
    const startedAt = dependencies.now();
    await dependencies.verifyAudioUpload({ publicId: input.publicId, ownerToken: input.ownerToken });

    const results: TranslatedSegmentResult[] = [];
    let stoppedError: { code: string; message: string } | null = null;
    for (const segment of input.segments) {
      if (stoppedError) {
        results.push({ id: segment.id, status: "error", error: stoppedError });
        continue;
      }

      const elapsed = Math.max(0, dependencies.now() - startedAt);
      if (BATCH_WALL_CLOCK_BUDGET_MS - elapsed < MINIMUM_PROVIDER_CALL_REMAINDER_MS) {
        stoppedError = {
          code: "TRANSLATION_TIME_BUDGET",
          message: "Đã gần hết thời gian xử lý lượt dịch. Các đoạn còn lại được giữ lại để thử ở lượt sau.",
        };
        results.push({ id: segment.id, status: "error", error: stoppedError });
        continue;
      }

      try {
        const result = await dependencies.runWorkersAi("translation", {
          text: segment.text,
          source_lang: "en",
          target_lang: "vi",
        });
        results.push({
          id: segment.id,
          translatedText: result.translated_text,
          status: "completed",
        });
      } catch (error) {
        const segmentError = safeSegmentError(error);
        results.push({ id: segment.id, status: "error", error: segmentError });
        if (shouldStopBatch(error)) stoppedError = segmentError;
      }
    }

    return { results };
  }

  return { translateSegments };
}

export function createTranslationServiceForTests(overrides: Partial<Dependencies>) {
  return makeService(overrides);
}

const service = makeService();
export const translateSegments = service.translateSegments;
