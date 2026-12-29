import { expect, test, type Page, type Route } from "@playwright/test";
import { readFile } from "node:fs/promises";

const origin = "http://127.0.0.1:3100";
const publicId = "audio-translator/11111111-1111-4111-8111-111111111111";
const ownerToken = "e2e-owner-capability-with-enough-bytes.fake-signature-value";
const playbackUrl = "https://res.cloudinary.com/e2e/audio/upload/v1/lesson.wav";
const duration = 2;
const segmentId = "chunk-0-0-2000-segment-0-200";
const english = "A short test sentence.";
const vietnamese = "Một câu thử ngắn.";

interface E2eOptions {
  uploadFails?: boolean;
  transcription?: "success" | "quota" | "malformed" | "network";
  translation?: "success" | "quota" | "network";
}

interface Calls {
  sign: number;
  directUpload: number;
  verify: number;
  playback: number;
  transcribe: number;
  translate: number;
  delete: number;
}

function silentWave(seconds = duration): Buffer {
  const sampleRate = 16_000;
  const bitsPerSample = 16;
  const channels = 1;
  const blockAlign = channels * bitsPerSample / 8;
  const dataLength = seconds * sampleRate * blockAlign;
  const wave = Buffer.alloc(44 + dataLength);
  wave.write("RIFF", 0);
  wave.writeUInt32LE(36 + dataLength, 4);
  wave.write("WAVE", 8);
  wave.write("fmt ", 12);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(channels, 22);
  wave.writeUInt32LE(sampleRate, 24);
  wave.writeUInt32LE(sampleRate * blockAlign, 28);
  wave.writeUInt16LE(blockAlign, 32);
  wave.writeUInt16LE(bitsPerSample, 34);
  wave.write("data", 36);
  wave.writeUInt32LE(dataLength, 40);
  return wave;
}

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    headers: { "Cache-Control": "no-store" },
    body: JSON.stringify(body),
  });
}

async function mockProviders(page: Page, options: E2eOptions = {}) {
  const calls: Calls = { sign: 0, directUpload: 0, verify: 0, playback: 0, transcribe: 0, translate: 0, delete: 0 };
  let uploadFails = options.uploadFails ?? false;
  let transcription = options.transcription ?? "success";
  let translation = options.translation ?? "success";
  const audio = silentWave();
  const expiresAt = () => new Date(Date.now() + 15 * 60_000).toISOString();

  await page.route("**/api/cloudinary/sign", async route => {
    calls.sign += 1;
    await json(route, {
      publicId,
      ownerToken,
      uploadUrl: "https://api.cloudinary.com/v1_1/e2e/video/upload",
      parameters: { type: "authenticated", timestamp: "1893456000", signature: "fake", api_key: "test-only" },
      expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    });
  });

  await page.route("https://api.cloudinary.com/v1_1/e2e/video/upload", async route => {
    calls.directUpload += 1;
    if (uploadFails) {
      await route.abort("failed");
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: {
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "Content-Type",
      },
      body: JSON.stringify({ public_id: publicId, asset_id: "e2e-asset-id" }),
    });
  });

  await page.route("**/api/cloudinary/verify", async route => {
    calls.verify += 1;
    await json(route, {
      asset: {
        assetId: "e2e-asset-id",
        publicId,
        version: 1,
        resourceType: "video",
        format: "wav",
        duration,
        bytes: audio.length,
        deliveryType: "authenticated",
      },
      playback: { url: playbackUrl, expiresAt: expiresAt() },
    });
  });

  await page.route("**/api/cloudinary/playback", async route => {
    calls.playback += 1;
    await json(route, { url: playbackUrl, expiresAt: expiresAt() });
  });

  await page.route("**/api/cloudinary/asset", async route => {
    calls.delete += 1;
    await json(route, { deleted: true });
  });

  await page.route("**/api/transcribe", async route => {
    calls.transcribe += 1;
    if (transcription === "network") {
      await route.abort("failed");
      return;
    }
    if (transcription === "quota") {
      await json(route, { error: { code: "PROVIDER_QUOTA_EXCEEDED", message: "Hết quota E2E." } }, 429);
      return;
    }
    if (transcription === "malformed") {
      await json(route, { chunk: { index: "bad" }, segments: [{ timestamp: -4 }], totalChunks: -1 });
      return;
    }
    await json(route, {
      chunk: { id: "chunk-0-0-2000", index: 0, start: 0, end: duration },
      segments: [{ id: segmentId, start: 0.2, end: 1.3, originalText: english, translatedText: "", status: "pending" }],
      totalChunks: 1,
      assetId: "e2e-asset-id",
      assetVersion: 1,
      duration,
    });
  });

  await page.route("**/api/translate", async route => {
    calls.translate += 1;
    if (translation === "network") {
      await route.abort("failed");
      return;
    }
    if (translation === "quota") {
      await json(route, { error: { code: "PROVIDER_QUOTA_EXCEEDED", message: "Hết quota E2E." } }, 429);
      return;
    }
    const input = route.request().postDataJSON() as { segments: Array<{ id: string }> };
    await json(route, {
      results: input.segments.map(segment => ({ id: segment.id, translatedText: vietnamese, status: "completed" })),
    });
  });

  await page.route("https://res.cloudinary.com/e2e/**", async route => {
    await route.fulfill({ status: 200, contentType: "audio/wav", body: audio });
  });

  return {
    calls,
    setUploadFails(value: boolean) { uploadFails = value; },
    setTranscription(value: E2eOptions["transcription"] & {}) { transcription = value; },
    setTranslation(value: E2eOptions["translation"] & {}) { translation = value; },
  };
}

async function uploadWave(page: Page, name = "lesson.wav") {
  await page.getByLabel("Chọn file audio", { exact: true }).setInputFiles({
    name,
    mimeType: "audio/wav",
    buffer: silentWave(),
  });
  await expect(page.getByRole("button", { name: "Nghe audio", exact: true })).toBeVisible();
}

test("uploads, transcribes, translates, plays, exports and restores project history", async ({ page }, testInfo) => {
  const providers = await mockProviders(page);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));

  await page.goto("/");
  await uploadWave(page);
  await expect.poll(() => providers.calls.sign).toBe(1);
  await expect.poll(() => providers.calls.directUpload).toBe(1);
  await expect.poll(() => providers.calls.verify).toBe(1);

  await page.getByRole("button", { name: "Nhận diện lời thoại", exact: true }).click();
  await expect(page.getByText("Đã nhận diện: 1/1 đoạn.", { exact: true })).toBeVisible();
  await expect(page.getByText(english, { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Dịch các đoạn đang chờ", exact: true }).click();
  await expect(page.getByText(vietnamese, { exact: true })).toBeVisible();
  await expect.poll(() => providers.calls.translate).toBe(1);

  await page.getByRole("button", { name: "Nghe audio", exact: true }).click();
  await expect.poll(() => providers.calls.playback).toBe(1);
  const player = page.locator("audio");
  await expect.poll(() => player.evaluate(audioElement => !(audioElement as HTMLAudioElement).paused)).toBe(true);
  await expect(page.locator(`[data-segment-id="${segmentId}"]`)).toHaveAttribute("aria-current", "true");

  await page.getByLabel("Định dạng xuất", { exact: true }).selectOption("srt");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Tải transcript", exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain(".both.srt");
  const downloadPath = testInfo.outputPath("export.srt");
  await download.saveAs(downloadPath);
  const srt = await readFile(downloadPath, "utf8");
  expect(srt).toContain("00:00:00,200 --> 00:00:01,300");
  expect(srt).toContain(english);
  expect(srt).toContain(vietnamese);

  await page.reload();
  await expect(page.getByRole("heading", { name: "lesson.wav", exact: true })).toBeVisible();
  await expect(page.getByText(english, { exact: true })).toBeVisible();
  await expect(page.getByText(vietnamese, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Nghe audio", exact: true }).click();
  await expect.poll(() => providers.calls.playback).toBe(2);
  await expect.poll(() => player.evaluate(audioElement => !(audioElement as HTMLAudioElement).paused)).toBe(true);

  expect(errors).toEqual([]);
});

test("rejects empty and malformed audio without signing or uploading", async ({ page }) => {
  const providers = await mockProviders(page);
  await page.goto("/");

  await page.getByLabel("Chọn file audio", { exact: true }).setInputFiles({
    name: "empty.wav",
    mimeType: "audio/wav",
    buffer: Buffer.alloc(0),
  });
  await expect(page.getByRole("alert")).toContainText("rỗng");

  await page.getByLabel("Chọn file audio", { exact: true }).setInputFiles({
    name: "forged.wav",
    mimeType: "audio/wav",
    buffer: Buffer.from("not a wave file"),
  });
  await expect(page.getByRole("alert")).toContainText("Nội dung file không phải audio hợp lệ");
  expect(providers.calls.sign).toBe(0);
  expect(providers.calls.directUpload).toBe(0);
});

test("keeps an interrupted upload recoverable and can verify it later", async ({ page }) => {
  const providers = await mockProviders(page, { uploadFails: true });
  await page.goto("/");
  await page.getByLabel("Chọn file audio", { exact: true }).setInputFiles({
    name: "interrupted.wav",
    mimeType: "audio/wav",
    buffer: silentWave(),
  });
  await expect(page.getByText("Upload chưa được xác minh.", { exact: false })).toBeVisible();
  await expect(page.getByText("Cần kiểm tra hoặc dọn file còn trên Cloudinary.", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Upload bị gián đoạn");
  expect(providers.calls.verify).toBe(0);

  providers.setUploadFails(false);
  await page.getByRole("button", { name: "Kiểm tra upload", exact: true }).click();
  await expect(page.getByRole("button", { name: "Nghe audio", exact: true })).toBeVisible();
  expect(providers.calls.verify).toBe(1);
});

test("stops on transcription quota, resumes explicitly and rejects malformed provider output", async ({ page }) => {
  const providers = await mockProviders(page, { transcription: "quota" });
  await page.goto("/");
  await uploadWave(page);
  await page.getByRole("button", { name: "Nhận diện lời thoại", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Hết quota E2E.");
  expect(providers.calls.transcribe).toBe(1);

  providers.setTranscription("success");
  await page.getByRole("button", { name: "Thử nhận diện lại", exact: true }).click();
  await expect(page.getByText("Đã nhận diện: 1/1 đoạn.", { exact: true })).toBeVisible();
  expect(providers.calls.transcribe).toBe(2);
});

test("does not retry malformed or quota-limited translation responses and keeps the transcript", async ({ page }) => {
  const providers = await mockProviders(page, { transcription: "malformed", translation: "quota" });
  await page.goto("/");
  await uploadWave(page);
  await page.getByRole("button", { name: "Nhận diện lời thoại", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Kết quả nhận diện không hợp lệ");
  expect(providers.calls.transcribe).toBe(1);

  providers.setTranscription("success");
  await page.getByRole("button", { name: "Thử nhận diện lại", exact: true }).click();
  await expect(page.getByText("Đã nhận diện: 1/1 đoạn.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Dịch các đoạn đang chờ", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Hết quota E2E.");
  expect(providers.calls.translate).toBe(1);
  await expect(page.getByText(english, { exact: true })).toBeVisible();
  await expect(page.getByText(vietnamese, { exact: true })).toHaveCount(0);
});

test("removes uploaded asset only after the owner confirms deletion", async ({ page }) => {
  const providers = await mockProviders(page);
  await page.goto("/");
  await uploadWave(page);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Xóa lesson.wav", exact: true }).click();
  await expect(page.getByText("Đã xóa audio khỏi Cloudinary và trình duyệt.", { exact: true })).toBeVisible();
  expect(providers.calls.delete).toBe(1);
  await expect(page.getByText("Chưa có audio. Thêm một bài nghe để bắt đầu.", { exact: true })).toBeVisible();
});
