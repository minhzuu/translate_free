import "server-only";

import { z } from "zod";
import { ApiError } from "@/lib/api-error";

/** Browser-origin check; request budgets remain necessary for public APIs. */
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  const target = new URL(request.url);
  let expectedOrigin = target.origin;
  const host = request.headers.get("host");
  // Next.js may normalize request.url to its internal hostname in development.
  // The actual Host header preserves the browser-facing authority; forwarded
  // host headers are deliberately ignored.
  if (host) {
    try {
      const external = new URL(`${target.protocol}//${host}`);
      if (external.username || external.password || external.pathname !== "/" || external.search || external.hash) throw new Error("Invalid host");
      expectedOrigin = external.origin;
    } catch {
      throw new ApiError("ORIGIN_NOT_ALLOWED", "Nguồn gửi yêu cầu không hợp lệ.", 403);
    }
  }
  if (origin !== expectedOrigin || (site && site !== "same-origin" && site !== "none")) {
    throw new ApiError("ORIGIN_NOT_ALLOWED", "Nguồn gửi yêu cầu không hợp lệ.", 403);
  }
}

/** Reads the stream with a real byte cap, even without Content-Length. */
export async function readJsonBody<T extends z.ZodType>(request: Request, schema: T, maxBytes: number): Promise<z.infer<T>> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error("Invalid body limit");
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new ApiError("UNSUPPORTED_MEDIA_TYPE", "Yêu cầu phải dùng JSON.", 415);
  }
  const encoding = request.headers.get("content-encoding");
  if (encoding && encoding.toLowerCase() !== "identity") {
    throw new ApiError("UNSUPPORTED_ENCODING", "Không hỗ trợ request nén.", 415);
  }
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null && (!/^\d+$/.test(declaredLength) || !Number.isSafeInteger(Number(declaredLength)))) {
    throw new ApiError("INVALID_BODY", "Dung lượng yêu cầu không hợp lệ.", 400);
  }
  if (declaredLength !== null && Number(declaredLength) > maxBytes) {
    throw new ApiError("PAYLOAD_TOO_LARGE", "Yêu cầu vượt quá dung lượng cho phép.", 413);
  }
  if (!request.body) throw new ApiError("INVALID_BODY", "Yêu cầu không có dữ liệu.", 400);

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        throw new ApiError("PAYLOAD_TOO_LARGE", "Yêu cầu vượt quá dung lượng cho phép.", 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof ApiError) throw error;
    throw new ApiError("INVALID_BODY", "Không thể đọc dữ liệu yêu cầu.", 400);
  } finally {
    reader.releaseLock();
  }

  let input: unknown;
  try { input = JSON.parse(text); } catch {
    throw new ApiError("INVALID_JSON", "JSON không hợp lệ.", 400);
  }
  const result = schema.safeParse(input);
  if (!result.success) throw new ApiError("VALIDATION_ERROR", "Dữ liệu yêu cầu không hợp lệ.", 422);
  return result.data;
}
