import "server-only";

import { z } from "zod";
import { apiErrorResponse } from "@/lib/api-error";
import { MAX_JSON_REQUEST_BYTES } from "@/lib/limits";
import { assertSameOrigin, readJsonBody } from "@/lib/request-guard";

export async function handleCloudinaryRequest<T extends z.ZodType>(
  request: Request,
  schema: T,
  action: (input: z.infer<T>) => Promise<unknown>,
) {
  try {
    assertSameOrigin(request);
    const input = await readJsonBody(request, schema, MAX_JSON_REQUEST_BYTES);
    return Response.json(await action(input), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
