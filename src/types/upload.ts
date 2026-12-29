import type { CloudinaryAudioAsset } from "@/types/cloudinary";

export type UploadStatus = "pending" | "uploaded" | "cleanup-needed";

/** Browser-local upload recovery state. `ownerToken` authorizes this one asset only. */
export interface UploadRecord {
  id: string;
  publicId: string;
  ownerToken: string;
  name: string;
  createdAt: string;
  uploadExpiresAt: string;
  status: UploadStatus;
  asset?: CloudinaryAudioAsset;
}
