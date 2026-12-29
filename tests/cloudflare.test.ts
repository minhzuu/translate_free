import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ApiError } from "@/lib/api-error";
import { MAX_TRANSLATION_TEXT_CHARS, TRANSCRIPTION_CHUNK_BYTES } from "@/lib/limits";
import { runWorkersAi } from "@/services/cloudflare";

const names = ["NODE_ENV", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_TRANSCRIPTION_MODEL", "CLOUDFLARE_TRANSLATION_MODEL", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];
let previous: Map<string, string | undefined>;
let originalFetch: typeof fetch;
const hasStatus = (status: number) => (error: unknown) => error instanceof ApiError && error.status === status;

beforeEach(() => {
  previous = new Map(names.map(name => [name, process.env[name]]));
  Object.assign(process.env, { NODE_ENV: "test", CLOUDFLARE_ACCOUNT_ID: "a".repeat(32), CLOUDFLARE_API_TOKEN: "unit-test-token" });
  for (const name of names.slice(3)) delete process.env[name];
  originalFetch = globalThis.fetch;
});
afterEach(() => {
  for (const [name, value] of previous) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  globalThis.fetch = originalFetch;
});

test("rejects oversized translation, arbitrary audio URLs and oversized audio before fetching", async () => {
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("Must not fetch"); };
  await assert.rejects(runWorkersAi("translation", { text: "a".repeat(MAX_TRANSLATION_TEXT_CHARS + 1) }), hasStatus(422));
  await assert.rejects(runWorkersAi("translation", { text: "Hello", target_lang: "other" }), hasStatus(422));
  await assert.rejects(runWorkersAi("transcription", { audio: "https://internal.example/audio" }), hasStatus(422));
  await assert.rejects(runWorkersAi("transcription", { audio: Buffer.alloc(TRANSCRIPTION_CHUNK_BYTES + 1).toString("base64") }), hasStatus(422));
  assert.equal(called, false);
});

test("sends validated English-to-Vietnamese input and returns a typed result", async () => {
  let sent: RequestInit | undefined;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url).startsWith("https://api.cloudflare.com/client/v4/accounts/"), true);
    sent = init;
    return Response.json({ success: true, result: { translated_text: "Xin chào", extra: "ignored" } });
  };
  assert.deepEqual(await runWorkersAi("translation", { text: " Hello " }), { translated_text: "Xin chào" });
  assert.deepEqual(JSON.parse(String(sent?.body)), { text: "Hello", source_lang: "en", target_lang: "vi" });
  assert.equal(sent?.redirect, "error");
  assert.equal(sent?.cache, "no-store");
});

test("validates transcript timestamps and permits empty output for silence", async () => {
  const input = { audio: Buffer.from("test-audio").toString("base64") };
  globalThis.fetch = async () => Response.json({ success: true, result: { text: "Hello", segments: [{ start: 0, end: 1, text: "Hello" }] } });
  assert.equal((await runWorkersAi("transcription", input)).segments.length, 1);
  for (const segments of [[{ start: 2, end: 1, text: "Hello" }], [{ start: -1, end: 1, text: "Hello" }]]) {
    globalThis.fetch = async () => Response.json({ success: true, result: { text: "Hello", segments } });
    await assert.rejects(runWorkersAi("transcription", input), hasStatus(502));
  }
  globalThis.fetch = async () => Response.json({ success: true, result: { text: "", segments: [] } });
  assert.deepEqual(await runWorkersAi("transcription", input), { text: "", segments: [] });
});

test("normalizes quota, malformed payloads and timeouts without retrying", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response("private provider details", { status: 429, headers: { "Retry-After": "20" } }); };
  await assert.rejects(runWorkersAi("translation", { text: "Hello" }), (error: unknown) => error instanceof ApiError && error.status === 429 && error.retryAfterSeconds === 20 && !error.message.includes("private"));
  assert.equal(calls, 1);
  globalThis.fetch = async () => Response.json({ success: true, result: { wrong: "shape" } });
  await assert.rejects(runWorkersAi("translation", { text: "Hello" }), hasStatus(502));
  globalThis.fetch = async () => { throw new DOMException("private network details", "TimeoutError"); };
  await assert.rejects(runWorkersAi("translation", { text: "Hello" }), hasStatus(504));
});

test("production blocks provider traffic when shared counters are missing or exhausted", async () => {
  Object.assign(process.env, { NODE_ENV: "production" });
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("Must not fetch"); };
  await assert.rejects(runWorkersAi("translation", { text: "Hello" }), hasStatus(503));
  assert.equal(called, false);

  Object.assign(process.env, { UPSTASH_REDIS_REST_URL: "https://unit-test.upstash.io", UPSTASH_REDIS_REST_TOKEN: "unit-test-token" });
  globalThis.fetch = async url => {
    assert.equal(new URL(String(url)).hostname, "unit-test.upstash.io");
    return Response.json({ result: [31, 15_000] });
  };
  await assert.rejects(runWorkersAi("translation", { text: "Hello" }), hasStatus(429));
});

test("identifies daily free quota separately and rejects permanent model access errors", async () => {
  globalThis.fetch = async () => Response.json({ errors: [{ code: 3036, message: "private upstream details" }] }, { status: 429 });
  await assert.rejects(runWorkersAi("translation", { text: "Hello" }), (error: unknown) => error instanceof ApiError && error.code === "PROVIDER_QUOTA_EXCEEDED" && error.status === 429 && Number(error.retryAfterSeconds) > 0 && !error.message.includes("private"));
  for (const status of [400, 401, 403, 404, 410, 413]) {
    globalThis.fetch = async () => new Response("private upstream details", { status });
    await assert.rejects(runWorkersAi("translation", { text: "Hello" }), (error: unknown) => error instanceof ApiError && error.code === "PROVIDER_REQUEST_REJECTED" && error.status === 422);
  }
});
