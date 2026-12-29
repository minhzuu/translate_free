import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "@/lib/api-error";
import { planTranscriptionChunks } from "@/lib/transcription-core";
import { createTranscriptionServiceForTests } from "@/services/transcription";
import type { TranscriptionChunkRequest } from "@/lib/transcription-schemas";
import type { CloudinaryAudioAsset } from "@/types/cloudinary";

const publicId = "audio-translator/123e4567-e89b-42d3-a456-426614174000";
const ownerToken = `${"a".repeat(48)}.${"b".repeat(43)}`;
const asset: CloudinaryAudioAsset = {
  assetId: "asset-123", publicId, version: 7, resourceType: "video", format: "mp3",
  duration: 30, bytes: 2_000_000, deliveryType: "authenticated",
};

function makeWave(duration: number, sampleRate = 16_000, channels = 1, firstSample = 1): Uint8Array {
  const blockAlign = channels * 2;
  const dataBytes = Math.floor(duration * sampleRate * blockAlign);
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) bytes[offset + index] = text.charCodeAt(index);
  };
  write(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); write(8, "WAVE");
  write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, channels, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); write(36, "data"); view.setUint32(40, dataBytes, true);
  if (dataBytes > 0) view.setInt16(44, firstSample, true);
  return bytes;
}

function request(chunkIndex = 1): TranscriptionChunkRequest {
  return { publicId, ownerToken, chunkIndex, language: "en" };
}
function hasCode(code: string) {
  return (error: unknown) => error instanceof ApiError && error.code === code;
}

function harness(options: {
  wav?: Uint8Array;
  contentLength?: string;
  transcript?: { text: string; segments: Array<{ start: number; end: number; text: string }> };
  url?: string;
  fetchError?: Error;
} = {}) {
  const chunks = planTranscriptionChunks(asset.duration);
  const wav = options.wav ?? makeWave(chunks[1].end - chunks[1].start);
  let urlOptions: Record<string, unknown> | undefined;
  let fetchOptions: RequestInit | undefined;
  let modelInput: unknown;
  let providerCalls = 0;
  let modelCalls = 0;
  const provider = { url: (_id: string, opts: Record<string, unknown>) => {
    urlOptions = opts;
    return options.url ?? "https://res.cloudinary.com/test/video/authenticated/s--sig--/v7/audio-translator/123e4567-e89b-42d3-a456-426614174000.wav";
  } };
  const service = createTranscriptionServiceForTests({
    verifyAudioUpload: async input => {
      assert.deepEqual(input, { publicId, ownerToken });
      return { asset, playback: { url: "https://unused.invalid", expiresAt: "2026-12-29T00:00:00.000Z" } };
    },
    getCloudinary: () => provider as never,
    getEnvironment: () => ({ CLOUDINARY_CLOUD_NAME: "test" }) as never,
    fetch: async (_url, init) => {
      fetchOptions = init;
      providerCalls += 1;
      if (options.fetchError) throw options.fetchError;
      const body = new ArrayBuffer(wav.byteLength);
      new Uint8Array(body).set(wav);
      return new Response(body, {
        status: 200,
        headers: options.contentLength ? { "Content-Length": options.contentLength } : undefined,
      });
    },
    runWorkersAi: async (_task, input) => {
      modelInput = input;
      modelCalls += 1;
      return options.transcript ?? { text: "hello there", segments: [{ start: 0.2, end: 0.8, text: "Hello there." }] };
    },
  });
  return {
    service,
    get urlOptions() { return urlOptions; },
    get fetchOptions() { return fetchOptions; },
    get modelInput() { return modelInput; },
    get providerCalls() { return providerCalls; },
    get modelCalls() { return modelCalls; },
  };
}

test("transcribes one verified, version-pinned Cloudinary WAV chunk", async () => {
  const h = harness();
  const result = await h.service.transcribeAudioChunk(request());
  assert.equal(h.providerCalls, 1);
  assert.equal(h.modelCalls, 1);
  assert.deepEqual(h.fetchOptions && {
    method: h.fetchOptions.method, redirect: h.fetchOptions.redirect, cache: h.fetchOptions.cache,
  }, { method: "GET", redirect: "error", cache: "no-store" });
  const transform = h.urlOptions?.transformation as Record<string, unknown>;
  assert.equal(h.urlOptions?.resource_type, "video");
  assert.equal(h.urlOptions?.type, "authenticated");
  assert.equal(h.urlOptions?.format, "wav");
  assert.equal(h.urlOptions?.sign_url, true);
  assert.equal(h.urlOptions?.analytics, false);
  assert.equal(h.urlOptions?.version, "7");
  assert.deepEqual(transform, { start_offset: 27, duration: 3, audio_frequency: 16_000, flags: ["mono", "no_stream"] });
  assert.equal(result.chunk.index, 1);
  assert.equal(result.totalChunks, 2);
  assert.equal(result.assetId, "asset-123");
  assert.equal(result.assetVersion, 7);
  assert.equal(result.segments[0].start, 27.2);
  assert.equal(result.segments[0].end, 27.8);
  const sent = h.modelInput as { audio: string; task: string; language: string };
  assert.equal(Buffer.from(sent.audio, "base64").byteLength, makeWave(3).byteLength);
  assert.equal(sent.task, "transcribe");
  assert.equal(sent.language, "en");
});

test("rejects an unplanned chunk before CDN or Workers AI calls", async () => {
  const h = harness();
  await assert.rejects(h.service.transcribeAudioChunk(request(2)), hasCode("TRANSCRIPTION_CHUNK_NOT_FOUND"));
  assert.equal(h.providerCalls, 0);
  assert.equal(h.modelCalls, 0);
});

test("rejects unexpected Cloudinary hosts before making a request", async () => {
  const h = harness({ url: "https://redirector.invalid/audio" });
  await assert.rejects(h.service.transcribeAudioChunk(request()), hasCode("CLOUDINARY_UNAVAILABLE"));
  assert.equal(h.providerCalls, 0);
  assert.equal(h.modelCalls, 0);
});

test("maps a Cloudinary timeout to a transient timeout without calling Workers AI", async () => {
  const h = harness({ fetchError: new DOMException("timeout", "TimeoutError") });
  await assert.rejects(h.service.transcribeAudioChunk(request()), hasCode("AUDIO_SOURCE_TIMEOUT"));
  assert.equal(h.modelCalls, 0);
});

test("rejects a stereo, wrong-rate, or whole-file WAV before Workers AI", async () => {
  for (const wav of [makeWave(3, 16_000, 2), makeWave(3, 22_050), makeWave(30)]) {
    const h = harness({ wav });
    await assert.rejects(h.service.transcribeAudioChunk(request()), hasCode("AUDIO_CHUNK_INVALID"));
    assert.equal(h.modelCalls, 0);
  }
});

test("caps declared and streamed CDN bytes before provider upload", async () => {
  const actualTooLarge = harness({ wav: new Uint8Array(1_048_577) });
  await assert.rejects(actualTooLarge.service.transcribeAudioChunk(request()), hasCode("AUDIO_CHUNK_TOO_LARGE"));
  assert.equal(actualTooLarge.modelCalls, 0);

  const declaredTooLarge = harness({ contentLength: "1048577" });
  await assert.rejects(declaredTooLarge.service.transcribeAudioChunk(request()), hasCode("AUDIO_CHUNK_TOO_LARGE"));
  assert.equal(declaredTooLarge.modelCalls, 0);
});

test("skips Workers AI for digital silence after validating duration and WAV format", async () => {
  const silence = harness({ wav: makeWave(3, 16_000, 1, 0) });
  const result = await silence.service.transcribeAudioChunk(request());
  assert.equal(silence.providerCalls, 1);
  assert.equal(silence.modelCalls, 0);
  assert.deepEqual(result, {
    chunk: { id: "chunk-1-27000-30000", index: 1, start: 27, end: 30 },
    segments: [],
    totalChunks: 2,
    assetId: "asset-123",
    assetVersion: 7,
    duration: 30,
  });

  const quietNonzeroAudio = harness({ wav: makeWave(3, 16_000, 1, 1) });
  await quietNonzeroAudio.service.transcribeAudioChunk(request());
  assert.equal(quietNonzeroAudio.modelCalls, 1);
});

test("rejects transcript text without timestamps but accepts an empty provider result", async () => {
  const missing = harness({ transcript: { text: "Spoken words.", segments: [] } });
  await assert.rejects(missing.service.transcribeAudioChunk(request()), hasCode("TRANSCRIPT_TIMESTAMPS_MISSING"));
  const outOfRange = harness({ transcript: { text: "Spoken words.", segments: [{ start: 30, end: 31, text: "Outside chunk." }] } });
  await assert.rejects(outOfRange.service.transcribeAudioChunk(request()), hasCode("TRANSCRIPT_TIMESTAMPS_MISSING"));
  const empty = harness({ transcript: { text: "", segments: [] } });
  assert.deepEqual((await empty.service.transcribeAudioChunk(request())).segments, []);
  assert.equal(empty.modelCalls, 1);
});
