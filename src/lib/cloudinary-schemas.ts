import "server-only";

import { z } from "zod";
import { MAX_AUDIO_BYTES, MAX_AUDIO_DURATION_SECONDS } from "@/lib/limits";

const formatByExtension = (name: string) => {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  const ext = match?.[1]?.toLowerCase();
  return ext === "mp3" || ext === "wav" || ext === "m4a" ? ext : null;
};

const mimeTypesByExtension: Record<string, readonly string[]> = {
  mp3: ["audio/mpeg", "audio/mp3", "audio/x-mpeg", "application/octet-stream"],
  wav: ["audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave", "audio/x-pn-wav", "application/octet-stream"],
  m4a: ["audio/mp4", "audio/m4a", "audio/x-m4a", "application/octet-stream"],
};

export const audioUploadRequestSchema = z.object({
  name: z.string().trim().min(1).max(255).refine(value => !/[\u0000-\u001f\u007f]/.test(value)),
  size: z.number().int().positive().max(MAX_AUDIO_BYTES),
  type: z.string().trim().max(127),
  duration: z.number().finite().positive().max(MAX_AUDIO_DURATION_SECONDS),
}).strict().superRefine((value, context) => {
  const format = formatByExtension(value.name);
  if (!format) {
    context.addIssue({ code: "custom", path: ["name"], message: "Only MP3, WAV, and M4A audio files are supported." });
    return;
  }

  const mime = value.type.toLowerCase();
  if (mime && !mimeTypesByExtension[format].includes(mime)) {
    context.addIssue({ code: "custom", path: ["type"], message: "The audio MIME type does not match its file extension." });
  }
});

const publicIdSchema = z.string().regex(
  /^audio-translator\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
);

export const assetAccessRequestSchema = z.object({
  publicId: publicIdSchema,
  ownerToken: z.string().min(32).max(2_048).regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/),
}).strict();

export type AudioUploadRequest = z.infer<typeof audioUploadRequestSchema>;
export type AssetAccessRequest = z.infer<typeof assetAccessRequestSchema>;

export function audioFormatFromName(name: string): "mp3" | "wav" | "m4a" | null {
  return formatByExtension(name);
}
