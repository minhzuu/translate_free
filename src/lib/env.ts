import "server-only";

import { z } from "zod";
import { ApiError } from "@/lib/api-error";

const required = z.string().trim().min(1);

const cloudinarySchema = z.object({
  CLOUDINARY_CLOUD_NAME: required,
  CLOUDINARY_API_KEY: required,
  CLOUDINARY_API_SECRET: required,
  CLOUDINARY_UPLOAD_PRESET: required,
});

const cloudflareSchema = z.object({
  CLOUDFLARE_ACCOUNT_ID: required.regex(/^[a-f0-9]{32}$/i),
  CLOUDFLARE_API_TOKEN: required,
  CLOUDFLARE_TRANSCRIPTION_MODEL: required.default("@cf/openai/whisper-large-v3-turbo"),
  CLOUDFLARE_TRANSLATION_MODEL: required.default("@cf/meta/m2m100-1.2b"),
});

function parseEnvironment<T extends z.ZodType>(schema: T): z.infer<T> {
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const names = result.error.issues.map((issue) => issue.path.join("."));
    throw new ApiError("CONFIGURATION_ERROR", `Kiểm tra cấu hình: ${names.join(", ")}.`, 503);
  }
  return result.data;
}

export const getCloudinaryEnvironment = () => parseEnvironment(cloudinarySchema);
export const getCloudflareEnvironment = () => parseEnvironment(cloudflareSchema);

export function getAssetTokenSecret(): string {
  const result = z.string().min(32).max(512)
    .refine(value => Buffer.byteLength(value, "utf8") >= 32)
    .safeParse(process.env.ASSET_TOKEN_SECRET);
  if (!result.success) throw new ApiError("CONFIGURATION_ERROR", "Kiểm tra cấu hình: ASSET_TOKEN_SECRET.", 503);
  return result.data;
}
