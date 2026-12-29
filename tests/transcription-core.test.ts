import assert from "node:assert/strict";
import test from "node:test";
import { mergeTranscriptionChunks, normalizeChunkSegments, planTranscriptionChunks } from "@/lib/transcription-core";
import type { Segment } from "@/types/audio-project";
import type { CompletedTranscriptionChunk } from "@/types/transcription";

function segment(id: string, start: number, end: number, originalText: string): Segment {
  return { id, start, end, originalText, translatedText: "", status: "pending" };
}

test("plans deterministic overlapping chunks and omits a redundant final overlap", () => {
  const planned = planTranscriptionChunks(60);
  assert.deepEqual(planned, planTranscriptionChunks(60));
  assert.deepEqual(planned.map(chunk => [chunk.start, chunk.end]), [[0, 28], [27, 55], [54, 60]]);
  assert.deepEqual(planned.map(chunk => chunk.index), [0, 1, 2]);
  assert.equal(new Set(planned.map(chunk => chunk.id)).size, planned.length);
  assert.deepEqual(planTranscriptionChunks(28).map(chunk => [chunk.start, chunk.end]), [[0, 28]]);
  assert.deepEqual(planTranscriptionChunks(28.2).map(chunk => [chunk.start, chunk.end]), [[0, 28], [27, 28.2]]);
  const shortAudio = planTranscriptionChunks(5.158639)[0];
  assert.equal(shortAudio.end, 5.158639);
  assert.ok(normalizeChunkSegments([{ start: 0, end: 99, text: "tail" }], shortAudio, shortAudio.end)[0].end <= shortAudio.end);
  assert.throws(() => planTranscriptionChunks(0));
  assert.throws(() => planTranscriptionChunks(600.01));
  assert.throws(() => planTranscriptionChunks(Number.NaN));
});

test("normalizes chunk-relative timestamps, clamps bounds, and ignores unusable text", () => {
  const chunk = planTranscriptionChunks(40)[1];
  const result = normalizeChunkSegments([
    { start: -3, end: 2, text: "  Hello\n   there.  " },
    { start: 4, end: 90, text: " clipped " },
    { start: 4, end: 4, text: "zero length" },
    { start: 1, end: 2, text: "   " },
    { start: Number.NaN, end: 3, text: "bad start" },
  ], chunk, 40);

  assert.deepEqual(result.map(item => [item.start, item.end, item.originalText]), [
    [27, 29, "Hello there."],
    [31, 40, "clipped"],
  ]);
  assert.equal(result[0].translatedText, "");
  assert.equal(result[0].status, "pending");
  assert.equal(result[0].id, normalizeChunkSegments([
    { start: -3, end: 2, text: "  Hello\n   there.  " },
  ], chunk, 40)[0].id);
});

test("merges full and partial transcript repeats inside the one-second boundary overlap", () => {
  const chunks = planTranscriptionChunks(40);
  const results: CompletedTranscriptionChunk[] = [
    { chunkId: chunks[0].id, segments: [segment("old-full", 27.1, 28, "Hello there."), segment("old-part", 26.8, 28, "We should turn left.")] },
    { chunkId: chunks[1].id, segments: [segment("new-full", 27.2, 28.4, "hello there!"), segment("new-part", 27.2, 29.2, "Turn left at the next street.")] },
  ];

  assert.deepEqual(mergeTranscriptionChunks(results, 40, chunks).map(item => [item.originalText, item.start, item.end]), [
    ["We should turn left.", 26.8, 28],
    ["Hello there.", 27.1, 28.4],
    ["at the next street.", 28, 29.2],
  ]);
});

test("trims overlap repeated across two prior segments and preserves the unseen suffix", () => {
  const chunks = planTranscriptionChunks(40);
  const results: CompletedTranscriptionChunk[] = [
    { chunkId: chunks[0].id, segments: [
      segment("before-boundary", 20.6, 27.6, "a cup of coffee. Then I walk across the road toward the public library. A group of students"),
      segment("at-boundary", 27.6, 27.98, "are waiting."),
    ] },
    { chunkId: chunks[1].id, segments: [
      segment("after-boundary", 27, 32.64, "of students are waiting outside with their notebooks. They are preparing a project about"),
    ] },
  ];

  assert.deepEqual(mergeTranscriptionChunks(results, 40, chunks).map(item => [item.originalText, item.start, item.end]), [
    ["a cup of coffee. Then I walk across the road toward the public library. A group of students", 20.6, 27.6],
    ["are waiting.", 27.6, 27.98],
    ["outside with their notebooks. They are preparing a project about", 27.98, 32.64],
  ]);
});

test("deduplicates a timestamp overlap shorter than a video frame", () => {
  const chunks = planTranscriptionChunks(40);
  const results: CompletedTranscriptionChunk[] = [
    { chunkId: chunks[0].id, segments: [segment("short-overlap-old", 27.5, 27.52, "same words")] },
    { chunkId: chunks[1].id, segments: [segment("short-overlap-new", 27.5, 28.5, "same words again")] },
  ];
  assert.deepEqual(mergeTranscriptionChunks(results, 40, chunks).map(item => item.originalText), ["same words", "again"]);
});

test("keeps repeated words when timestamps do not overlap and clamps merged timestamps", () => {
  const chunks = planTranscriptionChunks(40);
  const results: CompletedTranscriptionChunk[] = [
    { chunkId: chunks[0].id, segments: [segment("before", 26, 26.8, "go ahead")] },
    { chunkId: chunks[1].id, segments: [
      segment("after", 27.1, 27.8, "go ahead"),
      segment("clamped", 39, 99, "final words"),
    ] },
  ];

  assert.deepEqual(mergeTranscriptionChunks(results, 40, chunks).map(item => [item.originalText, item.start, item.end]), [
    ["go ahead", 26, 26.8],
    ["go ahead", 27.1, 27.8],
    ["final words", 39, 40],
  ]);
});

test("silence produces a completed empty transcript", () => {
  const chunk = planTranscriptionChunks(5)[0];
  assert.deepEqual(normalizeChunkSegments([], chunk, 5), []);
  assert.deepEqual(mergeTranscriptionChunks([{ chunkId: chunk.id, segments: [] }], 5), []);
  assert.deepEqual(mergeTranscriptionChunks([], 0), []);
});
