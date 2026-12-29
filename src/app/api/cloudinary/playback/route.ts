import { handleCloudinaryRequest } from "@/lib/cloudinary-route";
import { assetAccessRequestSchema } from "@/lib/cloudinary-schemas";
import { getAudioPlayback } from "@/services/cloudinary";

export const POST = (request: Request) => handleCloudinaryRequest(request, assetAccessRequestSchema, getAudioPlayback);
