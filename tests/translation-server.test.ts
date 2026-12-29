import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "@/app/api/translate/route";
import { ApiError } from "@/lib/api-error";
import { translationRequestSchema, type TranslationRequest } from "@/lib/translation-schemas";
import { createTranslationServiceForTests } from "@/services/translation";

const publicId = "audio-translator/123e4567-e89b-42d3-a456-426614174000";
const ownerToken = `${"a".repeat(48)}.${"b".repeat(43)}`;
const valid: TranslationRequest = {
  publicId,
  ownerToken,
  segments: [
    { id: "segment-1", text: "Hello there." },
    { id: "segment-2", text: "How are you?" },
  ],
};

function harness(options: {
  verifyError?: ApiError;
  failures?: Map<string, ApiError>;
} = {}) {
  const calls: Array<{ task: "translation"; input: unknown }> = [];
  const order: string[] = [];
  const service = createTranslationServiceForTests({
    verifyAudioUpload: async input => {
      order.push("verify");
      assert.deepEqual(input, { publicId, ownerToken });
      if (options.verifyError) throw options.verifyError;
      return {};
    },
    runWorkersAi: async (task, input) => {
      calls.push({ task, input });
      order.push(`translate:${(input as { text: string }).text}`);
      const text = (input as { text: string }).text;
      const failure = options.failures?.get(text);
      if (failure) throw failure;
      return { translated_text: `vi:${text}` };
    },
  });
  return { service, calls, order };
}

test("translation schema bounds segment IDs/text and rejects duplicate or extra fields", () => {
  assert.equal(translationRequestSchema.safeParse(valid).success, true);
  assert.equal(translationRequestSchema.safeParse({
    ...valid,
    segments: [{ id: "same", text: "One" }, { id: "same", text: "Two" }],
  }).success, false);
  assert.equal(translationRequestSchema.safeParse({
    ...valid,
    segments: [{ id: "segment-1", text: "a".repeat(1_001) }],
  }).success, false);
  assert.equal(translationRequestSchema.safeParse({ ...valid, segments: [...valid.segments, ...valid.segments, valid.segments[0]] }).success, false);
  assert.equal(translationRequestSchema.safeParse({ ...valid, arbitraryUrl: "https://example.invalid" }).success, false);
  assert.equal(translationRequestSchema.safeParse({ ...valid, segments: [{ ...valid.segments[0], timestamp: 12 }] }).success, false);
});

test("verifies asset ownership before making serial English-to-Vietnamese model calls and preserves IDs", async () => {
  const h = harness();
  const result = await h.service.translateSegments(valid);
  assert.deepEqual(h.order, ["verify", "translate:Hello there.", "translate:How are you?"]);
  assert.deepEqual(h.calls.map(call => call.input), [
    { text: "Hello there.", source_lang: "en", target_lang: "vi" },
    { text: "How are you?", source_lang: "en", target_lang: "vi" },
  ]);
  assert.deepEqual(result.results, [
    { id: "segment-1", translatedText: "vi:Hello there.", status: "completed" },
    { id: "segment-2", translatedText: "vi:How are you?", status: "completed" },
  ]);
});

test("authorization failure is propagated before any translation call", async () => {
  const h = harness({ verifyError: new ApiError("ASSET_NOT_FOUND", "Not found", 404) });
  await assert.rejects(h.service.translateSegments(valid), (error: unknown) => error instanceof ApiError && error.status === 404);
  assert.deepEqual(h.order, ["verify"]);
  assert.equal(h.calls.length, 0);
});

test("a segment provider error does not discard earlier or later successes", async () => {
  const h = harness({ failures: new Map([["How are you?", new ApiError("PROVIDER_ERROR", "Temporary model error", 502)]]) });
  const result = await h.service.translateSegments({
    ...valid,
    segments: [
      ...valid.segments,
      { id: "segment-3", text: "Goodbye." },
    ],
  });
  assert.deepEqual(result.results, [
    { id: "segment-1", translatedText: "vi:Hello there.", status: "completed" },
    { id: "segment-2", status: "error", error: { code: "PROVIDER_ERROR", message: "Temporary model error" } },
    { id: "segment-3", translatedText: "vi:Goodbye.", status: "completed" },
  ]);
  assert.equal(h.calls.length, 3);
});

test("quota, rate limit, and configuration errors stop the remaining batch without more calls", async () => {
  for (const failure of [
    new ApiError("PROVIDER_QUOTA_EXCEEDED", "Daily quota reached", 429),
    new ApiError("PROVIDER_RATE_LIMIT", "Rate limited", 429),
    new ApiError("CONFIGURATION_ERROR", "Model configuration is unavailable", 503),
    new ApiError("PROVIDER_REQUEST_REJECTED", "The configured model rejected the request", 422),
  ]) {
    const h = harness({ failures: new Map([["Hello there.", failure]]) });
    const result = await h.service.translateSegments({
      ...valid,
      segments: [...valid.segments, { id: "segment-3", text: "Goodbye." }],
    });
    assert.equal(h.calls.length, 1);
    assert.deepEqual(result.results.map(segment => segment.id), ["segment-1", "segment-2", "segment-3"]);
    assert.ok(result.results.every(segment => segment.status === "error" && segment.error.code === failure.code));
  }
});

test("includes asset verification in the wall-clock budget and skips provider calls without 55 seconds remaining", async () => {
  let now = 0;
  let modelCalls = 0;
  const service = createTranslationServiceForTests({
    now: () => now,
    verifyAudioUpload: async () => { now = 135_001; },
    runWorkersAi: async () => { modelCalls += 1; return { translated_text: "too late" }; },
  });

  const result = await service.translateSegments({
    ...valid,
    segments: [...valid.segments, { id: "segment-3", text: "Goodbye." }],
  });

  assert.equal(modelCalls, 0);
  assert.ok(result.results.every(segment => segment.status === "error" && segment.error.code === "TRANSLATION_TIME_BUDGET"));
});

test("keeps completed translations and does not start another call below the minimum remainder", async () => {
  let now = 0;
  let modelCalls = 0;
  const service = createTranslationServiceForTests({
    now: () => now,
    verifyAudioUpload: async () => { now = 20_000; },
    runWorkersAi: async (_task, input) => {
      modelCalls += 1;
      now += 60_000;
      return { translated_text: `vi:${(input as { text: string }).text}` };
    },
  });

  const result = await service.translateSegments({
    ...valid,
    segments: [...valid.segments, { id: "segment-3", text: "Goodbye." }],
  });

  assert.equal(modelCalls, 2);
  assert.deepEqual(result.results, [
    { id: "segment-1", translatedText: "vi:Hello there.", status: "completed" },
    { id: "segment-2", translatedText: "vi:How are you?", status: "completed" },
    {
      id: "segment-3",
      status: "error",
      error: {
        code: "TRANSLATION_TIME_BUDGET",
        message: "Đã gần hết thời gian xử lý lượt dịch. Các đoạn còn lại được giữ lại để thử ở lượt sau.",
      },
    },
  ]);
});

test("route rejects cross-origin requests and invalid bodies before touching providers", async () => {
  const crossOrigin = await POST(new Request("http://localhost:3000/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://attacker.invalid" },
    body: JSON.stringify(valid),
  }));
  assert.equal(crossOrigin.status, 403);

  const invalidBody = await POST(new Request("http://localhost:3000/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
    body: JSON.stringify({ ...valid, segments: [{ id: "duplicate", text: "One" }, { id: "duplicate", text: "Two" }] }),
  }));
  assert.equal(invalidBody.status, 422);
  assert.equal(invalidBody.headers.get("cache-control"), "no-store");
});
