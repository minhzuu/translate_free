import { handleCloudinaryRequest } from "@/lib/cloudinary-route";
import { assetAccessRequestSchema } from "@/lib/cloudinary-schemas";
import { verifyAudioUpload } from "@/services/cloudinary";

export const POST = (request: Request) => handleCloudinaryRequest(request, assetAccessRequestSchema, verifyAudioUpload);
