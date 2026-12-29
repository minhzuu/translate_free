import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { requestTranscriptionChunk, TranscriptionRequestError } from "@/lib/transcription-client";
import type { UploadRecord } from "@/types/upload";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const record = { publicId: "audio-translator/00000000-0000-4000-8000-000000000000", ownerToken: "unit-test-capability" } as UploadRecord;

test("transcription client sends only asset capability and chunk selector, never arbitrary audio or URL", async () => {
  let input: unknown;
  globalThis.fetch = async (_url, init) => {
    input = JSON.parse(String(init?.body));
    return Response.json({ chunk: { id: "chunk-0-0-28000", index: 0, start: 0, end: 28 }, totalChunks: 1, assetId: "test", assetVersion: 1, duration: 28, segments: [] });
  };
  const result = await requestTranscriptionChunk(record, 0, new AbortController().signal);
  assert.deepEqual(input, { publicId: record.publicId, ownerToken: record.ownerToken, chunkIndex: 0, language: "en" });
  assert.equal(result.segments.length, 0);
});

test("quota, permanent access and configuration errors stop immediately without auto-retry", async () => {
  for (const [status, code] of [[429, "PROVIDER_QUOTA_EXCEEDED"], [429, "RATE_LIMITED"], [503, "CONFIGURATION_ERROR"], [503, "RATE_LIMIT_UNAVAILABLE"], [422, "PROVIDER_REQUEST_REJECTED"]] as const) {
    let calls = 0;
    globalThis.fetch = async () => { calls++; return Response.json({ error: { code, message: "Dừng và giữ tiến độ." } }, { status }); };
    await assert.rejects(requestTranscriptionChunk(record, 0, new AbortController().signal), (error: unknown) => error instanceof TranscriptionRequestError && error.code === code);
    assert.equal(calls, 1);
  }
});

test("cancellation interrupts retry backoff before a second provider request", async () => {
  let calls = 0;
  const controller = new AbortController();
  globalThis.fetch = async () => {
    calls++;
    setTimeout(() => controller.abort(), 10);
    return Response.json({ error: { code: "PROVIDER_TIMEOUT", message: "Thử lại sau." } }, { status: 504 });
  };
  await assert.rejects(requestTranscriptionChunk(record, 0, controller.signal), (error: unknown) => error instanceof Error && error.name === "AbortError");
  assert.equal(calls, 1);
});

test("invalid success payloads fail without saving fabricated transcript", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ text: "missing timestamps and identity" }); };
  await assert.rejects(requestTranscriptionChunk(record, 0, new AbortController().signal), (error: unknown) => error instanceof TranscriptionRequestError && error.code === "INVALID_RESPONSE");
  assert.equal(calls, 1);
});

test("transient failures retry with a finite ceiling and can recover on the next attempt", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return Response.json({ error: { code: "PROVIDER_ERROR", message: "Lỗi tạm thời." } }, { status: 502 });
    return Response.json({ chunk: { id: "chunk-0-0-28000", index: 0, start: 0, end: 28 }, totalChunks: 1, assetId: "test", assetVersion: 1, duration: 28, segments: [] });
  };
  await requestTranscriptionChunk(record, 0, new AbortController().signal);
  assert.equal(calls, 2);
  calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ error: { code: "PROVIDER_TIMEOUT", message: "Thử lại sau." } }, { status: 504 }); };
  await assert.rejects(requestTranscriptionChunk(record, 0, new AbortController().signal));
  assert.equal(calls, 3);
});

test("transient network failures use the same bounded retry path", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    if (++calls === 1) throw new TypeError("Network disconnected");
    return Response.json({ chunk: { id: "chunk-0-0-28000", index: 0, start: 0, end: 28 }, totalChunks: 1, assetId: "test", assetVersion: 1, duration: 28, segments: [] });
  };
  await requestTranscriptionChunk(record, 0, new AbortController().signal);
  assert.equal(calls, 2);
});
