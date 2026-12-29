import assert from "node:assert/strict";
import test from "node:test";
import { nextAudioCleanupAttempt } from "@/lib/audio-session";
import { UploadRequestError } from "@/lib/cloudinary-client";
import type { UploadRecord } from "@/types/upload";

const now = Date.parse("2026-12-30T10:00:00Z");
const record: UploadRecord = {
  id: "audio-translator/11111111-1111-4111-8111-111111111111",
  publicId: "audio-translator/11111111-1111-4111-8111-111111111111",
  ownerToken: "test-only-cleanup-capability", name: "lesson.wav", status: "cleanup-needed",
  createdAt: new Date(now).toISOString(), uploadExpiresAt: "2026-12-30T11:00:00Z",
};

test("automatic cleanup waits for upload settlement and respects provider cooldowns", () => {
  assert.equal(nextAudioCleanupAttempt(record, new UploadRequestError("pending", "UPLOAD_NOT_SETTLED", 409), now), Date.parse("2026-12-30T11:05:00Z"));
  assert.equal(nextAudioCleanupAttempt(record, new UploadRequestError("limited", "RATE_LIMITED", 429, 300), now), now + 300_000);
  assert.equal(nextAudioCleanupAttempt(record, new Error("network"), now), now + 60_000);
  const later = Date.parse("2026-12-30T12:00:00Z");
  assert.equal(nextAudioCleanupAttempt(record, new UploadRequestError("pending", "UPLOAD_NOT_SETTLED", 409), later), later + 60_000);
});
