import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as sign } from "@/app/api/cloudinary/sign/route";
import { POST as verify } from "@/app/api/cloudinary/verify/route";
import { POST as playback } from "@/app/api/cloudinary/playback/route";
import { DELETE as destroy } from "@/app/api/cloudinary/asset/route";
import { MAX_AUDIO_BYTES, MAX_JSON_REQUEST_BYTES } from "@/lib/limits";

function request(body: unknown, extra: Record<string, string> = {}, method = "POST") {
  return new Request("https://translator.example/api/cloudinary/action", {
    method,
    headers: { "content-type": "application/json", origin: "https://translator.example", ...extra },
    body: JSON.stringify(body),
  });
}

test("all Cloudinary routes reject foreign origins and invalid body schemas before provider access", async () => {
  for (const [handler, method] of [[sign, "POST"], [verify, "POST"], [playback, "POST"], [destroy, "DELETE"]] as const) {
    const rejected = await handler(request({}, { origin: "https://elsewhere.example" }, method));
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get("cache-control"), "no-store");
    const invalid = await handler(request({ arbitraryUrl: "http://internal.example" }, {}, method));
    assert.equal(invalid.status, 422);
  }
});

test("upload signature endpoint rejects unsupported files and declared size/duration over the limit", async () => {
  const metadata = { name: "audio.wav", size: 100, type: "audio/wav", duration: 2 };
  for (const input of [{ ...metadata, size: MAX_AUDIO_BYTES + 1 }, { ...metadata, duration: 601 }, { ...metadata, name: "movie.mp4", type: "video/mp4" }]) {
    assert.equal((await sign(request(input))).status, 422);
  }
  assert.equal((await sign(request({}, { "content-length": String(MAX_JSON_REQUEST_BYTES + 1) }))).status, 413);
});
