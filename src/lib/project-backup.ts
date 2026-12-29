import { z } from "zod";
import { parseTranscriptionCheckpoint } from "@/lib/transcription-storage";
import type { TranscriptionCheckpoint } from "@/types/transcription";
import type { UploadRecord } from "@/types/upload";

export const PROJECT_BACKUP_VERSION = 1;
export const MAX_PROJECT_BACKUP_BYTES = 10 * 1024 * 1024;

const publicIdSchema = z.string().regex(/^audio-translator\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

const uploadSchema = z.object({
  id: publicIdSchema,
  publicId: publicIdSchema,
  ownerToken: z.string().min(16).max(4_096),
  name: z.string().min(1).max(255),
  createdAt: z.string().refine(value => Number.isFinite(Date.parse(value))),
  uploadExpiresAt: z.string().refine(value => Number.isFinite(Date.parse(value))),
  status: z.enum(["pending", "uploaded", "cleanup-needed"]),
  asset: z.object({
    assetId: z.string().min(1).max(255),
    publicId: z.string().min(1).max(255),
    version: z.number().int().positive().safe(),
    resourceType: z.literal("video"),
    format: z.enum(["mp3", "wav", "m4a"]),
    duration: z.number().finite().positive().max(600),
    bytes: z.number().int().positive().safe().max(25 * 1024 * 1024),
    deliveryType: z.literal("authenticated"),
  }).strict().optional(),
}).strict().superRefine((record, context) => {
  if (record.id !== record.publicId) {
    context.addIssue({ code: "custom", path: ["id"], message: "Upload identifiers do not match." });
  }
  if (record.asset && record.asset.publicId !== record.publicId) {
    context.addIssue({ code: "custom", path: ["asset", "publicId"], message: "Asset identifier does not match the upload." });
  }
  if (record.status === "uploaded" && !record.asset) {
    context.addIssue({ code: "custom", path: ["asset"], message: "An uploaded project must include verified audio metadata." });
  }
});

const backupSchema = z.object({
  format: z.literal("translate-free-audio-project"),
  version: z.literal(PROJECT_BACKUP_VERSION),
  upload: uploadSchema,
  checkpoint: z.unknown().optional(),
}).strict();

export interface RestoredProjectBackup {
  upload: UploadRecord;
  checkpoint?: TranscriptionCheckpoint;
}

function assertSize(text: string) {
  if (text.length > MAX_PROJECT_BACKUP_BYTES
    || new TextEncoder().encode(text).byteLength > MAX_PROJECT_BACKUP_BYTES) {
    throw new Error("Tệp sao lưu vượt quá giới hạn 10 MiB.");
  }
}

function validateUpload(value: unknown): UploadRecord {
  const result = uploadSchema.safeParse(value);
  if (!result.success) throw new Error("Thông tin audio trong tệp sao lưu không hợp lệ.");
  return result.data as UploadRecord;
}

function validateCheckpoint(value: unknown, upload: UploadRecord): TranscriptionCheckpoint {
  let checkpoint: TranscriptionCheckpoint;
  try {
    checkpoint = parseTranscriptionCheckpoint(value);
  } catch {
    throw new Error("Tiến độ transcript trong tệp sao lưu không hợp lệ.");
  }

  const asset = upload.asset;
  if (!asset
    || checkpoint.publicId !== upload.publicId
    || checkpoint.assetId !== asset.assetId
    || checkpoint.assetVersion !== asset.version
    || checkpoint.duration !== asset.duration) {
    throw new Error("Tiến độ transcript không khớp với audio trong tệp sao lưu.");
  }

  return checkpoint.status === "processing" ? { ...checkpoint, status: "paused" } : checkpoint;
}

/** Creates a private, versioned project backup, including the single-asset recovery capability. */
export function createProjectBackup(uploadValue: UploadRecord, checkpointValue?: TranscriptionCheckpoint): string {
  const upload = validateUpload(uploadValue);
  const checkpoint = checkpointValue === undefined ? undefined : validateCheckpoint(checkpointValue, upload);
  const backup = {
    format: "translate-free-audio-project" as const,
    version: PROJECT_BACKUP_VERSION,
    upload,
    ...(checkpoint ? { checkpoint } : {}),
  };
  const text = JSON.stringify(backup, null, 2);
  assertSize(text);
  return text;
}

/** Parses an untrusted backup file and returns validated local recovery data. */
export function parseProjectBackup(text: string): RestoredProjectBackup {
  if (typeof text !== "string") throw new Error("Tệp sao lưu phải là văn bản JSON.");
  assertSize(text);

  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    throw new Error("Tệp sao lưu không phải JSON hợp lệ.");
  }

  const parsed = backupSchema.safeParse(value);
  if (!parsed.success) throw new Error("Phiên bản hoặc cấu trúc tệp sao lưu không được hỗ trợ.");
  const upload = validateUpload(parsed.data.upload);
  const checkpoint = parsed.data.checkpoint === undefined
    ? undefined
    : validateCheckpoint(parsed.data.checkpoint, upload);
  return { upload, ...(checkpoint ? { checkpoint } : {}) };
}
