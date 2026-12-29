import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ApiError } from "@/lib/api-error";
import { createLocalRateLimiter, enforceRateLimit } from "@/lib/rate-limit";

const environmentNames = [
  "NODE_ENV",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
] as const;

let savedEnvironment: Map<string, string | undefined>;
let savedFetch: typeof fetch;

beforeEach(() => {
  savedEnvironment = new Map(environmentNames.map((name) => [name, process.env[name]]));
  Reflect.set(process.env, "NODE_ENV", "test");
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  savedFetch = globalThis.fetch;
});

afterEach(() => {
  for (const [name, value] of savedEnvironment) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  globalThis.fetch = savedFetch;
});

describe("local rate limiter", () => {
  it("allows requests up to the limit and reports the remaining window", async () => {
    let now = 1_000;
    const limit = createLocalRateLimiter({ now: () => now });

    await limit("provider:translate", 2, 60);
    await limit("provider:translate", 2, 60);

    await assert.rejects(
      limit("provider:translate", 2, 60),
      (error: unknown) => error instanceof ApiError
        && error.status === 429
        && error.retryAfterSeconds === 60,
    );

    now += 1_000;
    await assert.rejects(
      limit("provider:translate", 2, 60),
      (error: unknown) => error instanceof ApiError && error.status === 429,
    );
  });

  it("refills after expiry and reclaims expired entries when the bounded store is full", async () => {
    let now = 0;
    const limit = createLocalRateLimiter({ capacity: 2, now: () => now });

    await limit("provider:transcribe", 1, 1);
    await limit("provider:translate", 1, 2);
    await assert.rejects(
      limit("provider:verify", 1, 10),
      (error: unknown) => error instanceof ApiError && error.status === 503,
    );

    now = 2_000;
    await limit("provider:verify", 1, 10);
    await limit("provider:transcribe", 1, 1);
  });

  it("rejects malformed keys and unsafe limits", async () => {
    const limit = createLocalRateLimiter();
    for (const [key, max, windowSeconds] of [
      ["", 1, 1],
      ["provider", 0, 1],
      ["provider", 1.5, 1],
      ["provider", 1, 86_401],
    ] as const) {
      await assert.rejects(
        limit(key, max, windowSeconds),
        (error: unknown) => error instanceof ApiError && error.status === 400,
      );
    }
  });

  it("uses the local shared-per-process counter in development", async () => {
    await enforceRateLimit(`development:${crypto.randomUUID()}`, 1, 60);
  });
});

describe("Upstash shared rate limiter", () => {
  function configureProduction() {
    Reflect.set(process.env, "NODE_ENV", "production");
    process.env.UPSTASH_REDIS_REST_URL = "https://rate-limit-test.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "test-token-never-real";
  }

  it("fails closed in production without shared-store credentials", async () => {
    Reflect.set(process.env, "NODE_ENV", "production");
    await assert.rejects(
      enforceRateLimit("provider:transcribe", 5, 60),
      (error: unknown) => error instanceof ApiError
        && error.status === 503
        && error.code === "RATE_LIMIT_UNAVAILABLE",
    );
  });

  it("uses one atomic Redis script for each shared request", async () => {
    configureProduction();
    let requestBody: unknown;
    let requestUrl = "";
    let authorization = "";
    globalThis.fetch = (async (input, init) => {
      requestUrl = String(input);
      authorization = new Headers(init?.headers).get("authorization") ?? "";
      requestBody = JSON.parse(String(init?.body)) as unknown;
      return Response.json({ result: [1, 45_000] });
    }) as typeof fetch;

    await enforceRateLimit("provider:transcribe", 5, 60);

    assert.equal(requestUrl, "https://rate-limit-test.upstash.io/");
    assert.equal(authorization, "Bearer test-token-never-real");
    assert.ok(Array.isArray(requestBody));
    assert.equal(requestBody[0], "EVAL");
    assert.match(String(requestBody[1]), /redis\.call\("INCR"/);
    assert.equal(requestBody[2], "1");
    assert.equal(requestBody[4], "60");
    assert.notEqual(requestBody[3], "provider:transcribe");
  });

  it("returns the shared window expiry on 429", async () => {
    configureProduction();
    globalThis.fetch = (async () => Response.json({ result: [6, 17_000] })) as typeof fetch;

    await assert.rejects(
      enforceRateLimit("provider:transcribe", 5, 60),
      (error: unknown) => error instanceof ApiError
        && error.status === 429
        && error.retryAfterSeconds === 17,
    );
  });

  it("fails closed on missing or malformed backend responses", async () => {
    configureProduction();
    globalThis.fetch = (async () => new Response("unavailable", { status: 503 })) as typeof fetch;
    await assert.rejects(
      enforceRateLimit("provider:transcribe", 5, 60),
      (error: unknown) => error instanceof ApiError && error.status === 503,
    );

    globalThis.fetch = (async () => Response.json({ result: "not-an-atomic-count" })) as typeof fetch;
    await assert.rejects(
      enforceRateLimit("provider:transcribe", 5, 60),
      (error: unknown) => error instanceof ApiError && error.status === 503,
    );
  });

  it("rejects partial credentials and untrusted backend URLs before fetching", async () => {
    Reflect.set(process.env, "NODE_ENV", "development");
    process.env.UPSTASH_REDIS_REST_URL = "https://rate-limit-test.upstash.io";
    await assert.rejects(
      enforceRateLimit("provider:transcribe", 5, 60),
      (error: unknown) => error instanceof ApiError && error.status === 503,
    );

    configureProduction();
    process.env.UPSTASH_REDIS_REST_URL = "https://example.com";
    globalThis.fetch = (async () => {
      throw new Error("Untrusted URL reached fetch.");
    }) as typeof fetch;

    await assert.rejects(
      enforceRateLimit("provider:transcribe", 5, 60),
      (error: unknown) => error instanceof ApiError && error.status === 503,
    );
  });
});
