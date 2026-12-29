import assert from "node:assert/strict";
import test from "node:test";
import { loadUploads, removeUpload, saveUpload } from "@/lib/upload-storage";
import type { UploadRecord } from "@/types/upload";

const publicId = "audio-translator/11111111-1111-4111-8111-111111111111";
const validRecord: UploadRecord = {
  id: publicId,
  publicId,
  ownerToken: "signed-owner-capability-1234567890",
  name: "lesson.m4a",
  createdAt: "2026-12-29T00:00:00.000Z",
  uploadExpiresAt: "2026-12-29T01:00:00.000Z",
  status: "pending",
};

test("rejects malformed ownership records before writing local storage", async () => {
  const invalid = { ...validRecord, id: "another-public-id" };
  await assert.rejects(saveUpload(invalid), /khôi phục upload không hợp lệ/i);
  await assert.rejects(removeUpload("other-user/private-asset"), /mã upload không hợp lệ/i);
});

test("does not persist uploaded records without verified Cloudinary metadata", async () => {
  await assert.rejects(saveUpload({ ...validRecord, status: "uploaded" }), /audio đã xác minh không hợp lệ/i);
  const malformedAsset = {
    assetId: "asset-id",
    publicId,
    version: 1,
    resourceType: "video",
    format: "mp4",
    duration: 30,
    bytes: 1000,
    deliveryType: "authenticated",
  } as unknown as NonNullable<UploadRecord["asset"]>;
  await assert.rejects(saveUpload({ ...validRecord, status: "uploaded", asset: malformedAsset }), /audio đã xác minh không hợp lệ/i);
});

test("does not start upload recovery when browser IndexedDB is unavailable", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  try {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
    await assert.rejects(saveUpload(validRecord), /không hỗ trợ lưu thông tin khôi phục/i);
    await assert.rejects(loadUploads(), /không hỗ trợ lưu thông tin khôi phục/i);
  } finally {
    if (original) Object.defineProperty(globalThis, "indexedDB", original);
    else delete (globalThis as Record<string, unknown>).indexedDB;
  }
});
