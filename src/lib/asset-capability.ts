import "server-only";

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { CloudinaryAudioFormat } from "@/types/cloudinary";

export interface AssetCapability {
  publicId: string;
  issuedAt: number;
  grantId: string;
  expectedFormat: CloudinaryAudioFormat;
}

const publicIdPattern = /^audio-translator\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const formatSet = new Set<CloudinaryAudioFormat>(["mp3", "wav", "m4a"]);

function createSignature(payload: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(payload, "utf8").digest();
}

function isCapabilityPayload(value: unknown): value is AssetCapability {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  const keys = Object.keys(payload).sort();
  if (keys.join(",") !== "expectedFormat,grantId,issuedAt,publicId") return false;

  return typeof payload.publicId === "string"
    && publicIdPattern.test(payload.publicId)
    && Number.isSafeInteger(payload.issuedAt)
    && (payload.issuedAt as number) > 0
    && typeof payload.grantId === "string"
    && uuidPattern.test(payload.grantId)
    && typeof payload.expectedFormat === "string"
    && formatSet.has(payload.expectedFormat as CloudinaryAudioFormat);
}

/** Creates a non-expiring bearer capability for exactly one server-issued asset ID. */
export function createAssetCapability(input: {
  publicId: string;
  issuedAt: number;
  expectedFormat: CloudinaryAudioFormat;
  secret: string;
}): { ownerToken: string; capability: AssetCapability } {
  if (!publicIdPattern.test(input.publicId)) throw new TypeError("Invalid Cloudinary public ID.");
  if (!Number.isSafeInteger(input.issuedAt) || input.issuedAt < 1) throw new TypeError("Invalid capability issue time.");
  if (!formatSet.has(input.expectedFormat)) throw new TypeError("Invalid audio format.");
  if (Buffer.byteLength(input.secret, "utf8") < 32) throw new TypeError("Asset token secret must contain at least 32 bytes.");

  const capability: AssetCapability = {
    publicId: input.publicId,
    issuedAt: input.issuedAt,
    grantId: randomUUID(),
    expectedFormat: input.expectedFormat,
  };
  const payload = Buffer.from(JSON.stringify(capability), "utf8").toString("base64url");
  const signature = createSignature(payload, input.secret).toString("base64url");
  return { ownerToken: `${payload}.${signature}`, capability };
}

/** Validates a capability without an expiry; token loss or secret rotation revokes access. */
export function verifyAssetCapability(input: {
  publicId: string;
  ownerToken: string;
  secret: string;
}): AssetCapability | null {
  if (!publicIdPattern.test(input.publicId) || Buffer.byteLength(input.secret, "utf8") < 32) return null;
  if (input.ownerToken.length > 2_048) return null;

  const separator = input.ownerToken.indexOf(".");
  if (separator < 1 || separator !== input.ownerToken.lastIndexOf(".")) return null;
  const payloadPart = input.ownerToken.slice(0, separator);
  const signaturePart = input.ownerToken.slice(separator + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(payloadPart) || !/^[A-Za-z0-9_-]+$/.test(signaturePart)) return null;

  let suppliedSignature: Buffer;
  let parsed: unknown;
  try {
    const payloadBytes = Buffer.from(payloadPart, "base64url");
    suppliedSignature = Buffer.from(signaturePart, "base64url");
    if (payloadBytes.toString("base64url") !== payloadPart || suppliedSignature.toString("base64url") !== signaturePart) return null;
    if (suppliedSignature.length !== 32) return null;
    parsed = JSON.parse(payloadBytes.toString("utf8"));
  } catch {
    return null;
  }

  const expectedSignature = createSignature(payloadPart, input.secret);
  if (!timingSafeEqual(expectedSignature, suppliedSignature)) return null;
  if (!isCapabilityPayload(parsed) || parsed.publicId !== input.publicId) return null;
  return parsed;
}
