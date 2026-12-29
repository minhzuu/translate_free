import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ApiError } from "@/lib/api-error";
import { assetAccessRequestSchema, audioUploadRequestSchema } from "@/lib/cloudinary-schemas";
import { createCloudinaryAudioServiceForTests } from "@/services/cloudinary";
import { MAX_AUDIO_BYTES } from "@/lib/limits";
import { verifyAssetCapability } from "@/lib/asset-capability";

const TOKEN_SECRET = "test-asset-token-secret-with-at-least-32-bytes";
const NOW = Date.UTC(2026, 11, 29, 12, 0, 0);
const TEST_ENV = {
  CLOUDINARY_CLOUD_NAME: "demo",
  CLOUDINARY_API_KEY: "test-api-key",
  CLOUDINARY_API_SECRET: "test-api-secret",
  CLOUDINARY_UPLOAD_PRESET: "ml_default",
};

function makeProvider(options: { resource?: Record<string, unknown> | null; destroyResult?: unknown; resourceError?: unknown } = {}) {
  let currentResource = options.resource ?? null;
  let destroyResult: unknown = options.destroyResult ?? { result: "ok" };
  const calls = {
    signedParameters: null as Record<string, unknown> | null,
    resourceOptions: null as Record<string, unknown> | null,
    downloadOptions: null as Record<string, unknown> | null,
    downloadedFormat: null as string | null,
    destroyOptions: null as Record<string, unknown> | null,
    destroyCount: 0,
  };

  const provider = {
    utils: {
      api_sign_request(parameters: Record<string, unknown>) {
        calls.signedParameters = parameters;
        return "test-signature";
      },
      api_url(action: string, options: Record<string, unknown>) {
        assert.equal(action, "upload");
        assert.deepEqual(options, { resource_type: "video" });
        return "https://api.cloudinary.com/v1_1/demo/video/upload";
      },
      private_download_url(_publicId: string, format: string, options: Record<string, unknown>) {
        calls.downloadedFormat = format;
        calls.downloadOptions = options;
        return "https://api.cloudinary.com/v1_1/demo/video/download?signature=playback";
      },
    },
    api: {
      async resource(_publicId: string, resourceOptions: Record<string, unknown>) {
        calls.resourceOptions = resourceOptions;
        if (!currentResource) throw options.resourceError ?? Object.assign(new Error("not found"), { http_code: 404 });
        return currentResource;
      },
    },
    uploader: {
      async destroy(_publicId: string, options: Record<string, unknown>) {
        calls.destroyCount += 1;
        calls.destroyOptions = options;
        return destroyResult;
      },
    },
  };

  return {
    provider,
    calls,
    setResource(resource: Record<string, unknown> | null) { currentResource = resource; },
    setDestroyResult(result: unknown) { destroyResult = result; },
  };
}

function createService(provider: ReturnType<typeof makeProvider>, now = NOW) {
  let budgetCalls = 0;
  const service = createCloudinaryAudioServiceForTests({
    getCloudinary: () => provider.provider as never,
    getEnvironment: () => TEST_ENV,
    getAssetTokenSecret: () => TOKEN_SECRET,
    consumeProviderBudget: async () => { budgetCalls += 1; },
    now: () => now,
  });
  return { service, budgetCalls: () => budgetCalls };
}

async function issueUpload(service: ReturnType<typeof createService>["service"], name = "voice.m4a") {
  return service.createSignedAudioUpload({
    name,
    size: 128_000,
    type: name.endsWith(".mp3") ? "audio/mpeg" : name.endsWith(".wav") ? "audio/wav" : "audio/mp4",
    duration: 12,
  });
}

function makeResource(grant: { publicId: string; ownerToken: string }, format = "mp4") {
  const capability = verifyAssetCapability({
    publicId: grant.publicId,
    ownerToken: grant.ownerToken,
    secret: TOKEN_SECRET,
  });
  assert.ok(capability);
  return {
    asset_id: "cloudinary-asset-id",
    public_id: grant.publicId,
    resource_type: "video",
    type: "authenticated",
    asset_folder: "audio-translator",
    format,
    version: 17,
    bytes: 128_000,
    duration: 12,
    width: 0,
    height: 0,
    audio: { codec: "aac", bit_rate: 128_000 },
    context: { custom: { grant_id: capability.grantId } },
  };
}

describe("Cloudinary audio request schemas", () => {
  it("accepts MP3, WAV and M4A, including browser MIME fallbacks", () => {
    for (const [name, type] of [
      ["speech.mp3", "audio/mpeg"],
      ["speech.wav", ""],
      ["speech.m4a", "application/octet-stream"],
    ]) {
      assert.equal(audioUploadRequestSchema.safeParse({ name, size: MAX_AUDIO_BYTES, type, duration: 600 }).success, true);
    }
  });

  it("rejects unsupported extensions, MIME mismatches and over-limit metadata", () => {
    assert.equal(audioUploadRequestSchema.safeParse({ name: "clip.mp4", size: 100, type: "video/mp4", duration: 2 }).success, false);
    assert.equal(audioUploadRequestSchema.safeParse({ name: "clip.mp3", size: 100, type: "audio/wav", duration: 2 }).success, false);
    assert.equal(audioUploadRequestSchema.safeParse({ name: "clip.wav", size: MAX_AUDIO_BYTES + 1, type: "audio/wav", duration: 2 }).success, false);
    assert.equal(audioUploadRequestSchema.safeParse({ name: "clip.mp3", size: 100, type: "audio/mpeg", duration: 601 }).success, false);
    assert.equal(audioUploadRequestSchema.safeParse({ name: "clip.mp3", size: 100, type: "audio/mpeg", duration: 2, publicId: "other" }).success, false);
  });

  it("accepts access only for namespaced UUID IDs and bearer capabilities", () => {
    const good = {
      publicId: "audio-translator/00000000-0000-4000-8000-000000000000",
      ownerToken: `${"a".repeat(40)}.${"b".repeat(43)}`,
    };
    assert.equal(assetAccessRequestSchema.safeParse(good).success, true);
    assert.equal(assetAccessRequestSchema.safeParse({ ...good, publicId: "other/id" }).success, false);
  });
});

describe("Cloudinary audio service", () => {
  it("signs a direct upload with a locked authenticated preset, folder, format list and unique ID", async () => {
    const fake = makeProvider();
    const { service, budgetCalls } = createService(fake);
    const grant = await issueUpload(service);

    assert.match(grant.publicId, /^audio-translator\/[0-9a-f-]{36}$/i);
    assert.equal(grant.uploadUrl, "https://api.cloudinary.com/v1_1/demo/video/upload");
    assert.equal(grant.parameters.upload_preset, "ml_default");
    assert.equal(grant.parameters.asset_folder, "audio-translator");
    assert.equal(grant.parameters.public_id, grant.publicId);
    assert.equal(grant.parameters.type, "authenticated");
    assert.equal(grant.parameters.allowed_formats, "mp3,wav,m4a");
    assert.equal(grant.parameters.overwrite, "false");
    assert.equal(grant.parameters.use_filename, "false");
    assert.equal(grant.parameters.api_key, TEST_ENV.CLOUDINARY_API_KEY);
    assert.equal(grant.parameters.signature, "test-signature");
    assert.equal(Date.parse(grant.expiresAt), NOW + 60 * 60 * 1_000);
    const capability = verifyAssetCapability({ publicId: grant.publicId, ownerToken: grant.ownerToken, secret: TOKEN_SECRET });
    assert.ok(capability);
    assert.equal(grant.parameters.context, `app=translate-free|grant_id=${capability.grantId}`);
    assert.equal(budgetCalls(), 1);
    assert.ok(fake.calls.signedParameters);
    assert.equal("api_key" in fake.calls.signedParameters, false);
    assert.equal("signature" in fake.calls.signedParameters, false);
  });

  it("verifies authoritative provider details and returns an expiring authenticated playback URL", async () => {
    const fake = makeProvider();
    const { service, budgetCalls } = createService(fake);
    const grant = await issueUpload(service);
    fake.setResource(makeResource(grant));

    const verified = await service.verifyAudioUpload({ publicId: grant.publicId, ownerToken: grant.ownerToken });
    assert.deepEqual(verified.asset, {
      assetId: "cloudinary-asset-id",
      publicId: grant.publicId,
      version: 17,
      resourceType: "video",
      format: "m4a",
      duration: 12,
      bytes: 128_000,
      deliveryType: "authenticated",
    });
    assert.equal(verified.playback.url.startsWith("https://api.cloudinary.com/"), true);
    assert.equal(Date.parse(verified.playback.expiresAt), NOW + 15 * 60 * 1_000);
    assert.equal(fake.calls.downloadedFormat, "mp4");
    assert.equal(fake.calls.resourceOptions?.resource_type, "video");
    assert.equal(fake.calls.resourceOptions?.type, "authenticated");
    assert.equal(fake.calls.resourceOptions?.media_metadata, true);
    assert.equal(budgetCalls(), 2);
  });

  it("rejects and removes an owned video upload instead of treating it as audio", async () => {
    const fake = makeProvider();
    const { service } = createService(fake);
    const grant = await issueUpload(service);
    fake.setResource({
      ...makeResource(grant, "mp4"),
      width: 640,
      height: 360,
      video: { codec: "h264", bit_rate: 400_000 },
    });

    await assert.rejects(
      service.verifyAudioUpload({ publicId: grant.publicId, ownerToken: grant.ownerToken }),
      (error: unknown) => error instanceof ApiError && error.code === "ASSET_REJECTED_AND_REMOVED" && error.status === 422,
    );
    assert.equal(fake.calls.destroyCount, 1);
    assert.equal(fake.calls.destroyOptions?.type, "authenticated");
    assert.equal(fake.calls.destroyOptions?.resource_type, "video");
  });

  it("keeps an invalid asset record when Cloudinary cleanup fails", async () => {
    const fake = makeProvider({ destroyResult: { result: "error" } });
    const { service } = createService(fake);
    const grant = await issueUpload(service);
    fake.setResource({ ...makeResource(grant), bytes: MAX_AUDIO_BYTES + 1 });

    await assert.rejects(
      service.verifyAudioUpload({ publicId: grant.publicId, ownerToken: grant.ownerToken }),
      (error: unknown) => error instanceof ApiError && error.code === "ASSET_REJECTED_CLEANUP_FAILED" && error.status === 503,
    );
  });

  it("rejects authoritative oversized or overlong assets even when signed metadata was valid", async () => {
    for (const violation of [{ bytes: MAX_AUDIO_BYTES + 1 }, { duration: 601 }, { format: "pdf" }]) {
      const fake = makeProvider();
      const { service } = createService(fake);
      const grant = await issueUpload(service);
      fake.setResource({ ...makeResource(grant), ...violation });
      await assert.rejects(service.verifyAudioUpload(grant), (error: unknown) => error instanceof ApiError && error.code === "ASSET_REJECTED_AND_REMOVED" && error.status === 422);
      assert.equal(fake.calls.destroyCount, 1);
    }
  });

  it("does not delete a resource whose stored grant marker does not match the capability", async () => {
    const fake = makeProvider();
    const { service } = createService(fake);
    const grant = await issueUpload(service);
    fake.setResource({ ...makeResource(grant), context: { custom: { grant_id: "different-grant" } } });

    await assert.rejects(
      service.deleteAudioAsset({ publicId: grant.publicId, ownerToken: grant.ownerToken }),
      (error: unknown) => error instanceof ApiError && error.code === "ASSET_NOT_FOUND" && error.status === 404,
    );
    assert.equal(fake.calls.destroyCount, 0);
  });

  it("deletes only an authenticated asset owned by the bearer capability", async () => {
    const fake = makeProvider();
    const { service, budgetCalls } = createService(fake);
    const grant = await issueUpload(service, "voice.mp3");
    fake.setResource(makeResource(grant, "mp3"));

    assert.deepEqual(await service.deleteAudioAsset({ publicId: grant.publicId, ownerToken: grant.ownerToken }), { deleted: true });
    assert.equal(fake.calls.destroyCount, 1);
    assert.equal(budgetCalls(), 3);
  });

  it("does not reveal or serve a missing asset before its signed upload window settles", async () => {
    const fake = makeProvider();
    const { service } = createService(fake);
    const grant = await issueUpload(service, "voice.mp3");

    await assert.rejects(
      service.verifyAudioUpload({ publicId: grant.publicId, ownerToken: grant.ownerToken }),
      (error: unknown) => error instanceof ApiError && error.code === "UPLOAD_NOT_SETTLED" && error.status === 409,
    );
  });

  it("keeps early missing uploads for cleanup retry, then treats old 404s as idempotent deletes", async () => {
    const fake = makeProvider();
    const { service } = createService(fake);
    const grant = await issueUpload(service);

    await assert.rejects(
      service.deleteAudioAsset({ publicId: grant.publicId, ownerToken: grant.ownerToken }),
      (error: unknown) => error instanceof ApiError && error.code === "UPLOAD_NOT_SETTLED" && error.status === 409,
    );
  });

  it("allows a missing upload to be cleared after signature expiry and settle grace", async () => {
    const fake = makeProvider();
    let now = NOW;
    const { service } = createService(fake, now);
    const grant = await issueUpload(service);
    now = Date.parse(grant.expiresAt) + 5 * 60 * 1_000 + 1_000;
    const lateService = createService(fake, now).service;

    assert.deepEqual(await lateService.deleteAudioAsset({ publicId: grant.publicId, ownerToken: grant.ownerToken }), { deleted: true });
  });

  it("handles the real SDK nested 404 wrapper as an unsettled upload, not an outage", async () => {
    const fake = makeProvider({ resourceError: { request_options: {}, error: { http_code: 404, message: "not found" } } });
    const { service } = createService(fake);
    const grant = await issueUpload(service);
    await assert.rejects(service.verifyAudioUpload(grant), (error: unknown) => error instanceof ApiError && error.code === "UPLOAD_NOT_SETTLED" && error.status === 409);
    const late = createService(fake, NOW + 66 * 60 * 1_000).service;
    assert.deepEqual(await late.deleteAudioAsset(grant), { deleted: true });
  });

  it("normalizes nested provider rate-limit errors without exposing upstream details", async () => {
    const fake = makeProvider({ resourceError: { error: { http_code: 429, message: "private upstream details" } } });
    const { service } = createService(fake);
    const grant = await issueUpload(service);
    await assert.rejects(service.getAudioPlayback(grant), (error: unknown) => error instanceof ApiError && error.status === 429 && error.retryAfterSeconds === 60 && !error.message.includes("private"));
  });

  it("rejects a capability used against a different asset ID before reading Cloudinary", async () => {
    const fake = makeProvider();
    const { service } = createService(fake);
    const grant = await issueUpload(service);
    const otherPublicId = "audio-translator/00000000-0000-4000-8000-000000000000";

    await assert.rejects(
      service.getAudioPlayback({ publicId: otherPublicId, ownerToken: grant.ownerToken }),
      (error: unknown) => error instanceof ApiError && error.status === 404,
    );
    assert.equal(fake.calls.resourceOptions, null);
  });
});
