import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesTranslationSnapshot, pendingTranslationSegments, translationFailureStopsJob } from "@/lib/translation-state";
import type { Segment } from "@/types/audio-project";

function segment(id: string, originalText: string, translatedText: string, status: Segment["status"]): Segment {
  return { id, start: 0, end: 1, originalText, translatedText, status };
}

test("bulk selection includes unfinished empty targets and keeps manually entered Vietnamese", () => {
  const values = [
    segment("pending", "Hello", "", "pending"),
    segment("error", "Hi", "", "error"),
    segment("processing", "Morning", "", "processing"),
    segment("manual", "Changed source", "Bản dịch tôi đã sửa", "pending"),
    segment("done", "Done", "Xong", "completed"),
  ];
  assert.deepEqual(pendingTranslationSegments(values).map(value => value.id), ["pending", "error", "processing"]);
});

test("late translation results are rejected after either editable field changes", () => {
  const snapshot = { id: "one", originalText: "Hello", translatedText: "Xin chào" };
  assert.equal(matchesTranslationSnapshot(segment("one", "Hello", "Xin chào", "processing"), snapshot), true);
  assert.equal(matchesTranslationSnapshot(segment("one", "Hello again", "Xin chào", "pending"), snapshot), false);
  assert.equal(matchesTranslationSnapshot(segment("one", "Hello", "Chào bạn", "pending"), snapshot), false);
});

test("quota, shared rate limit, and configuration errors stop future batches", () => {
  assert.equal(translationFailureStopsJob("PROVIDER_QUOTA_EXCEEDED"), true);
  assert.equal(translationFailureStopsJob("RATE_LIMITED"), true);
  assert.equal(translationFailureStopsJob("CONFIGURATION_ERROR"), true);
  assert.equal(translationFailureStopsJob("TRANSLATION_TIME_BUDGET"), true);
  assert.equal(translationFailureStopsJob("PROVIDER_ERROR"), false);
});
