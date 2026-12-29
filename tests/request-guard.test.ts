import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { ApiError, apiErrorResponse } from "@/lib/api-error";
import { assertSameOrigin, readJsonBody } from "@/lib/request-guard";

const endpoint = "https://translator.example/api/translate";
const schema = z.object({ text: z.string().min(1) });
const request = (body: string, headers: Record<string, string> = {}) => new Request(endpoint, {
  method: "POST", headers: { "content-type": "application/json", ...headers }, body,
});
const hasStatus = (status: number) => (error: unknown) => error instanceof ApiError && error.status === status;

test("accepts requests from this website and rejects missing, foreign or null origins", () => {
  assert.doesNotThrow(() => assertSameOrigin(request("{}", { origin: "https://translator.example" })));
  for (const origin of [undefined, "null", "https://elsewhere.example", "https://translator.example.evil.test"]) {
    assert.throws(() => assertSameOrigin(request("{}", origin ? { origin } : {})), hasStatus(403));
  }
  assert.throws(() => assertSameOrigin(request("{}", { origin: "https://translator.example", "sec-fetch-site": "cross-site" })), hasStatus(403));
});

test("parses bounded JSON and validates its schema", async () => {
  assert.deepEqual(await readJsonBody(request('{"text":"Xin chào"}'), schema, 100), { text: "Xin chào" });
  await assert.rejects(readJsonBody(request('{"text":42}'), schema, 100), hasStatus(422));
  await assert.rejects(readJsonBody(request("{"), schema, 100), hasStatus(400));
  await assert.rejects(readJsonBody(request("{}", { "content-type": "text/plain" }), schema, 100), hasStatus(415));
  await assert.rejects(readJsonBody(request("{}", { "content-encoding": "gzip" }), schema, 100), hasStatus(415));
});

test("uses the actual browser Host when Next normalizes its internal URL", () => {
  const internal = new Request("http://localhost:3000/api/action", { headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" } });
  assert.doesNotThrow(() => assertSameOrigin(internal));
  assert.throws(() => assertSameOrigin(new Request(endpoint, { headers: { host: "translator.example", origin: "https://elsewhere.example", "x-forwarded-host": "elsewhere.example" } })), hasStatus(403));
  assert.throws(() => assertSameOrigin(new Request(endpoint, { headers: { host: "translator.example@elsewhere.example", origin: "https://elsewhere.example" } })), hasStatus(403));
});

test("limits actual UTF-8 bytes regardless of missing or false Content-Length", async () => {
  const body = '{"text":"' + "ế".repeat(20) + '"}';
  const headersList: Record<string, string>[] = [{}, { "content-length": "1" }];
  for (const headers of headersList) {
    await assert.rejects(readJsonBody(request(body, headers), schema, 50), hasStatus(413));
  }
  await assert.rejects(readJsonBody(request("{}", { "content-length": "1000" }), schema, 50), hasStatus(413));
  await assert.rejects(readJsonBody(request("{}", { "content-length": "-1" }), schema, 50), hasStatus(400));
});

test("error responses hide unexpected error details and expose bounded retry guidance", async () => {
  const response = apiErrorResponse(new Error("private upstream details"));
  assert.equal(response.status, 500);
  assert.equal((await response.text()).includes("private upstream details"), false);
  const throttled = apiErrorResponse(new ApiError("RATE_LIMITED", "Thử lại sau.", 429, 1.2));
  assert.equal(throttled.headers.get("retry-after"), "2");
  assert.equal(throttled.headers.get("cache-control"), "no-store");
});
