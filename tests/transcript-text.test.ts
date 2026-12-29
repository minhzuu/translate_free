import assert from "node:assert/strict";
import test from "node:test";
import { transcriptText } from "@/lib/transcript-text";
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

test("omits empty chunks and returns an empty string when there is no spoken text", () => {
  assert.equal(transcriptText([segment("blank", 0, "  \n "), segment("text", 1, " Hello ")]), "Hello");
  assert.equal(transcriptText([]), "");
});
