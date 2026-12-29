import type { Segment } from "@/types/audio-project";

/** Builds plain spoken text without adding segment timing metadata. */
export function transcriptText(segments: readonly Pick<Segment, "originalText">[]): string {
  return segments
    .map(segment => segment.originalText.trim())
    .filter(Boolean)
    .join("\n\n");
}
