import { expect, test } from "@playwright/test";

const endpoints = [
  ["POST", "/api/cloudinary/sign"],
  ["POST", "/api/cloudinary/verify"],
  ["POST", "/api/cloudinary/playback"],
  ["DELETE", "/api/cloudinary/asset"],
  ["POST", "/api/transcribe"],
  ["POST", "/api/translate"],
] as const;

test("production pages stay public and return security headers without provider access", async ({ request }) => {
  for (const path of ["/", "/api/health"]) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-powered-by"]).toBeUndefined();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"]).not.toContain("unsafe-eval");
  }
  const health = await request.get("/api/health");
  expect(await health.json()).toEqual({ status: "ok", app: "translate-free" });
});

test("every real production API rejects foreign origins, invalid schemas, oversized bodies and wrong methods", async ({ request, baseURL }) => {
  for (const [method, path] of endpoints) {
    const foreign = await request.fetch(path, { method, headers: { origin: "https://foreign.invalid" }, data: {} });
    expect(foreign.status(), `${path} foreign origin`).toBe(403);
    expect(foreign.headers()["cache-control"]).toBe("no-store");
    const invalid = await request.fetch(path, { method, headers: { origin: baseURL! }, data: { url: "http://169.254.169.254/latest/meta-data/" } });
    expect(invalid.status(), `${path} arbitrary URL`).toBe(422);
    const oversized = await request.fetch(path, { method, headers: { origin: baseURL!, "content-type": "application/json" }, data: JSON.stringify({ text: "x".repeat(33 * 1024) }) });
    expect(oversized.status(), `${path} payload`).toBe(413);
    expect((await request.get(path)).status(), `${path} method`).toBe(405);
  }
});

test("production refuses provider operations when the shared limiter is unavailable", async ({ request, baseURL }) => {
  // Test server deliberately clears Redis and provider credentials. No provider can be called.
  const response = await request.post("/api/cloudinary/sign", {
    headers: { origin: baseURL! },
    data: { name: "silent.wav", size: 64044, type: "audio/wav", duration: 2 },
  });
  expect(response.status()).toBe(503);
  expect(await response.json()).toMatchObject({ error: { code: "RATE_LIMIT_UNAVAILABLE" } });
  expect(response.headers()["cache-control"]).toBe("no-store");
});
