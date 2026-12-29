import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { requestTranslationBatch, TranslationRequestError } from "@/lib/translation-client";
import type { UploadRecord } from "@/types/upload";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const record = {
  publicId: "audio-translator/00000000-0000-4000-8000-000000000000",
  ownerToken: "unit-test-capability",
} as UploadRecord;
const batch = [{ id: "segment-1", text: "Hello there." }];

test("translation client sends the owned asset and one bounded segment batch", async () => {
  let input: unknown;
  globalThis.fetch = async (_url, init) => {
    input = JSON.parse(String(init?.body));
    return Response.json({ results: [{ id: "segment-1", translatedText: "Xin chào.", status: "completed" }] });
  };
  const result = await requestTranslationBatch(record, batch);
  assert.deepEqual(input, { publicId: record.publicId, ownerToken: record.ownerToken, segments: batch });
  assert.deepEqual(result, [{ id: "segment-1", translatedText: "Xin chào.", status: "completed" }]);
});

test("per-segment failures are returned for the caller to preserve and retry", async () => {
  globalThis.fetch = async () => Response.json({ results: [{
    id: "segment-1", status: "error", error: { code: "PROVIDER_ERROR", message: "Thử lại sau." },
  }] });
  assert.deepEqual(await requestTranslationBatch(record, batch), [{
    id: "segment-1", status: "error", error: { code: "PROVIDER_ERROR", message: "Thử lại sau." },
  }]);
});

test("rejects invalid request batches before making a network call", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ results: [] }); };
  await assert.rejects(requestTranslationBatch(record, []), (error: unknown) => error instanceof TranslationRequestError && error.code === "INVALID_BATCH");
  await assert.rejects(requestTranslationBatch(record, Array.from({ length: 6 }, (_, index) => ({ id: `s-${index}`, text: "Hello" }))), (error: unknown) => error instanceof TranslationRequestError && error.code === "INVALID_BATCH");
  await assert.rejects(requestTranslationBatch(record, [{ id: "long", text: "x".repeat(1_001) }]), (error: unknown) => error instanceof TranslationRequestError && error.code === "INVALID_SEGMENT");
  assert.equal(calls, 0);
});

test("rejects results with missing, duplicate, or unrelated segment ids", async () => {
  for (const results of [
    [],
    [
      { id: "segment-1", translatedText: "Xin chào", status: "completed" },
      { id: "segment-1", translatedText: "Xin chào", status: "completed" },
    ],
    [{ id: "other", translatedText: "Xin chào", status: "completed" }],
  ]) {
    globalThis.fetch = async () => Response.json({ results });
    await assert.rejects(requestTranslationBatch(record, batch), (error: unknown) => error instanceof TranslationRequestError && error.code === "INVALID_RESPONSE");
  }
});

test("server errors are surfaced without automatic retry", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ error: { code: "PROVIDER_QUOTA_EXCEEDED", message: "Hết hạn mức hôm nay." } }, { status: 429 });
  };
  await assert.rejects(requestTranslationBatch(record, batch), (error: unknown) => error instanceof TranslationRequestError && error.code === "PROVIDER_QUOTA_EXCEEDED" && error.status === 429);
  assert.equal(calls, 1);
});
