/** Conservative website policies, not the maximum limits of any hosting or AI provider. */
const KIB = 1024;
const MIB = KIB * KIB;

/** Maximum size for one JSON API request that does not carry audio bytes. */
export const MAX_JSON_REQUEST_BYTES = 32 * KIB;

/** Audio goes directly from the browser to Cloudinary; it does not pass through Vercel. */
export const MAX_AUDIO_BYTES = 25 * MIB;
export const MAX_AUDIO_DURATION_SECONDS = 10 * 60;

/** Whisper examples split large files into 1 MB parts. */
export const TRANSCRIPTION_CHUNK_BYTES = MIB;

/** Allows base64 expansion of one audio chunk and a small JSON envelope. */
export const TRANSCRIPTION_REQUEST_BYTES = 2 * MIB;

/** Keep individual translations short and bound each provider batch. */
export const MAX_TRANSLATION_TEXT_CHARS = 1_000;
export const MAX_TRANSLATION_SEGMENTS = 5;

/** Website policy for provider spend; enforcement needs the shared server rate limiter. */
export const MAX_PROVIDER_REQUESTS_PER_MINUTE = 30;
export const MAX_PROVIDER_REQUESTS_PER_DAY = 500;
