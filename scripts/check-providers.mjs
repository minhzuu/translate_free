import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import cloudinaryPackage from "cloudinary";

const require = createRequire(import.meta.url);
const nextRequire = createRequire(require.resolve("next/package.json"));
const { loadEnvConfig } = nextRequire("@next/env");
const { v2: cloudinary } = cloudinaryPackage;
loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development", {
  info() {},
  error() {},
});

const MAX_SMOKE_AUDIO_BYTES = 1024 * 1024;
const results = [];

function addResult(name, status, details = {}) {
  const result = { name, status, ...details };
  results.push(result);
  console.log(JSON.stringify(result));
}

function missingVariables(names) {
  return names.filter((name) => !process.env[name]?.trim());
}

function statusDetails(error) {
  const status = error?.httpStatus ?? error?.http_code;
  const reason = ["invalid_account_or_model", "provider_request_failed"].includes(error?.reason)
    ? error.reason
    : "provider_request_failed";
  return {
    ...(Number.isInteger(status) ? { httpStatus: status } : {}),
    reason,
  };
}

function finiteMetric(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function summarizeMetric(value) {
  if (!value || typeof value !== "object") return null;
  return {
    usage: finiteMetric(value.usage),
    limit: finiteMetric(value.limit),
    creditsUsage: finiteMetric(value.credits_usage),
  };
}

function summarizeCloudinaryUsage(value) {
  if (!value || typeof value !== "object") return null;
  const credit = summarizeMetric(value.credits);
  const metrics = {
    transformations: summarizeMetric(value.transformations),
    storage: summarizeMetric(value.storage),
    bandwidth: summarizeMetric(value.bandwidth),
  };
  return {
    credits: credit
      ? {
          used: credit.usage,
          limit: credit.limit,
          usedPercent: finiteMetric(value.credits.used_percent),
        }
      : null,
    metrics,
    usageUpdatedAt:
      typeof value.last_updated === "string" ? value.last_updated : undefined,
  };
}

function summarizeModelUsage(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const summary = {};
  for (const [key, metric] of Object.entries(value)) {
    if (/^(neurons|total_neurons|input_tokens|output_tokens|audio_seconds|cost)$/i.test(key)) {
      const safeValue = finiteMetric(metric);
      if (safeValue !== null) summary[key] = safeValue;
    }
  }
  return Object.keys(summary).length > 0 ? summary : undefined;
}

function createSilentWav() {
  const sampleRate = 16_000;
  const sampleCount = sampleRate;
  const wav = Buffer.alloc(44 + sampleCount * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(sampleCount * 2, 40);
  return wav;
}

function whisperSample() {
  const samplePath = path.join(process.cwd(), "logs", "api-connection-test.wav");
  if (fs.existsSync(samplePath)) {
    const sample = fs.readFileSync(samplePath);
    if (sample.length > 0 && sample.length <= MAX_SMOKE_AUDIO_BYTES) {
      return { kind: "local-audio", bytes: sample };
    }
  }
  return { kind: "generated-silence", bytes: createSilentWav() };
}

function validWhisperSegment(segment) {
  return (
    segment !== null &&
    typeof segment === "object" &&
    Number.isFinite(segment.start) &&
    Number.isFinite(segment.end) &&
    segment.start >= 0 &&
    segment.end > segment.start &&
    typeof segment.text === "string"
  );
}

async function cloudflareRequest(model, input) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  const missing = missingVariables(["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"]);
  if (missing.length > 0) throw Object.assign(new Error("Missing configuration"), { missingVariables: missing });
  if (!/^[a-f\d]{32}$/i.test(accountId) || !/^@cf\/[a-z\d_-]+\/[a-z\d._-]+$/i.test(model)) {
    throw Object.assign(new Error("Invalid configuration"), { reason: "invalid_account_or_model" });
  }

  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    },
  );
  const body = await response.json().catch(() => null);
  const result = body?.result;
  if (!response.ok || body?.success !== true || !result || typeof result !== "object") {
    throw Object.assign(new Error("Provider request failed"), {
      httpStatus: response.status,
      reason: "provider_request_failed",
    });
  }
  return result;
}

async function checkCloudinary() {
  const missing = missingVariables([
    "CLOUDINARY_CLOUD_NAME",
    "CLOUDINARY_API_KEY",
    "CLOUDINARY_API_SECRET",
  ]);
  if (missing.length > 0) {
    addResult("cloudinary_credentials", "unverified", { missingVariables: missing });
    return;
  }

  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME.trim(),
    api_key: process.env.CLOUDINARY_API_KEY.trim(),
    api_secret: process.env.CLOUDINARY_API_SECRET.trim(),
    secure: true,
    timeout: 30_000,
  });

  try {
    const ping = await cloudinary.api.ping();
    addResult("cloudinary_credentials", ping?.status === "ok" ? "passed" : "failed");
  } catch (error) {
    addResult("cloudinary_credentials", "failed", statusDetails(error));
  }

  const presetMissing = missingVariables(["CLOUDINARY_UPLOAD_PRESET"]);
  if (presetMissing.length > 0) {
    addResult("cloudinary_upload_preset", "unverified", { missingVariables: presetMissing });
  } else {
    try {
      const preset = await cloudinary.api.upload_preset(process.env.CLOUDINARY_UPLOAD_PRESET.trim());
      addResult("cloudinary_upload_preset", preset?.unsigned === false ? "passed" : "failed", {
        signed: preset?.unsigned === false,
      });
    } catch (error) {
      addResult("cloudinary_upload_preset", "failed", statusDetails(error));
    }
  }

  try {
    const usage = await cloudinary.api.usage();
    const summary = summarizeCloudinaryUsage(usage);
    const verified =
      Number.isFinite(summary?.credits?.used) && Number.isFinite(summary?.credits?.limit);
    addResult("cloudinary_usage", verified ? "verified" : "unverified", summary ?? {});
  } catch (error) {
    addResult("cloudinary_usage", "unverified", statusDetails(error));
  }
}

async function checkCloudflare() {
  const translationModel = process.env.CLOUDFLARE_TRANSLATION_MODEL?.trim() || "@cf/meta/m2m100-1.2b";
  try {
    const result = await cloudflareRequest(translationModel, {
      text: "Hello. This is a connection check.",
      source_lang: "en",
      target_lang: "vi",
    });
    const valid = typeof result.translated_text === "string" && result.translated_text.trim().length > 0;
    addResult("cloudflare_translation", valid ? "passed" : "failed", {
      outputSchemaValid: valid,
      ...(summarizeModelUsage(result.usage) ? { sampleUsage: summarizeModelUsage(result.usage) } : {}),
    });
  } catch (error) {
    const missing = error?.missingVariables;
    addResult("cloudflare_translation", missing ? "unverified" : "failed", {
      ...(missing ? { missingVariables: missing } : statusDetails(error)),
    });
  }

  const transcriptionModel = process.env.CLOUDFLARE_TRANSCRIPTION_MODEL?.trim() || "@cf/openai/whisper-large-v3-turbo";
  const sample = whisperSample();
  try {
    const result = await cloudflareRequest(transcriptionModel, {
      audio: sample.bytes.toString("base64"),
      task: "transcribe",
      language: "en",
    });
    const segments = Array.isArray(result.segments) ? result.segments : null;
    const resultSchemaValid =
      typeof result.text === "string" && segments !== null && typeof result.vtt === "string";
    const timestampSchemaValid =
      segments !== null && segments.every(validWhisperSegment);
    const timestampsVerified = segments !== null && segments.length > 0 && timestampSchemaValid;
    addResult("cloudflare_transcription", resultSchemaValid && timestampSchemaValid ? "passed" : "failed", {
      inputSample: sample.kind,
      outputSchemaValid: resultSchemaValid,
      timestampSchemaValid,
      timestampsVerified,
      segmentCount: segments?.length ?? 0,
      textReturned: typeof result.text === "string" && result.text.trim().length > 0,
      ...(summarizeModelUsage(result.usage) ? { sampleUsage: summarizeModelUsage(result.usage) } : {}),
    });
  } catch (error) {
    const missing = error?.missingVariables;
    addResult("cloudflare_transcription", missing ? "unverified" : "failed", {
      ...(missing ? { missingVariables: missing } : statusDetails(error)),
    });
  }
}

await checkCloudinary();
await checkCloudflare();
addResult("cloudflare_daily_neuron_usage", "unverified", {
  reason: "The Workers AI inference API does not return account-wide daily usage.",
  dashboard: "https://dash.cloudflare.com/?to=/:account/workers/ai",
});

const failures = results.filter((result) => result.status === "failed");
const unverified = results.filter((result) => result.status === "unverified");
const missingEssentials = unverified.filter((result) => result.missingVariables?.length > 0);
console.log(JSON.stringify({
  checkedAt: new Date().toISOString(),
  summary: failures.length > 0 ? "failed" : unverified.length > 0 ? "partial" : "passed",
  quotaNote: "Cloudflare's current account-wide daily Neuron usage is not returned by model inference; check the Workers AI dashboard.",
  failures: failures.length,
  unverified: unverified.length,
  missingEssentials: missingEssentials.length,
}));

if (failures.length > 0) process.exitCode = 1;
else if (missingEssentials.length > 0) process.exitCode = 2;
