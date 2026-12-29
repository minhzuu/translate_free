import type { Segment } from "@/types/audio-project";

export interface TranslationSnapshot {
  id: string;
  originalText: string;
  translatedText: string;
}

/** Bulk work only fills an empty translation, so edited Vietnamese stays in place. */
export function pendingTranslationSegments(segments: Segment[]) {
  return segments.filter(segment => segment.status !== "completed"
    && !segment.translatedText.trim()
    && !!segment.originalText.trim());
}

/** A late provider result may apply only while both user-editable fields still match. */
export function matchesTranslationSnapshot(segment: Segment | undefined, snapshot: TranslationSnapshot) {
  return !!segment
    && segment.id === snapshot.id
    && segment.originalText === snapshot.originalText
    && segment.translatedText === snapshot.translatedText;
}

export function translationFailureStopsJob(code: string) {
  return [
    "PROVIDER_QUOTA_EXCEEDED", "RATE_LIMITED", "RATE_LIMIT_UNAVAILABLE", "PROVIDER_RATE_LIMIT",
    "CLOUDINARY_RATE_LIMIT", "PROVIDER_REQUEST_REJECTED", "CONFIGURATION_ERROR",
    "TRANSLATION_TIME_BUDGET",
  ].includes(code);
}
