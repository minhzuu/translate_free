import assert from "node:assert/strict";
import test from "node:test";
import { exportTranscript, type TranscriptFormat, type TranscriptLanguage } from "@/lib/transcript-export";
import type { Segment } from "@/types/audio-project";

function segment(id: string, start: number, end: number, originalText: string, translatedText = ""): Segment {
  return { id, start, end, originalText, translatedText, status: "completed" };
}

const sample = [segment("one", 3.4, 5.27, "Hello there.", "Xin chào.")];

test("exports SRT, VTT, and TXT with rounded timestamp milliseconds", () => {
  assert.equal(exportTranscript(sample, "srt", "english"), "1\n00:00:03,400 --> 00:00:05,270\nHello there.");
  assert.equal(exportTranscript(sample, "vtt", "vietnamese"), "WEBVTT\n\n00:00:03.400 --> 00:00:05.270\nXin chào.");
  assert.equal(exportTranscript(sample, "txt", "both"), "00:00:03.400 - 00:00:05.270\nHello there.\nXin chào.");
});

test("exports only selected languages and omits empty subtitle cues", () => {
  const segments = [...sample, segment("two", 5.3, 6, "Next line.")];
  assert.equal(exportTranscript(segments, "srt", "vietnamese"), "1\n00:00:03,400 --> 00:00:05,270\nXin chào.");
  assert.match(exportTranscript(segments, "srt", "english"), /2\n00:00:05,300 --> 00:00:06,000\nNext line\./);
  const sparse = [segment("empty", 0, 1, "Untranslated."), segment("translated", 1, 2, "Hello.", "Xin chào.")];
  assert.equal(exportTranscript(sparse, "srt", "vietnamese"), "1\n00:00:01,000 --> 00:00:02,000\nXin chào.");
});

test("validates timestamp ordering after millisecond rounding", () => {
  assert.throws(() => exportTranscript([segment("bad", 1.0001, 1.0004, "bad")], "srt", "english"), /millisecond precision/);
  assert.throws(() => exportTranscript([segment("bad", 2, 1, "bad")], "vtt", "english"), /millisecond precision/);
  for (const [start, end] of [[-0.1, 1], [Number.NaN, 1], [0, Number.POSITIVE_INFINITY]]) {
    assert.throws(() => exportTranscript([segment("bad", start, end, "bad")], "txt", "english"), /finite, non-negative/);
  }
});

test("flattens injected cue boundaries and escapes WebVTT markup", () => {
  const malicious = [segment("bad", 0, 2, "<b>hi</b>\n\n00:00:20.000 --> 00:00:30.000", "A & B")];
  const vtt = exportTranscript(malicious, "vtt", "both");
  assert.equal(vtt, "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n&lt;b&gt;hi&lt;/b&gt; 00:00:20.000 --&gt; 00:00:30.000\nA &amp; B");
  assert.equal((vtt.match(/^\d{2}:\d{2}:\d{2}\.\d{3} --> \d{2}:\d{2}:\d{2}\.\d{3}$/gmu) ?? []).length, 1);
  assert.equal((exportTranscript(malicious, "srt", "english").match(/^\d+\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}$/gmu) ?? []).length, 1);
});

test("JSON is a transcript-only, versioned language projection", () => {
  const json = JSON.parse(exportTranscript(sample, "json", "both"));
  assert.deepEqual(json, {
    format: "translate-free-transcript",
    version: 1,
    language: "both",
    segments: [{ id: "one", start: 3.4, end: 5.27, english: "Hello there.", vietnamese: "Xin chào." }],
  });
  assert.equal(JSON.stringify(json).includes("assetId"), false);
  const english = JSON.parse(exportTranscript(sample, "json", "english"));
  assert.deepEqual(english.segments[0], { id: "one", start: 3.4, end: 5.27, text: "Hello there." });
});

test("writes a valid empty export for every supported format", () => {
  const formats: TranscriptFormat[] = ["srt", "vtt", "txt", "json"];
  const languages: TranscriptLanguage[] = ["english", "vietnamese", "both"];
  for (const format of formats) for (const language of languages) {
    const output = exportTranscript([], format, language);
    assert.equal(typeof output, "string");
    if (format === "vtt") assert.equal(output, "WEBVTT\n");
    if (format === "json") assert.deepEqual(JSON.parse(output).segments, []);
  }
});
