import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_AUDIO_BYTES,
  MAX_AUDIO_DURATION_SECONDS,
  MAX_JSON_REQUEST_BYTES,
  MAX_PROVIDER_REQUESTS_PER_DAY,
  MAX_PROVIDER_REQUESTS_PER_MINUTE,
  MAX_TRANSLATION_SEGMENTS,
  MAX_TRANSLATION_TEXT_CHARS,
  TRANSCRIPTION_CHUNK_BYTES,
  TRANSCRIPTION_REQUEST_BYTES,
} from "@/lib/limits";

test("one base64 audio chunk fits the transcription request budget", () => {
  const encodedBytes = Math.ceil(TRANSCRIPTION_CHUNK_BYTES / 3) * 4;
  const audioEnvelopeAllowance = 4 * 1024;
  assert.ok(encodedBytes + audioEnvelopeAllowance <= TRANSCRIPTION_REQUEST_BYTES);
});

test("transcription JSON stays below the default Vercel function body limit", () => {
  const vercelDefaultRequestLimit = 4.5 * 1_000 * 1_000;
  assert.ok(TRANSCRIPTION_REQUEST_BYTES < vercelDefaultRequestLimit);
});

test("audio file and duration policies are positive and finite", () => {
  assert.ok(Number.isSafeInteger(MAX_AUDIO_BYTES) && MAX_AUDIO_BYTES > 0);
  assert.ok(Number.isFinite(MAX_AUDIO_DURATION_SECONDS) && MAX_AUDIO_DURATION_SECONDS > 0);
  assert.ok(TRANSCRIPTION_CHUNK_BYTES <= MAX_AUDIO_BYTES);
});

test("the largest supported translation batch fits the JSON request cap", () => {
  const translationBatch = Array.from({ length: MAX_TRANSLATION_SEGMENTS }, (_, index) => ({
    id: `segment-${index}`,
    start: index * 12,
    end: index * 12 + 8,
    text: "\u0000".repeat(MAX_TRANSLATION_TEXT_CHARS),
  }));
  const requestBytes = Buffer.byteLength(JSON.stringify({ segments: translationBatch }), "utf8");
  assert.ok(requestBytes <= MAX_JSON_REQUEST_BYTES, `${requestBytes} bytes exceeded JSON request budget`);
});

test("minute and daily provider budgets are positive and compatible", () => {
  assert.ok(MAX_PROVIDER_REQUESTS_PER_MINUTE > 0);
  assert.ok(MAX_PROVIDER_REQUESTS_PER_DAY > 0);
  assert.ok(MAX_PROVIDER_REQUESTS_PER_DAY <= MAX_PROVIDER_REQUESTS_PER_MINUTE * 60 * 24);
});
