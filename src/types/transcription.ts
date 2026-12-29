import type { Segment } from "@/types/audio-project";

export interface TranscriptionChunk {
  id: string;
  index: number;
  start: number;
  end: number;
}

export interface CompletedTranscriptionChunk {
  chunkId: string;
  /** Segment timestamps are absolute within the source audio. */
  segments: Segment[];
}

export type TranscriptionCheckpointStatus = "idle" | "processing" | "paused" | "completed" | "error";

/** Browser-local transcript recovery data. It deliberately contains no upload capability. */
export interface TranscriptionCheckpoint {
  publicId: string;
  assetId: string;
  assetVersion: number;
  duration: number;
  language: "en";
  chunks: TranscriptionChunk[];
  completedChunks: CompletedTranscriptionChunk[];
  status: TranscriptionCheckpointStatus;
  updatedAt: string;
  error?: string;
}
