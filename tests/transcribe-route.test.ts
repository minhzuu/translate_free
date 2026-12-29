import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "@/app/api/transcribe/route";
import { transcriptionChunkRequestSchema } from "@/lib/transcription-schemas";

const valid = {
  publicId: "audio-translator/123e4567-e89b-42d3-a456-426614174000",
  ownerToken: `${"a".repeat(48)}.${"b".repeat(43)}`,
  chunkIndex: 0,
  language: "en" as const,
};

test("transcription request schema accepts capability metadata and rejects audio or URLs", () => {
  assert.equal(transcriptionChunkRequestSchema.safeParse(valid).success, true);
  assert.equal(transcriptionChunkRequestSchema.safeParse({ ...valid, audio: "AAAA" }).success, false);
  assert.equal(transcriptionChunkRequestSchema.safeParse({ ...valid, url: "https://example.invalid/audio" }).success, false);
  assert.equal(transcriptionChunkRequestSchema.safeParse({ ...valid, language: "vi" }).success, false);
  assert.equal(transcriptionChunkRequestSchema.safeParse({ ...valid, chunkIndex: 0.5 }).success, false);
});

test("transcription route rejects a cross-origin POST before processing its body", async () => {
  const response = await POST(new Request("http://localhost:3000/api/transcribe", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://attacker.invalid" },
    body: JSON.stringify(valid),
  }));
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("cache-control"), "no-store");
});
