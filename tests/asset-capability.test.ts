import assert from "node:assert/strict";
import test from "node:test";
import { createAssetCapability, verifyAssetCapability } from "@/lib/asset-capability";

const secret = "test-secret-that-is-at-least-thirty-two-bytes-long";
const publicId = "audio-translator/00000000-0000-4000-8000-000000000000";

test("asset capabilities are signed and bound to exactly one Cloudinary public ID", () => {
  const issuedAt = 1_800_000_000;
  const { ownerToken, capability } = createAssetCapability({
    publicId,
    issuedAt,
    expectedFormat: "m4a",
    secret,
  });

  assert.equal(capability.publicId, publicId);
  assert.equal(capability.issuedAt, issuedAt);
  assert.equal(capability.expectedFormat, "m4a");
  assert.equal(verifyAssetCapability({ publicId, ownerToken, secret })?.grantId, capability.grantId);
  assert.equal(verifyAssetCapability({
    publicId: "audio-translator/00000000-0000-4000-8000-000000000001",
    ownerToken,
    secret,
  }), null);
});

test("capabilities stay valid independently of age until secret rotation or asset removal", () => {
  const { ownerToken } = createAssetCapability({
    publicId,
    issuedAt: 1,
    expectedFormat: "mp3",
    secret,
  });

  assert.ok(verifyAssetCapability({ publicId, ownerToken, secret }));
  assert.equal(verifyAssetCapability({ publicId, ownerToken, secret: `${secret}rotated` }), null);
});

test("capabilities reject tampering, malformed signatures, and weak secrets", () => {
  const { ownerToken } = createAssetCapability({
    publicId,
    issuedAt: 1_800_000_000,
    expectedFormat: "wav",
    secret,
  });
  const [payload, signature] = ownerToken.split(".");
  const alteredSignature = `${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`;

  assert.equal(verifyAssetCapability({ publicId, ownerToken: `${payload}.${alteredSignature}`, secret }), null);
  assert.equal(verifyAssetCapability({ publicId, ownerToken: "not-a-capability", secret }), null);
  assert.equal(verifyAssetCapability({ publicId, ownerToken, secret: "short" }), null);
  assert.throws(() => createAssetCapability({ publicId, issuedAt: 1, expectedFormat: "mp3", secret: "short" }));
});
