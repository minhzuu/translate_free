# Provider and platform verification

Checked on 2026-12-29. This note records verified provider behavior, current published constraints, and the website's own conservative policies. Provider quotas can change; rerun `npm run check:providers` after changing credentials or models.

## Live checks

The Cloudinary and Workers AI credentials configured in local `.env.local` passed a read-only Cloudinary ping, a read-only preset lookup, and one inference request to each configured model. The check script prints only provider names, statuses, status codes, schema flags, and selected numeric usage fields. It never prints credentials, Cloudinary account identifiers, provider response bodies, audio, translations, or transcripts.

| Service | Result |
| --- | --- |
| Cloudinary credentials | Ping succeeded |
| Upload preset | Present and signed |
| Cloudinary usage endpoint | 2.02 of 25 credits (8.08%); 229 transformations; 708,336,596 bytes of storage; 1,211,000,402 bytes of bandwidth |
| Whisper Large V3 Turbo | Inference succeeded; returned `text`, `segments`, and WebVTT output with valid segment timestamps; sample usage was 4.01 Neurons |
| M2M100 1.2B | English-to-Vietnamese inference succeeded; returned non-empty `translated_text`; sample usage was 0.75 Neurons |

Cloudinary's usage report was requested on 2026-12-29; the report says it was last updated on 2026-12-28. It reports a product environment and refreshes periodically. The 2.02-credit value can include earlier uploads and other users in the same environment; it does not attribute consumption to this website. Cloudinary documents its free tier as 25 credits shared between transformations, storage, and bandwidth. See [Cloudinary usage API](https://cloudinary.com/documentation/admin_api#usage) and [Cloudinary billing and plans](https://cloudinary.com/documentation/billing_and_plans).

The owner confirmed on 2026-12-29 that Workers AI uses the Free plan and Paid has not been enabled. The account allowance is therefore 10,000 Neurons per UTC day; the Free plan rejects requests after the free daily allowance rather than billing overage. This plan identification is owner-supplied, not inferred from the model response. See [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/).

Cloudflare inference responses and a live test establish that the configured models and credentials work. The inference token does not report the account's current daily aggregate Neuron usage, so the current-day remaining balance remains unverified by the script. Check account usage in the [Workers AI dashboard](https://dash.cloudflare.com/?to=/:account/workers/ai) before raising the website's request or audio budgets.

## Published provider limits and prices

Cloudinary treats audio assets like video assets: use `resource_type: video`. Its normal Upload API accepts up to 100 MB; larger files require chunked upload. The website policy is 25 MiB and does not rely on large-file upload. Phase 2 verified signed authenticated uploads, playback with 15-minute private download URLs, reload recovery, and deletion for WAV/MP3/M4A on the current account. The account uses dynamic folders. Phase 3 verified signed WAV chunk extraction; account-specific large-file ceilings are not stress-tested. See [Cloudinary upload parameters](https://cloudinary.com/documentation/upload_parameters), [Cloudinary upload API](https://cloudinary.com/documentation/image_upload_api_reference), and [Phase 2 verification](./audio-upload.md).

Cloudflare's Whisper schema accepts base64 audio and returns transcription text, segments, and VTT. Cloudflare's chunking guide uses 1 MB chunks as an example for large audio. Its published rate for automatic speech recognition and translation is 720 requests per minute. Current published model prices are 46.63 Neurons per audio minute for Whisper Large V3 Turbo and 31,050 Neurons per million input or output tokens for M2M100 1.2B. The free Workers AI allowance is 10,000 Neurons per account per UTC day; Workers Paid charges $0.011 for each 1,000 Neurons above that amount. The entire account shares the allowance. A 10-minute Whisper request uses about 466 Neurons at the published rate, before any translation or other account workload. Therefore a request-count cap alone cannot guarantee free usage. See [Whisper model schema and pricing](https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/), [M2M100 schema and pricing](https://developers.cloudflare.com/workers-ai/models/m2m100-1.2b/), [Workers AI rate limits](https://developers.cloudflare.com/workers-ai/platform/limits/), and [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/).

Vercel Functions accept request bodies up to 4.5 MB by default and run for up to 300 seconds on Hobby with Fluid compute. Vercel documents a 20 MiB request-body option only for eligible Pro and Enterprise projects with Fluid compute, Performance memory, and an explicit opt-in. This website uploads full audio from the browser directly to Cloudinary. Public transcription requests carry only asset/chunk metadata within the website's 32 KiB cap; the server sends one small base64 chunk directly to Cloudflare. See [Vercel Function limitations](https://vercel.com/docs/functions/limitations).

## Current enforcement and planned caps

The limits in `src/lib/limits.ts` are conservative website policies, not claims about a provider's theoretical maximum. Phase 3 exposes `/api/transcribe` for verified asset chunk selectors; Phase 4 also exposes the owned-asset `/api/translate` endpoint. [Transcription verification](./transcription.md) records the short-file and three-chunk live tests.

| Input or operation | Website cap | Status |
| --- | ---: | --- |
| Transcription audio bytes | 1 MiB per chunk | Streamed byte cap plus RIFF/PCM validation on server-generated 28-second mono 16 kHz WAV; also enforced by Workers AI input schema |
| Translation source text | 1,000 characters per segment | Enforced by the server-side Workers AI service schema; one segment per call is implemented |
| Provider request count | 30 per minute; 500 per day | Enforced by the shared Cloudinary/Workers AI service budget. Development uses a bounded local counter; production fails closed unless shared Upstash settings are present. |
| JSON request body | 32 KiB | Enforced on Cloudinary and transcription routes; `/api/transcribe` accepts metadata only |
| Internal transcription payload budget | 2 MiB | Reserved envelope ceiling: 1 MiB WAV base64 is sent server-to-Cloudflare, not through a browser request to Vercel. The public endpoint never accepts audio bytes. |
| Full audio file | 25 MiB | Browser preflight, sign metadata validation, and authoritative Cloudinary post-upload validation/cleanup; grant signature does not itself bind actual file bytes |
| Full audio duration | 10 minutes | Browser metadata and authoritative Cloudinary post-upload checks; returned transcription timestamps are also bounded to 600 seconds |
| Translation segments per batch | 5 | Enforced: at most five separately translated segments per HTTP request |

The request-count budget is not a spend cap: 500 long audio requests could exceed the account's free daily Neuron allowance. A 10-minute Whisper request uses about 466 Neurons at the published rate. Add aggregate audio-duration accounting before public transcription if the website needs a strict per-day spend ceiling.

The API probe is a local operator command, not a public health endpoint. Its inference calls bypass website request limits and consume the configured Cloudflare account's quota. Keep runs occasional.

## Run the check

```powershell
npm run check:providers
```

The command reads `.env.local` locally, verifies Cloudinary credentials and the signed preset, retrieves the Cloudinary usage report, then sends one small request to each Cloudflare model. It never changes provider resources. Cloudinary and Workers AI usage values are shown only when the read-only endpoints return numeric values. Missing current Cloudflare daily usage is reported as unverified, not zero. Missing required local environment variables exit with status 2; provider request failures exit with status 1. An unverified daily Cloudflare usage balance alone leaves the command successful and prints a partial summary.

To monitor free Workers AI usage, inspect the current-day Neuron total in the Cloudflare Workers AI dashboard. The published free daily amount is account-wide and resets at 00:00 UTC.
