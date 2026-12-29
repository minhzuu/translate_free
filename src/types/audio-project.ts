export interface Segment {
  id: string;
  start: number;
  end: number;
  originalText: string;
  translatedText: string;
  status: "pending" | "processing" | "completed" | "error";
}

export interface AudioProject {
  id: string;
  name: string;
  asset: {
    assetId: string;
    publicId: string;
    version: number;
    resourceType: "video";
    format: string;
    duration: number;
    bytes: number;
  };
  sourceLanguage: string;
  targetLanguage: string;
  segments: Segment[];
  completedChunkIds: string[];
  status: "uploaded" | "transcribing" | "translating" | "completed" | "partial" | "error";
  createdAt: string;
  updatedAt: string;
}
