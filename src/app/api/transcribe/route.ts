import { apiErrorResponse } from "@/lib/api-error";
import { MAX_JSON_REQUEST_BYTES } from "@/lib/limits";
import { assertSameOrigin, readJsonBody } from "@/lib/request-guard";
import { transcriptionChunkRequestSchema } from "@/lib/transcription-schemas";
import { transcribeAudioChunk } from "@/services/transcription";

export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const input = await readJsonBody(request, transcriptionChunkRequestSchema, MAX_JSON_REQUEST_BYTES);
    const result = await transcribeAudioChunk(input);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
