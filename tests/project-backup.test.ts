import assert from "node:assert/strict";
import test from "node:test";
import { createProjectBackup, MAX_PROJECT_BACKUP_BYTES, parseProjectBackup } from "@/lib/project-backup";
import { planTranscriptionChunks } from "@/lib/transcription-core";
import type { UploadRecord } from "@/types/upload";
import type { TranscriptionCheckpoint } from "@/types/transcription";

const publicId = "audio-translator/00000000-0000-4000-8000-000000000001";

function makeUpload(): UploadRecord {
  return {
    id: publicId,
    publicId,
    ownerToken: "private-recovery-capability-token",
    name: "lesson.mp3",
    createdAt: "2026-12-30T10:00:00.000Z",
    uploadExpiresAt: "2026-12-30T11:00:00.000Z",
    status: "uploaded",
    asset: {
      assetId: "cloudinary-asset-1",
      publicId,
      version: 17,
      resourceType: "video",
      format: "mp3",
      duration: 30,
      bytes: 120_000,
      deliveryType: "authenticated",
    },
  };
}

function makeCheckpoint(): TranscriptionCheckpoint {
  const chunks = planTranscriptionChunks(30);
  return {
    publicId,
    assetId: "cloudinary-asset-1",
    assetVersion: 17,
    duration: 30,
    language: "en",
    chunks,
    completedChunks: [{
      chunkId: chunks[0].id,
      segments: [{
        id: "segment-1",
        start: 1,
        end: 2,
        originalText: "Hello there.",
        translatedText: "Xin chào.",
        status: "completed",
      }],
    }],
    status: "processing",
    updatedAt: "2026-12-30T10:15:00.000Z",
  };
}

test("project backup round-trips the private recovery capability and pauses active checkpoints", () => {
  const restored = parseProjectBackup(createProjectBackup(makeUpload(), makeCheckpoint()));

  assert.deepEqual(restored.upload, makeUpload());
  assert.equal(restored.upload.ownerToken, "private-recovery-capability-token");
  assert.deepEqual(restored.checkpoint, { ...makeCheckpoint(), status: "paused" });
});

test("project backup supports uploads without a transcription checkpoint", () => {
  const upload: UploadRecord = { ...makeUpload(), status: "pending", asset: undefined };
  const restored = parseProjectBackup(createProjectBackup(upload));
  assert.equal(restored.upload.status, "pending");
  assert.equal(restored.upload.asset, undefined);
  assert.equal(restored.checkpoint, undefined);
});

test("project backup rejects unsupported versions and unknown fields", () => {
  const backup = JSON.parse(createProjectBackup(makeUpload())) as Record<string, unknown>;
  assert.throws(() => parseProjectBackup(JSON.stringify({ ...backup, version: 2 })), /không được hỗ trợ/);
  assert.throws(() => parseProjectBackup(JSON.stringify({ ...backup, accessToken: "unexpected" })), /không được hỗ trợ/);
});

test("project backup rejects a checkpoint for a different asset", () => {
  const checkpoint = { ...makeCheckpoint(), assetVersion: 16 };
  assert.throws(() => createProjectBackup(makeUpload(), checkpoint), /không khớp/);
});

test("project backup rejects duplicate segment IDs and timestamps outside the source", () => {
  const checkpoint = makeCheckpoint();
  const segment = checkpoint.completedChunks[0].segments[0];
  checkpoint.completedChunks[0].segments.push({ ...segment, start: 2, end: 3 });
  assert.throws(() => createProjectBackup(makeUpload(), checkpoint), /không hợp lệ/);

  const outOfRange = makeCheckpoint();
  outOfRange.completedChunks[0].segments[0].end = 31;
  assert.throws(() => createProjectBackup(makeUpload(), outOfRange), /không hợp lệ/);
});

test("project backup rejects invalid upload IDs, asset metadata, and extra upload fields", () => {
  const invalidId = { ...makeUpload(), publicId: "audio-translator/not-a-v4-uuid" };
  assert.throws(() => createProjectBackup(invalidId), /không hợp lệ/);

  const invalidAsset = makeUpload();
  invalidAsset.asset!.bytes = 0;
  assert.throws(() => createProjectBackup(invalidAsset), /không hợp lệ/);

  const backup = JSON.parse(createProjectBackup(makeUpload())) as { upload: Record<string, unknown> };
  backup.upload.extra = "unexpected";
  assert.throws(() => parseProjectBackup(JSON.stringify(backup)), /không được hỗ trợ/);
});

test("project backup rejects invalid checkpoints and malformed JSON", () => {
  const checkpoint = { ...makeCheckpoint(), completedChunks: [{ chunkId: "missing-chunk", segments: [] }] };
  assert.throws(() => createProjectBackup(makeUpload(), checkpoint), /không hợp lệ/);
  assert.throws(() => parseProjectBackup("{"), /JSON hợp lệ/);
});

test("project backup applies the 10 MiB size limit while importing and exporting", () => {
  assert.throws(() => parseProjectBackup(" ".repeat(MAX_PROJECT_BACKUP_BYTES + 1)), /10 MiB/);

  const checkpoint = makeCheckpoint();
  const repeated = "a".repeat(8_000);
  checkpoint.completedChunks = [{
    chunkId: checkpoint.chunks[0].id,
    segments: Array.from({ length: 660 }, (_, index) => ({
      id: `segment-${index}`,
      start: 1,
      end: 2,
      originalText: repeated,
      translatedText: repeated,
      status: "completed" as const,
    })),
  }];
  assert.throws(() => createProjectBackup(makeUpload(), checkpoint), /10 MiB/);
});
