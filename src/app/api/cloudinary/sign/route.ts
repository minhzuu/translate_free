import { handleCloudinaryRequest } from "@/lib/cloudinary-route";
import { audioUploadRequestSchema } from "@/lib/cloudinary-schemas";
import { createSignedAudioUpload } from "@/services/cloudinary";

export const POST = (request: Request) => handleCloudinaryRequest(request, audioUploadRequestSchema, createSignedAudioUpload);
