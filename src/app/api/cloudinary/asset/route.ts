import { handleCloudinaryRequest } from "@/lib/cloudinary-route";
import { assetAccessRequestSchema } from "@/lib/cloudinary-schemas";
import { deleteAudioAsset } from "@/services/cloudinary";

export const DELETE = (request: Request) => handleCloudinaryRequest(request, assetAccessRequestSchema, deleteAudioAsset);
