import assert from "node:assert/strict";
import test from "node:test";
import { timedTranscriptText, transcriptText } from "@/lib/transcript-text";
import type { Segment } from "@/types/audio-project";

function segment(id: string, start: number, originalText: string, translatedText = "Xin chào."): Segment {
  return { id, start, end: start + 1, originalText, translatedText, status: "completed" };
}

test("joins trimmed original transcript chunks and ignores timing and translation fields", () => {
  const segments = [
    segment("one", 2.5, "  Hello there.  ", "Chào bạn."),
    segment("two", 9, "Next line."),
  ];

  assert.equal(transcriptText(segments), "Hello there.\n\nNext line.");
});

test("preserves clock-like words spoken in the audio", () => {
  assert.equal(transcriptText([segment("spoken-time", 44, "Meet me at 09:30 tomorrow.")]), "Meet me at 09:30 tomorrow.");
});

test("shows timestamp ranges in the transcript while copying only spoken text", () => {
  const segments = [segment("one", 2.5, "Hello."), segment("two", 62.125, "Meet at 09:30.")];
  assert.equal(timedTranscriptText(segments), "[00:02.500 → 00:03.500]\nHello.\n\n[01:02.125 → 01:03.125]\nMeet at 09:30.");
  assert.equal(transcriptText(segments), "Hello.\n\nMeet at 09:30.");
  assert.equal(timedTranscriptText([]), "");
});

test("omits empty chunks and returns an empty string when there is no spoken text", () => {
  assert.equal(transcriptText([segment("blank", 0, "  \n "), segment("text", 1, " Hello ")]), "Hello");
  assert.equal(transcriptText([]), "");
});
