export type CloudinaryAudioFormat = "mp3" | "wav" | "m4a";

export interface CloudinaryAudioAsset {
  assetId: string;
  publicId: string;
  version: number;
  resourceType: "video";
  format: CloudinaryAudioFormat;
  duration: number;
  bytes: number;
  deliveryType: "authenticated";
}

export interface AudioPlayback {
  url: string;
  expiresAt: string;
}

export interface SignedAudioUpload {
  publicId: string;
  ownerToken: string;
  uploadUrl: string;
  parameters: Record<string, string>;
  /** Actual Cloudinary upload signature deadline (one hour after issuance). */
  expiresAt: string;
}

export interface VerifiedAudioUpload {
  asset: CloudinaryAudioAsset;
  playback: AudioPlayback;
}
