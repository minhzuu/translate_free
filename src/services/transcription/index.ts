import "server-only";

import { ApiError } from "@/lib/api-error";
import { getCloudinaryEnvironment } from "@/lib/env";
import { MAX_AUDIO_DURATION_SECONDS, TRANSCRIPTION_CHUNK_BYTES } from "@/lib/limits";
import { normalizeChunkSegments, planTranscriptionChunks } from "@/lib/transcription-core";
import { getCloudinary, verifyAudioUpload } from "@/services/cloudinary";
import { runWorkersAi } from "@/services/cloudflare";
import type { AssetAccessRequest } from "@/lib/cloudinary-schemas";
import type { TranscriptionChunkRequest } from "@/lib/transcription-schemas";
import type { TranscriptionResult } from "@/lib/provider-schemas";
import type { TranscriptionChunk } from "@/types/transcription";
import type { Segment } from "@/types/audio-project";
import type { CloudinaryAudioAsset, VerifiedAudioUpload } from "@/types/cloudinary";

const WAVE_MAX_BYTES = TRANSCRIPTION_CHUNK_BYTES;
const WAVE_SAMPLE_RATE = 16_000;
const WAVE_CHANNELS = 1;
const WAVE_BITS_PER_SAMPLE = 16;
const MAX_DURATION_DIFFERENCE_SECONDS = 0.15;
const CDN_TIMEOUT_MS = 30_000;

type CloudinaryClient = ReturnType<typeof getCloudinary>;
type CloudinaryEnvironment = ReturnType<typeof getCloudinaryEnvironment>;

export interface TranscribedAudioChunk {
  chunk: TranscriptionChunk;
  segments: Segment[];
  totalChunks: number;
  assetId: string;
  assetVersion: number;
  duration: number;
}

interface Dependencies {
  verifyAudioUpload: (input: AssetAccessRequest) => Promise<VerifiedAudioUpload>;
  getCloudinary: () => CloudinaryClient;
  getEnvironment: () => CloudinaryEnvironment;
  runWorkersAi: (task: "transcription", input: unknown) => Promise<TranscriptionResult>;
  fetch: typeof fetch;
  planTranscriptionChunks: typeof planTranscriptionChunks;
  normalizeChunkSegments: typeof normalizeChunkSegments;
}

function invalidWave(message = "Không thể đọc đoạn audio đã chuẩn hóa."): never {
  throw new ApiError("AUDIO_CHUNK_INVALID", message, 422);
}

function parsePcmWave(bytes: Uint8Array, expectedDuration: number): boolean {
  if (bytes.byteLength < 44 || bytes.byteLength > WAVE_MAX_BYTES) invalidWave();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE") invalidWave();
  const riffEnd = view.getUint32(4, true) + 8;
  if (riffEnd !== bytes.byteLength) invalidWave();

  let format: { encoding: number; channels: number; sampleRate: number; byteRate: number; blockAlign: number; bits: number } | null = null;
  let dataBytes = 0;
  let silent = true;
  let offset = 12;
  while (offset + 8 <= riffEnd) {
    const chunkId = ascii(offset, 4);
    const size = view.getUint32(offset + 4, true);
    const content = offset + 8;
    const end = content + size;
    if (end > riffEnd) invalidWave();
    if (chunkId === "fmt ") {
      if (size < 16) invalidWave();
      format = {
        encoding: view.getUint16(content, true),
        channels: view.getUint16(content + 2, true),
        sampleRate: view.getUint32(content + 4, true),
        byteRate: view.getUint32(content + 8, true),
        blockAlign: view.getUint16(content + 12, true),
        bits: view.getUint16(content + 14, true),
      };
    }
    if (chunkId === "data") {
      dataBytes += size;
      for (let sampleByte = content; sampleByte < end; sampleByte += 1) {
        if (bytes[sampleByte] !== 0) { silent = false; break; }
      }
    }
    offset = end + size % 2;
  }
  if (offset !== riffEnd || !format || dataBytes < 1) invalidWave();
  const blockAlign = WAVE_CHANNELS * WAVE_BITS_PER_SAMPLE / 8;
  if (
    format.encoding !== 1 || format.channels !== WAVE_CHANNELS
    || format.sampleRate !== WAVE_SAMPLE_RATE || format.bits !== WAVE_BITS_PER_SAMPLE
    || format.blockAlign !== blockAlign || format.byteRate !== WAVE_SAMPLE_RATE * blockAlign
    || dataBytes % blockAlign !== 0
  ) invalidWave();
  const actualDuration = dataBytes / format.byteRate;
  if (actualDuration <= 0 || Math.abs(actualDuration - expectedDuration) > MAX_DURATION_DIFFERENCE_SECONDS) {
    invalidWave("Cloudinary không trả về đúng khoảng audio được yêu cầu.");
  }
  return silent;
}

async function readBoundedWave(response: Response, expectedDuration: number): Promise<{ bytes: Uint8Array; silent: boolean }> {
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new ApiError("AUDIO_SOURCE_UNAVAILABLE", "Không thể tải đoạn audio từ Cloudinary.", 503);
  }
  const declaredLength = response.headers.get("content-length");
  if (declaredLength !== null && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > WAVE_MAX_BYTES)) {
    await response.body?.cancel().catch(() => undefined);
    throw new ApiError("AUDIO_CHUNK_TOO_LARGE", "Đoạn audio vượt quá dung lượng cho phép.", 413);
  }
  if (!response.body) invalidWave();

  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > WAVE_MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new ApiError("AUDIO_CHUNK_TOO_LARGE", "Đoạn audio vượt quá dung lượng cho phép.", 413);
      }
      parts.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof ApiError) throw error;
    const timedOut = error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name);
    throw new ApiError(
      timedOut ? "AUDIO_SOURCE_TIMEOUT" : "AUDIO_SOURCE_UNAVAILABLE",
      timedOut ? "Tải đoạn audio mất quá nhiều thời gian." : "Không thể tải đoạn audio từ Cloudinary.",
      timedOut ? 504 : 503,
    );
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  const silent = parsePcmWave(bytes, expectedDuration);
  return { bytes, silent };
}

function createSignedChunkUrl(
  provider: CloudinaryClient,
  cloudName: string,
  asset: CloudinaryAudioAsset,
  chunk: TranscriptionChunk,
): string {
  try {
    const url = provider.url(asset.publicId, {
      resource_type: "video",
      type: "authenticated",
      format: "wav",
      secure: true,
      sign_url: true,
      analytics: false,
      version: String(asset.version),
      transformation: {
        start_offset: chunk.start,
        duration: chunk.end - chunk.start,
        audio_frequency: WAVE_SAMPLE_RATE,
        flags: ["mono", "no_stream"],
      },
    });
    const parsed = new URL(url);
    const expectedPrefix = `/${encodeURIComponent(cloudName)}/video/authenticated/`;
    if (
      parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "res.cloudinary.com"
      || parsed.username || parsed.password || !parsed.pathname.startsWith(expectedPrefix)
      || parsed.search || parsed.hash
    ) throw new Error("Unexpected Cloudinary CDN URL.");
    return url;
  } catch {
    throw new ApiError("CLOUDINARY_UNAVAILABLE", "Không thể tạo liên kết xử lý audio an toàn.", 503);
  }
}

function makeService(overrides: Partial<Dependencies> = {}) {
  const dependencies: Dependencies = {
    verifyAudioUpload,
    getCloudinary,
    getEnvironment: getCloudinaryEnvironment,
    runWorkersAi: (task, input) => runWorkersAi(task, input),
    fetch: globalThis.fetch,
    planTranscriptionChunks,
    normalizeChunkSegments,
    ...overrides,
  };

  async function transcribeAudioChunk(input: TranscriptionChunkRequest): Promise<TranscribedAudioChunk> {
    const { asset } = await dependencies.verifyAudioUpload({ publicId: input.publicId, ownerToken: input.ownerToken });
    if (
      asset.resourceType !== "video" || asset.deliveryType !== "authenticated"
      || !Number.isSafeInteger(asset.version) || asset.version < 1
      || !Number.isFinite(asset.duration) || asset.duration <= 0 || asset.duration > MAX_AUDIO_DURATION_SECONDS
    ) throw new ApiError("ASSET_NOT_FOUND", "Audio không tồn tại hoặc không hợp lệ.", 404);

    const chunks = dependencies.planTranscriptionChunks(asset.duration);
    const chunk = chunks[input.chunkIndex];
    if (!chunk) throw new ApiError("TRANSCRIPTION_CHUNK_NOT_FOUND", "Đoạn audio không tồn tại.", 404);
    const expectedDuration = chunk.end - chunk.start;
    if (expectedDuration <= 0 || expectedDuration > 28) {
      throw new ApiError("TRANSCRIPTION_PLAN_INVALID", "Không thể tạo đoạn audio hợp lệ.", 503);
    }

    const provider = dependencies.getCloudinary();
    const url = createSignedChunkUrl(provider, dependencies.getEnvironment().CLOUDINARY_CLOUD_NAME, asset, chunk);
    let response: Response;
    try {
      response = await dependencies.fetch(url, {
        method: "GET",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(CDN_TIMEOUT_MS),
      });
    } catch (error) {
      const timedOut = error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name);
      throw new ApiError(
        timedOut ? "AUDIO_SOURCE_TIMEOUT" : "AUDIO_SOURCE_UNAVAILABLE",
        timedOut ? "Tải đoạn audio mất quá nhiều thời gian." : "Không thể tải đoạn audio từ Cloudinary.",
        timedOut ? 504 : 503,
      );
    }

    const wave = await readBoundedWave(response, expectedDuration);
    if (wave.silent) {
      return {
        chunk,
        segments: [],
        totalChunks: chunks.length,
        assetId: asset.assetId,
        assetVersion: asset.version,
        duration: asset.duration,
      };
    }
    const result = await dependencies.runWorkersAi("transcription", {
      audio: Buffer.from(wave.bytes).toString("base64"),
      task: "transcribe",
      language: input.language,
    });
    const segments = dependencies.normalizeChunkSegments(result.segments, chunk, asset.duration);
    if (result.text.trim() && segments.length === 0) {
      throw new ApiError("TRANSCRIPT_TIMESTAMPS_MISSING", "Cloudflare trả về transcript nhưng thiếu mốc thời gian.", 502);
    }
    return {
      chunk,
      segments,
      totalChunks: chunks.length,
      assetId: asset.assetId,
      assetVersion: asset.version,
      duration: asset.duration,
    };
  }

  return { transcribeAudioChunk };
}

export function createTranscriptionServiceForTests(overrides: Partial<Dependencies>) {
  return makeService(overrides);
}

const service = makeService();
export const transcribeAudioChunk = service.transcribeAudioChunk;
