import type { Segment } from "@/types/audio-project";
import type { CompletedTranscriptionChunk, TranscriptionChunk } from "@/types/transcription";

export const TRANSCRIPTION_CHUNK_SECONDS = 28;
export const TRANSCRIPTION_OVERLAP_SECONDS = 1;
const MAX_DURATION_SECONDS = 600;

export interface RawTranscriptionSegment {
  start: number;
  end: number;
  text: string;
}

function roundMilliseconds(value: number) {
  return Math.round(value * 1_000) / 1_000;
}

function makeChunkId(index: number, start: number, end: number) {
  return `chunk-${index}-${Math.round(start * 1_000)}-${Math.round(end * 1_000)}`;
}

/** Returns stable, overlapping chunks that cover a validated source duration. */
export function planTranscriptionChunks(duration: number): TranscriptionChunk[] {
  if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_DURATION_SECONDS) {
    throw new Error("Thời lượng audio không hợp lệ để chia đoạn.");
  }

  const chunks: TranscriptionChunk[] = [];
  const step = TRANSCRIPTION_CHUNK_SECONDS - TRANSCRIPTION_OVERLAP_SECONDS;
  for (let start = 0, index = 0; start < duration; start += step, index += 1) {
    const end = Math.min(start + TRANSCRIPTION_CHUNK_SECONDS, duration);
    if (end <= start || (chunks.length > 0 && end <= chunks[chunks.length - 1].end)) break;
    chunks.push({
      id: makeChunkId(index, roundMilliseconds(start), end),
      index,
      start: roundMilliseconds(start),
      end,
    });
  }
  return chunks;
}

/** Maps Whisper's chunk-relative timestamps into safe absolute source timestamps. */
export function normalizeChunkSegments(
  rawSegments: RawTranscriptionSegment[],
  chunk: TranscriptionChunk,
  sourceDuration: number,
): Segment[] {
  if (
    !Array.isArray(rawSegments)
    || !Number.isFinite(sourceDuration)
    || sourceDuration <= 0
    || sourceDuration > MAX_DURATION_SECONDS
    || !Number.isFinite(chunk.start)
    || !Number.isFinite(chunk.end)
    || chunk.start < 0
    || chunk.end <= chunk.start
  ) {
    return [];
  }

  const chunkStart = Math.min(chunk.start, sourceDuration);
  const chunkEnd = Math.min(chunk.end, sourceDuration);
  const chunkDuration = chunkEnd - chunkStart;
  if (chunkDuration <= 0) return [];

  return rawSegments.flatMap((raw, index) => {
    if (!raw || !Number.isFinite(raw.start) || !Number.isFinite(raw.end) || typeof raw.text !== "string") {
      return [];
    }
    const text = raw.text.replace(/\s+/gu, " ").trim().slice(0, 10_000);
    const localStart = Math.max(0, Math.min(raw.start, chunkDuration));
    const localEnd = Math.max(0, Math.min(raw.end, chunkDuration));
    const start = Math.min(roundMilliseconds(chunkStart + localStart), sourceDuration);
    const end = Math.min(roundMilliseconds(chunkStart + localEnd), sourceDuration);
    if (!text || end <= start) return [];

    return [{
      id: `${chunk.id}-segment-${index}-${Math.round(start * 1_000)}`,
      start,
      end,
      originalText: text,
      translatedText: "",
      status: "pending" as const,
    }];
  });
}

interface WordToken {
  value: string;
  end: number;
}

function getWordTokens(text: string): WordToken[] {
  return Array.from(text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu), match => ({
    value: match[0].toLocaleLowerCase("en"),
    end: (match.index ?? 0) + match[0].length,
  }));
}

function tokenOverlap(previousText: string, nextText: string) {
  const previous = getWordTokens(previousText);
  const next = getWordTokens(nextText);
  const max = Math.min(previous.length, next.length);
  let matchCount = 0;
  for (let count = max; count > 0; count -= 1) {
    const suffix = previous.slice(-count).map(token => token.value);
    const prefix = next.slice(0, count).map(token => token.value);
    if (suffix.every((word, index) => word === prefix[index])) {
      matchCount = count;
      break;
    }
  }

  const normalizedPrevious = previous.map(token => token.value).join(" ");
  const normalizedNext = next.map(token => token.value).join(" ");
  const isFullDuplicate = !!normalizedPrevious && normalizedPrevious === normalizedNext;
  const minimum = previous.length === 1 || next.length === 1 ? 1 : 2;
  return matchCount >= minimum ? { count: matchCount, next, isFullDuplicate } : undefined;
}

function hasTimestampOverlap(previous: Segment, next: Segment, boundaryStart: number, boundaryEnd: number) {
  const overlapStart = Math.max(previous.start, next.start, boundaryStart);
  const overlapEnd = Math.min(previous.end, next.end, boundaryEnd);
  return overlapEnd - overlapStart > 0.001;
}

function parseChunkId(id: string): TranscriptionChunk | undefined {
  const match = /^chunk-(\d+)-(\d+)-(\d+)$/.exec(id);
  if (!match) return undefined;
  const [, indexText, startText, endText] = match;
  const index = Number(indexText);
  const start = Number(startText) / 1_000;
  const end = Number(endText) / 1_000;
  return Number.isSafeInteger(index) && end > start ? { id, index, start, end } : undefined;
}

interface MergedSegment {
  segment: Segment;
  chunkIndex: number;
}

/** Merges absolute-time chunks and removes repeated speech only inside chunk overlaps. */
export function mergeTranscriptionChunks(
  results: CompletedTranscriptionChunk[],
  sourceDuration: number,
  chunks?: TranscriptionChunk[],
): Segment[] {
  if (!Array.isArray(results) || !Number.isFinite(sourceDuration) || sourceDuration <= 0 || sourceDuration > MAX_DURATION_SECONDS) {
    return [];
  }
  const chunkById = new Map((chunks ?? []).map(chunk => [chunk.id, chunk]));
  const orderedResults = results
    .map(result => ({ result, chunk: chunkById.get(result.chunkId) ?? parseChunkId(result.chunkId) }))
    .filter((entry): entry is { result: CompletedTranscriptionChunk; chunk: TranscriptionChunk } => !!entry.chunk)
    .sort((left, right) => left.chunk.index - right.chunk.index);

  const merged: MergedSegment[] = [];
  const chunkByIndex = new Map(orderedResults.map(entry => [entry.chunk.index, entry.chunk]));
  for (const { result, chunk } of orderedResults) {
    const priorChunk = chunkByIndex.get(chunk.index - 1);
    const orderedSegments = Array.isArray(result.segments)
      ? [...result.segments].sort((left, right) => left.start - right.start)
      : [];
    for (const untrusted of orderedSegments) {
      if (
        !untrusted
        || !Number.isFinite(untrusted.start)
        || !Number.isFinite(untrusted.end)
        || typeof untrusted.originalText !== "string"
      ) continue;

      const start = Math.min(roundMilliseconds(Math.max(0, untrusted.start)), sourceDuration);
      const end = Math.min(roundMilliseconds(Math.max(0, untrusted.end)), sourceDuration);
      const text = untrusted.originalText.replace(/\s+/gu, " ").trim().slice(0, 10_000);
      if (!text || end <= start) continue;
      let next: Segment = {
        ...untrusted,
        start,
        end,
        originalText: text,
        translatedText: typeof untrusted.translatedText === "string" ? untrusted.translatedText : "",
      };

      if (priorChunk) {
        const boundaryStart = chunk.start;
        const boundaryEnd = Math.min(sourceDuration, priorChunk.end);
        if (boundaryEnd > boundaryStart) {
          const priorSegments = merged
            .filter(entry => entry.chunkIndex === chunk.index - 1 && hasTimestampOverlap(entry.segment, next, boundaryStart, boundaryEnd))
            .slice(-4);
          let passes = 0;
          let trimmed = true;
          while (trimmed && next.originalText && passes < 4) {
            trimmed = false;
            passes += 1;
            for (let priorIndex = priorSegments.length - 1; priorIndex >= 0; priorIndex -= 1) {
              const prior = priorSegments[priorIndex].segment;
              const overlap = tokenOverlap(prior.originalText, next.originalText);
              if (!overlap) continue;

              if (overlap.isFullDuplicate || overlap.count === overlap.next.length) {
                prior.end = Math.min(Math.max(prior.end, next.end), sourceDuration);
                next = { ...next, originalText: "" };
                break;
              }

              const consumed = overlap.next[overlap.count - 1];
              const remainingText = next.originalText.slice(consumed.end).replace(/^[\s,.;:!?…—–-]+/u, "");
              if (remainingText) {
                next = {
                  ...next,
                  start: Math.min(Math.max(next.start, prior.end), Math.max(next.start, next.end - 0.001)),
                  originalText: remainingText,
                };
                trimmed = true;
              } else {
                prior.end = Math.min(Math.max(prior.end, next.end), sourceDuration);
                next = { ...next, originalText: "" };
              }
              break;
            }
          }
        }
      }

      if (next.originalText && next.end > next.start) merged.push({ segment: next, chunkIndex: chunk.index });
    }
  }
  return merged.map(entry => entry.segment).sort((left, right) => left.start - right.start || left.end - right.end);
}
