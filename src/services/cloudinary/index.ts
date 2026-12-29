import "server-only";

import { v2 as cloudinary } from "cloudinary";
import { getCloudinaryEnvironment } from "@/lib/env";

export function getCloudinary() {
  const env = getCloudinaryEnvironment();
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
    timeout: 30_000,
  });
  return cloudinary;
}
