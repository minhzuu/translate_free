import "server-only";

import { randomUUID } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";
import { ApiError } from "@/lib/api-error";
import { createAssetCapability, verifyAssetCapability, type AssetCapability } from "@/lib/asset-capability";
import { audioFormatFromName, type AssetAccessRequest, type AudioUploadRequest } from "@/lib/cloudinary-schemas";
import { consumeProviderBudget } from "@/lib/provider-budget";
import { getAssetTokenSecret, getCloudinaryEnvironment } from "@/lib/env";
import { MAX_AUDIO_BYTES, MAX_AUDIO_DURATION_SECONDS } from "@/lib/limits";
import type {
  AudioPlayback,
  CloudinaryAudioAsset,
  SignedAudioUpload,
  VerifiedAudioUpload,
} from "@/types/cloudinary";

const AUDIO_FOLDER = "audio-translator";
const ALLOWED_FORMATS = "mp3,wav,m4a";
const SIGNATURE_VALIDITY_SECONDS = 60 * 60;
const UPLOAD_SETTLE_GRACE_SECONDS = 5 * 60;
const PLAYBACK_VALIDITY_SECONDS = 15 * 60;

type CloudinaryClient = typeof cloudinary;
type CloudinaryEnvironment = ReturnType<typeof getCloudinaryEnvironment>;

interface Dependencies {
  getCloudinary: () => CloudinaryClient;
  getEnvironment: () => CloudinaryEnvironment;
  getAssetTokenSecret: () => string;
  consumeProviderBudget: () => Promise<void>;
  now: () => number;
}

type Resource = Record<string, unknown>;

interface ValidatedAudio {
  asset: CloudinaryAudioAsset;
  providerFormat: string;
}

function toRecord(value: unknown): Resource | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Resource
    : null;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function isNotFound(error: unknown): boolean {
  const record = toRecord(error);
  const nested = toRecord(record?.error);
  return record?.http_code === 404 || record?.statusCode === 404 || record?.status === 404 || nested?.http_code === 404;
}

function asProviderError(error: unknown, code: string, message: string): ApiError {
  if (error instanceof ApiError) return error;
  const record = toRecord(error);
  if (record?.http_code === 429 || toRecord(record?.error)?.http_code === 429) {
    return new ApiError("CLOUDINARY_RATE_LIMIT", "Cloudinary đang giới hạn yêu cầu. Vui lòng thử lại sau.", 429, 60);
  }
  return new ApiError(code, message, 503);
}

function capabilityFor(
  request: AssetAccessRequest,
  getSecret: () => string,
): AssetCapability {
  const capability = verifyAssetCapability({
    publicId: request.publicId,
    ownerToken: request.ownerToken,
    secret: getSecret(),
  });
  if (!capability) throw new ApiError("ASSET_NOT_FOUND", "Audio không tồn tại hoặc quyền truy cập không hợp lệ.", 404);
  return capability;
}

function readContextGrantId(resource: Resource): string | null {
  const context = toRecord(resource.context);
  const custom = toRecord(context?.custom);
  return nonEmptyString(custom?.grant_id);
}

function isOwnedResource(resource: Resource, capability: AssetCapability): boolean {
  return resource.public_id === capability.publicId
    && resource.resource_type === "video"
    && readContextGrantId(resource) === capability.grantId;
}

function assertOwnedResource(resource: Resource, capability: AssetCapability) {
  if (!isOwnedResource(resource, capability)) {
    throw new ApiError("ASSET_NOT_FOUND", "Audio không tồn tại hoặc quyền truy cập không hợp lệ.", 404);
  }
}

function uploadMayStillBeInFlight(capability: AssetCapability, nowSeconds: number): boolean {
  return nowSeconds <= capability.issuedAt + SIGNATURE_VALIDITY_SECONDS + UPLOAD_SETTLE_GRACE_SECONDS;
}

function throwIfPendingUpload(capability: AssetCapability, nowSeconds: number): never | void {
  if (!uploadMayStillBeInFlight(capability, nowSeconds)) return;
  const retryAfter = Math.max(1, capability.issuedAt + SIGNATURE_VALIDITY_SECONDS + UPLOAD_SETTLE_GRACE_SECONDS - nowSeconds);
  throw new ApiError(
    "UPLOAD_NOT_SETTLED",
    "Upload có thể vẫn đang hoàn tất trên Cloudinary. Bản ghi được giữ lại để kiểm tra và thử xóa lại sau.",
    409,
    retryAfter,
  );
}

function getAudioMetadata(resource: Resource): Resource {
  return toRecord(resource.media_metadata) ?? {};
}

function validateAudioResource(resource: Resource, capability: AssetCapability): ValidatedAudio | null {
  const actualPublicId = nonEmptyString(resource.public_id);
  const assetId = nonEmptyString(resource.asset_id);
  const providerFormat = nonEmptyString(resource.format)?.toLowerCase() ?? null;
  const version = finiteNumber(resource.version);
  const bytes = finiteNumber(resource.bytes);
  const duration = finiteNumber(resource.duration);
  const deliveryType = resource.type;
  const assetFolder = nonEmptyString(resource.asset_folder);
  const metadata = getAudioMetadata(resource);
  const audioDetails = toRecord(metadata.audio) ?? toRecord(resource.audio) ?? {};
  const videoDetails = toRecord(metadata.video) ?? toRecord(resource.video) ?? {};
  const audioCodec = nonEmptyString(metadata.audio_codec)
    ?? nonEmptyString(audioDetails.codec)
    ?? nonEmptyString(resource.audio_codec);
  const videoCodec = nonEmptyString(metadata.codec)
    ?? nonEmptyString(metadata.video_codec)
    ?? nonEmptyString(videoDetails.codec)
    ?? nonEmptyString(resource.video_codec);
  const width = finiteNumber(resource.width) ?? 0;
  const height = finiteNumber(resource.height) ?? 0;
  const videoBitRate = finiteNumber(metadata.video_bit_rate)
    ?? finiteNumber(videoDetails.bit_rate)
    ?? finiteNumber(resource.video_bit_rate)
    ?? 0;
  const videoDuration = finiteNumber(metadata.video_duration)
    ?? finiteNumber(videoDetails.duration)
    ?? finiteNumber(resource.video_duration)
    ?? 0;

  if (
    actualPublicId !== capability.publicId
    || resource.resource_type !== "video"
    || deliveryType !== "authenticated"
    || assetFolder !== AUDIO_FOLDER
    || !assetId
    || !Number.isSafeInteger(version) || version! < 1
    || !Number.isSafeInteger(bytes) || bytes! < 1 || bytes! > MAX_AUDIO_BYTES
    || duration === null || duration <= 0 || duration > MAX_AUDIO_DURATION_SECONDS
    || !providerFormat
    || !audioCodec
    || videoCodec !== null
    || width > 0 || height > 0
    || videoBitRate > 0 || videoDuration > 0
  ) {
    return null;
  }

  const formatMatches = providerFormat === capability.expectedFormat
    || (capability.expectedFormat === "m4a" && providerFormat === "mp4");
  if (!formatMatches) return null;

  return {
    asset: {
      assetId,
      publicId: capability.publicId,
      version: version!,
      resourceType: "video",
      format: capability.expectedFormat,
      duration,
      bytes: bytes!,
      deliveryType: "authenticated",
    },
    providerFormat,
  };
}

function makePlayback(
  provider: CloudinaryClient,
  publicId: string,
  providerFormat: string,
  nowMilliseconds: number,
): AudioPlayback {
  const expiresAtSeconds = Math.floor(nowMilliseconds / 1_000) + PLAYBACK_VALIDITY_SECONDS;
  let url: string;
  try {
    url = provider.utils.private_download_url(publicId, providerFormat, {
      resource_type: "video",
      type: "authenticated",
      expires_at: expiresAtSeconds,
      attachment: false,
    });
    const parsed = new URL(url);
    if (
      parsed.protocol !== "https:"
      || !/^api(?:-(?:eu|ap))?\.cloudinary\.com$/i.test(parsed.hostname)
      || !parsed.pathname.startsWith("/v1_1/")
    ) throw new Error("Cloudinary returned an unexpected download URL.");
  } catch {
    throw new ApiError("PLAYBACK_UNAVAILABLE", "Không thể tạo liên kết phát audio lúc này.", 503);
  }

  return { url, expiresAt: new Date(expiresAtSeconds * 1_000).toISOString() };
}

function makeService(overrides: Partial<Dependencies> = {}) {
  const dependencies: Dependencies = {
    getCloudinary,
    getEnvironment: getCloudinaryEnvironment,
    getAssetTokenSecret,
    consumeProviderBudget,
    now: Date.now,
    ...overrides,
  };

  async function readResource(provider: CloudinaryClient, publicId: string): Promise<Resource | null> {
    try {
      const result: unknown = await provider.api.resource(publicId, {
        resource_type: "video",
        type: "authenticated",
        context: true,
        media_metadata: true,
      });
      const resource = toRecord(result);
      if (!resource) throw new ApiError("CLOUDINARY_UNAVAILABLE", "Không thể xác minh audio trên Cloudinary.", 503);
      return resource;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw asProviderError(error, "CLOUDINARY_UNAVAILABLE", "Không thể xác minh audio trên Cloudinary.");
    }
  }

  async function destroyOwnedResource(provider: CloudinaryClient, capability: AssetCapability): Promise<boolean> {
    await dependencies.consumeProviderBudget();
    try {
      const result: unknown = await provider.uploader.destroy(capability.publicId, {
        resource_type: "video",
        type: "authenticated",
        invalidate: true,
      });
      const response = toRecord(result);
      if (response?.result === "ok") return true;
      if (response?.result === "not found") {
        throwIfPendingUpload(capability, Math.floor(dependencies.now() / 1_000));
        return true;
      }
      return false;
    } catch (error) {
      if (isNotFound(error)) {
        throwIfPendingUpload(capability, Math.floor(dependencies.now() / 1_000));
        return true;
      }
      throw asProviderError(error, "CLOUDINARY_DELETE_FAILED", "Không thể xóa audio trên Cloudinary.");
    }
  }

  async function createSignedAudioUpload(input: AudioUploadRequest): Promise<SignedAudioUpload> {
    await dependencies.consumeProviderBudget();
    const expectedFormat = audioFormatFromName(input.name);
    if (!expectedFormat) throw new ApiError("INVALID_AUDIO", "Chỉ hỗ trợ file MP3, WAV và M4A.", 400);

    const environment = dependencies.getEnvironment();
    const provider = dependencies.getCloudinary();
    const timestamp = Math.floor(dependencies.now() / 1_000);
    const publicId = `${AUDIO_FOLDER}/${randomUUID()}`;
    const { ownerToken, capability } = createAssetCapability({
      publicId,
      issuedAt: timestamp,
      expectedFormat,
      secret: dependencies.getAssetTokenSecret(),
    });
    const signedParameters = {
      asset_folder: AUDIO_FOLDER,
      allowed_formats: ALLOWED_FORMATS,
      context: `app=translate-free|grant_id=${capability.grantId}`,
      overwrite: false,
      public_id: publicId,
      timestamp,
      type: "authenticated",
      upload_preset: environment.CLOUDINARY_UPLOAD_PRESET,
      use_filename: false,
      unique_filename: false,
    };

    let signature: string;
    let uploadUrl: string;
    try {
      signature = provider.utils.api_sign_request(signedParameters, environment.CLOUDINARY_API_SECRET);
      uploadUrl = provider.utils.api_url("upload", { resource_type: "video" });
      const parsedUploadUrl = new URL(uploadUrl);
      if (
        parsedUploadUrl.protocol !== "https:"
        || !/^api(?:-(?:eu|ap))?\.cloudinary\.com$/i.test(parsedUploadUrl.hostname)
        || !parsedUploadUrl.pathname.endsWith("/video/upload")
      ) throw new Error("Unexpected upload URL.");
    } catch {
      throw new ApiError("CLOUDINARY_UNAVAILABLE", "Không thể tạo chữ ký upload Cloudinary.", 503);
    }

    const parameters: Record<string, string> = {
      ...Object.fromEntries(Object.entries(signedParameters).map(([key, value]) => [key, String(value)])),
      api_key: environment.CLOUDINARY_API_KEY,
      signature,
    };
    const expiresAt = new Date((timestamp + SIGNATURE_VALIDITY_SECONDS) * 1_000).toISOString();
    return { publicId, ownerToken, uploadUrl, parameters, expiresAt };
  }

  async function verifyAudioUpload(input: AssetAccessRequest): Promise<VerifiedAudioUpload> {
    await dependencies.consumeProviderBudget();
    const capability = capabilityFor(input, dependencies.getAssetTokenSecret);
    const provider = dependencies.getCloudinary();
    const resource = await readResource(provider, capability.publicId);
    if (!resource) {
      throwIfPendingUpload(capability, Math.floor(dependencies.now() / 1_000));
      throw new ApiError("ASSET_NOT_FOUND", "Audio không tồn tại.", 404);
    }

    assertOwnedResource(resource, capability);
    const validated = validateAudioResource(resource, capability);
    if (!validated) {
      let removed = false;
      try {
        removed = await destroyOwnedResource(provider, capability);
      } catch (error) {
        if (error instanceof ApiError && [
          "UPLOAD_NOT_SETTLED",
          "RATE_LIMITED",
          "RATE_LIMIT_UNAVAILABLE",
          "CONFIGURATION_ERROR",
        ].includes(error.code)) throw error;
        throw new ApiError("ASSET_REJECTED_CLEANUP_FAILED", "File không hợp lệ chưa được xóa. Bản ghi được giữ lại để thử xóa lại.", 503);
      }
      if (removed) throw new ApiError("ASSET_REJECTED_AND_REMOVED", "File không hợp lệ đã bị xóa khỏi Cloudinary.", 422);
      throw new ApiError("ASSET_REJECTED_CLEANUP_FAILED", "File không hợp lệ chưa được xóa. Bản ghi được giữ lại để thử xóa lại.", 503);
    }

    const playback = makePlayback(provider, capability.publicId, validated.providerFormat, dependencies.now());
    return { asset: validated.asset, playback };
  }

  async function getAudioPlayback(input: AssetAccessRequest): Promise<AudioPlayback> {
    await dependencies.consumeProviderBudget();
    const capability = capabilityFor(input, dependencies.getAssetTokenSecret);
    const provider = dependencies.getCloudinary();
    const resource = await readResource(provider, capability.publicId);
    if (!resource) {
      throwIfPendingUpload(capability, Math.floor(dependencies.now() / 1_000));
      throw new ApiError("ASSET_NOT_FOUND", "Audio không tồn tại.", 404);
    }
    assertOwnedResource(resource, capability);
    const validated = validateAudioResource(resource, capability);
    if (!validated) throw new ApiError("ASSET_NOT_FOUND", "Audio không tồn tại hoặc không hợp lệ.", 404);
    return makePlayback(provider, capability.publicId, validated.providerFormat, dependencies.now());
  }

  async function deleteAudioAsset(input: AssetAccessRequest): Promise<{ deleted: true }> {
    await dependencies.consumeProviderBudget();
    const capability = capabilityFor(input, dependencies.getAssetTokenSecret);
    const provider = dependencies.getCloudinary();
    const resource = await readResource(provider, capability.publicId);
    if (!resource) {
      throwIfPendingUpload(capability, Math.floor(dependencies.now() / 1_000));
      return { deleted: true };
    }
    assertOwnedResource(resource, capability);
    if (!await destroyOwnedResource(provider, capability)) {
      throw new ApiError("CLOUDINARY_DELETE_FAILED", "Cloudinary chưa xác nhận xóa audio. Hãy thử lại.", 503);
    }
    return { deleted: true };
  }

  return { createSignedAudioUpload, verifyAudioUpload, getAudioPlayback, deleteAudioAsset };
}

export function getCloudinary() {
  const environment = getCloudinaryEnvironment();
  cloudinary.config({
    cloud_name: environment.CLOUDINARY_CLOUD_NAME,
    api_key: environment.CLOUDINARY_API_KEY,
    api_secret: environment.CLOUDINARY_API_SECRET,
    secure: true,
    timeout: 30_000,
  });
  return cloudinary;
}

/** Dependency injection keeps provider calls mockable in the functional tests. */
export function createCloudinaryAudioServiceForTests(overrides: Partial<Dependencies>) {
  return makeService(overrides);
}

const service = makeService();
export const createSignedAudioUpload = service.createSignedAudioUpload;
export const verifyAudioUpload = service.verifyAudioUpload;
export const getAudioPlayback = service.getAudioPlayback;
export const deleteAudioAsset = service.deleteAudioAsset;
