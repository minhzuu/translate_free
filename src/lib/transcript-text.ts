import type { Segment } from "@/types/audio-project";

function timestamp(seconds: number): string {
  const milliseconds = Math.round(Math.max(0, seconds) * 1_000);
  const minutes = Math.floor(milliseconds / 60_000);
  return `${String(minutes).padStart(2, "0")}:${String(Math.floor(milliseconds / 1_000) % 60).padStart(2, "0")}.${String(milliseconds % 1_000).padStart(3, "0")}`;
}

/** On-screen text includes each segment's time range; clipboard text stays separate. */
export function timedTranscriptText(segments: readonly Pick<Segment, "originalText" | "start" | "end">[]): string {
  return segments.filter(segment => segment.originalText.trim()).map(segment =>
    `[${timestamp(segment.start)} → ${timestamp(segment.end)}]\n${segment.originalText.trim()}`,
  ).join("\n\n");
}

/** Builds plain spoken text without adding segment timing metadata. */
export function transcriptText(segments: readonly Pick<Segment, "originalText">[]): string {
  return segments
    .map(segment => segment.originalText.trim())
    .filter(Boolean)
    .join("\n\n");
}
