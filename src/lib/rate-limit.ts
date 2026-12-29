import "server-only";

import { createHash } from "node:crypto";
import { ApiError } from "@/lib/api-error";

const DEFAULT_MAX_LOCAL_KEYS = 10_000;
const UPSTASH_TIMEOUT_MS = 4_000;
const LOCAL_STORE_KEY = "__translateFreeRateLimitStore" as const;

const rateLimitScript = [
  'local count = redis.call("INCR", KEYS[1])',
  'if count == 1 then redis.call("EXPIRE", KEYS[1], ARGV[1]) end',
  'return { count, redis.call("PTTL", KEYS[1]) }',
].join("\n");

interface WindowCounter {
  count: number;
  expiresAt: number;
}

interface RateLimitState {
  localRateLimit: ReturnType<typeof createLocalRateLimiter>;
}

type RateLimitGlobal = typeof globalThis & {
  [LOCAL_STORE_KEY]?: RateLimitState;
};

interface UpstashConfiguration {
  url: string;
  token: string;
}

function invalidInput(message: string): never {
  throw new ApiError("INVALID_RATE_LIMIT", message, 400);
}

function validateArguments(key: string, limit: number, windowSeconds: number) {
  if (typeof key !== "string" || key.trim().length === 0 || key.length > 200) {
    invalidInput("Rate limit key không hợp lệ.");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1_000_000) {
    invalidInput("Rate limit limit phải là số nguyên từ 1 đến 1.000.000.");
  }
  if (!Number.isSafeInteger(windowSeconds) || windowSeconds < 1 || windowSeconds > 86_400) {
    invalidInput("Rate limit window phải là số nguyên từ 1 đến 86.400 giây.");
  }
}

function redisKeyFor(key: string, windowSeconds: number): string {
  const digest = createHash("sha256")
    .update(key)
    .update("\0")
    .update(String(windowSeconds))
    .digest("hex");
  return `translate-free:rate-limit:v1:${digest}`;
}

function rateLimited(retryAfterSeconds: number): ApiError {
  return new ApiError(
    "RATE_LIMITED",
    "Đã vượt số yêu cầu cho phép. Vui lòng thử lại sau.",
    429,
    Math.max(1, retryAfterSeconds),
  );
}

function unavailable(): ApiError {
  return new ApiError(
    "RATE_LIMIT_UNAVAILABLE",
    "Không thể kiểm tra giới hạn yêu cầu. Vui lòng thử lại sau.",
    503,
  );
}

/**
 * Creates a bounded local fixed-window limiter. Production deployments should
 * use the shared Upstash backend through enforceRateLimit instead.
 */
export function createLocalRateLimiter(options: {
  capacity?: number;
  now?: () => number;
} = {}) {
  const capacity = options.capacity ?? DEFAULT_MAX_LOCAL_KEYS;
  const now = options.now ?? Date.now;
  if (!Number.isSafeInteger(capacity) || capacity < 1) {
    throw new TypeError("Rate limiter capacity must be a positive integer.");
  }

  const counters = new Map<string, WindowCounter>();

  return async function enforceLocalRateLimit(key: string, limit: number, windowSeconds: number) {
    validateArguments(key, limit, windowSeconds);
    const timestamp = now();
    const redisStyleKey = redisKeyFor(key, windowSeconds);
    let counter = counters.get(redisStyleKey);

    if (counter && counter.expiresAt <= timestamp) {
      counters.delete(redisStyleKey);
      counter = undefined;
    }

    if (!counter) {
      if (counters.size >= capacity) {
        for (const [storedKey, storedCounter] of counters) {
          if (storedCounter.expiresAt <= timestamp) counters.delete(storedKey);
        }
      }
      if (counters.size >= capacity) throw unavailable();

      counter = { count: 0, expiresAt: timestamp + windowSeconds * 1_000 };
      counters.set(redisStyleKey, counter);
    }

    if (counter.count >= limit) {
      throw rateLimited(Math.ceil((counter.expiresAt - timestamp) / 1_000));
    }
    counter.count += 1;
  };
}

function getLocalStore() {
  const target = globalThis as RateLimitGlobal;
  if (!target[LOCAL_STORE_KEY]) {
    target[LOCAL_STORE_KEY] = { localRateLimit: createLocalRateLimiter() };
  }
  return target[LOCAL_STORE_KEY]!;
}

function readUpstashConfiguration(): UpstashConfiguration | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url && !token && process.env.NODE_ENV !== "production") return null;
  if (!url || !token) throw unavailable();

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw unavailable();
  }

  if (
    parsedUrl.protocol !== "https:"
    || parsedUrl.username !== ""
    || parsedUrl.password !== ""
    || parsedUrl.pathname !== "/"
    || parsedUrl.search !== ""
    || parsedUrl.hash !== ""
    || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.upstash\.io$/i.test(parsedUrl.hostname)
    || parsedUrl.port !== ""
  ) {
    throw unavailable();
  }

  return { url: parsedUrl.toString(), token };
}

async function sharedRateLimit(
  config: UpstashConfiguration,
  key: string,
  limit: number,
  windowSeconds: number,
) {
  let response: Response;
  try {
    response = await fetch(config.url, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
      body: JSON.stringify(["EVAL", rateLimitScript, "1", redisKeyFor(key, windowSeconds), String(windowSeconds)]),
      signal: AbortSignal.timeout(UPSTASH_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw unavailable();
  }

  if (!response.ok) throw unavailable();

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw unavailable();
  }

  if (typeof data !== "object" || data === null || !("result" in data)) {
    throw unavailable();
  }

  const result = data.result;
  if (
    !Array.isArray(result)
    || result.length !== 2
    || !Number.isSafeInteger(Number(result[0]))
    || !Number.isSafeInteger(Number(result[1]))
  ) {
    throw unavailable();
  }

  const count = Number(result[0]);
  const ttlMilliseconds = Number(result[1]);
  if (count < 1 || ttlMilliseconds < 0 || ttlMilliseconds > windowSeconds * 1_000) throw unavailable();
  if (count > limit) throw rateLimited(Math.ceil(ttlMilliseconds / 1_000));
}

/**
 * Enforces a fixed-window limit. Callers should pass a stable operation key,
 * never a client-controlled forwarding header, so anonymous traffic shares the
 * same provider budget. In production this requires an atomic shared backend.
 */
export async function enforceRateLimit(key: string, limit: number, windowSeconds: number) {
  validateArguments(key, limit, windowSeconds);
  const upstash = readUpstashConfiguration();
  if (upstash) {
    await sharedRateLimit(upstash, key, limit, windowSeconds);
    return;
  }

  await getLocalStore().localRateLimit(key, limit, windowSeconds);
}
