import "server-only";

import { z } from "zod";
import { assetAccessRequestSchema } from "@/lib/cloudinary-schemas";
import { MAX_TRANSLATION_SEGMENTS, MAX_TRANSLATION_TEXT_CHARS } from "@/lib/limits";

const translationSegmentSchema = z.object({
  id: z.string().min(1).max(200).refine(value => !/[\u0000-\u001f\u007f]/.test(value)),
  text: z.string().trim().min(1).max(MAX_TRANSLATION_TEXT_CHARS),
}).strict();

/** The browser sends only an owned asset capability and a small selection of transcript text. */
export const translationRequestSchema = assetAccessRequestSchema.extend({
  segments: z.array(translationSegmentSchema).min(1).max(MAX_TRANSLATION_SEGMENTS)
    .superRefine((segments, context) => {
      const ids = new Set<string>();
      segments.forEach((segment, index) => {
        if (ids.has(segment.id)) {
          context.addIssue({
            code: "custom",
            path: [index, "id"],
            message: "Segment IDs must be unique.",
          });
        }
        ids.add(segment.id);
      });
    }),
}).strict();

export type TranslationRequest = z.infer<typeof translationRequestSchema>;
export type TranslationSegmentInput = TranslationRequest["segments"][number];
