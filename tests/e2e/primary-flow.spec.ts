import { expect, test, type Page, type Route } from "@playwright/test";

const origin = "http://127.0.0.1:3100";
const publicId = "audio-translator/11111111-1111-4111-8111-111111111111";
const ownerToken = "e2e-owner-capability-with-enough-bytes.fake-signature-value";
const playbackUrl = "https://res.cloudinary.com/e2e/audio/upload/v1/lesson.wav";
const defaultDuration = 2;
const english = "A short test sentence.";
const secondEnglish = "A second test sentence.";
const activeSessionKey = "translate-free:active-audio-session";
const pendingAudioCleanupsKey = "translate-free:pending-audio-cleanups";
const audioCleanupRetryAtKey = "translate-free:audio-cleanup-retry-at";
const uploadDatabase = "translate-free-upload-recovery";
const transcriptionDatabase = "translate-free-transcription-checkpoints";

interface E2eOptions {
  uploadFails?: boolean;
  transcription?: "success" | "silence" | "quota" | "malformed" | "network";
  translation?: "success" | "quota";
  translationDelayMs?: number;
  deleteFails?: boolean;
  deleteFailureStatus?: number;
  deleteFailureCode?: string;
  duration?: number;
  firstChunkDelayMs?: number;
  segmentsPerChunk?: number;
}

interface Calls {
  sign: number;
  directUpload: number;
  verify: number;
  playback: number;
  transcribe: number;
  transcribeChunkIndices: number[];
  translate: number;
  delete: number;
}

function silentWave(seconds = defaultDuration): Buffer {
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

function chunkPlan(sourceDuration: number) {
  const chunks: Array<{ id: string; index: number; start: number; end: number }> = [];
  for (let start = 0, index = 0; start < sourceDuration; start += 27, index += 1) {
    const roundedStart = Math.round(start * 1_000) / 1_000;
    const end = Math.min(start + 28, sourceDuration);
    chunks.push({ id: `chunk-${index}-${Math.round(roundedStart * 1_000)}-${Math.round(end * 1_000)}`, index, start: roundedStart, end });
  }
  return chunks;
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
  const calls: Calls = { sign: 0, directUpload: 0, verify: 0, playback: 0, transcribe: 0, transcribeChunkIndices: [], translate: 0, delete: 0 };
  let uploadFails = options.uploadFails ?? false;
  let transcription = options.transcription ?? "success";
  let translation = options.translation ?? "success";
  let deleteFails = options.deleteFails ?? false;
  let signCount = 0;
  let currentPublicId = publicId;
  const sourceDuration = options.duration ?? defaultDuration;
  const audio = silentWave(sourceDuration);
  const expiresAt = () => new Date(Date.now() + 15 * 60_000).toISOString();

  await page.route("**/api/cloudinary/sign", async route => {
    calls.sign += 1;
    currentPublicId = signCount === 0
      ? publicId
      : `audio-translator/${String(signCount + 1).padStart(8, "0")}-1111-4111-8111-111111111111`;
    signCount += 1;
    await json(route, {
      publicId: currentPublicId,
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
      body: JSON.stringify({ public_id: currentPublicId, asset_id: `e2e-asset-${signCount}` }),
    });
  });

  await page.route("**/api/cloudinary/verify", async route => {
    calls.verify += 1;
    await json(route, {
      asset: {
        assetId: "e2e-asset-id",
        publicId: currentPublicId,
        version: 1,
        resourceType: "video",
        format: "wav",
        duration: sourceDuration,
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
    if (deleteFails) {
      await json(route, {
        error: {
          code: options.deleteFailureCode ?? "E2E_DELETE_FAILED",
          message: options.deleteFailureCode === "UPLOAD_NOT_SETTLED"
            ? "The Cloudinary upload is not settled yet."
            : "E2E delete temporarily failed.",
        },
      }, options.deleteFailureStatus ?? 503);
      return;
    }
    await json(route, { deleted: true });
  });

  await page.route("**/api/transcribe", async route => {
    calls.transcribe += 1;
    const request = route.request().postDataJSON() as { chunkIndex: number };
    calls.transcribeChunkIndices.push(request.chunkIndex);
    if (request.chunkIndex === 0 && options.firstChunkDelayMs) {
      await new Promise(resolve => setTimeout(resolve, options.firstChunkDelayMs));
    }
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
    const chunk = chunkPlan(sourceDuration)[request.chunkIndex];
    if (!chunk) {
      await json(route, { error: { code: "INVALID_CHUNK", message: "Chunk E2E không hợp lệ." } }, 400);
      return;
    }
    const segmentCount = Math.min(options.segmentsPerChunk ?? 1, Math.ceil(chunk.end - chunk.start));
    await json(route, {
      chunk,
      segments: transcription === "silence" ? [] : Array.from({ length: segmentCount }, (_, segmentIndex) => {
        const start = chunk.start + 0.2 + segmentIndex * 1;
        const end = Math.min(start + 0.6, chunk.end);
        return {
          id: `${chunk.id}-segment-${segmentIndex}-${Math.round(start * 1_000)}`,
          start,
          end,
          originalText: request.chunkIndex === 1 ? secondEnglish : segmentCount === 1 ? english : `Test sentence ${segmentIndex + 1}.`,
          translatedText: "",
          status: "pending",
        };
      }),
      totalChunks: chunkPlan(sourceDuration).length,
      assetId: "e2e-asset-id",
      assetVersion: 1,
      duration: sourceDuration,
    });
  });

  await page.route("**/api/translate", async route => {
    calls.translate += 1;
    const request = route.request().postDataJSON() as { segments: Array<{ id: string }> };
    if (options.translationDelayMs) {
      await new Promise(resolve => setTimeout(resolve, options.translationDelayMs));
    }
    if (translation === "quota") {
      await json(route, { error: { code: "PROVIDER_QUOTA_EXCEEDED", message: "Hết quota dịch E2E." } }, 429);
      return;
    }
    await json(route, {
      results: request.segments.map(segment => ({
        id: segment.id,
        translatedText: "Một câu kiểm tra ngắn.",
        status: "completed",
      })),
    });
  });

  await page.route("https://res.cloudinary.com/e2e/**", async route => {
    const range = route.request().headers().range;
    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) {
        await route.fulfill({ status: 416, headers: { "Content-Range": `bytes */${audio.length}` } });
        return;
      }
      const start = Number(match[1]);
      const end = Math.min(match[2] ? Number(match[2]) : audio.length - 1, audio.length - 1);
      if (start >= audio.length || start > end) {
        await route.fulfill({ status: 416, headers: { "Content-Range": `bytes */${audio.length}` } });
        return;
      }
      const body = audio.subarray(start, end + 1);
      await route.fulfill({
        status: 206,
        headers: {
          "Accept-Ranges": "bytes",
          "Content-Range": `bytes ${start}-${end}/${audio.length}`,
          "Content-Length": String(body.length),
          "Content-Type": "audio/wav",
        },
        body,
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Length": String(audio.length),
        "Content-Type": "audio/wav",
      },
      body: audio,
    });
  });

  return {
    calls,
    setUploadFails(value: boolean) { uploadFails = value; },
    setTranscription(value: E2eOptions["transcription"] & {}) { transcription = value; },
    setTranslation(value: NonNullable<E2eOptions["translation"]>) { translation = value; },
    setDeleteFails(value: boolean) { deleteFails = value; },
  };
}

async function uploadWave(page: Page, name = "lesson.wav", seconds = defaultDuration) {
  const picker = page.getByLabel("Chọn file audio", { exact: true });
  await expect(picker).toBeEnabled();
  await picker.setInputFiles({
    name,
    mimeType: "audio/wav",
    buffer: silentWave(seconds),
  });
}

async function countStoreRecords(page: Page, databaseName: string, storeName: string) {
  return page.evaluate(({ databaseName, storeName }) => new Promise<number>((resolve, reject) => {
    const request = indexedDB.open(databaseName);
    request.onerror = () => reject(request.error ?? new Error("Could not open the test database."));
    request.onsuccess = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(storeName)) {
        database.close();
        resolve(0);
        return;
      }
      const transaction = database.transaction(storeName, "readonly");
      const count = transaction.objectStore(storeName).count();
      let result = 0;
      count.onsuccess = () => { result = count.result; };
      transaction.oncomplete = () => { database.close(); resolve(result); };
      transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error("Could not read the test database.")); };
    };
  }), { databaseName, storeName });
}

async function readStoreRecords(page: Page, databaseName: string, storeName: string) {
  return page.evaluate(({ databaseName, storeName }) => new Promise<unknown[]>((resolve, reject) => {
    const request = indexedDB.open(databaseName);
    request.onerror = () => reject(request.error ?? new Error("Could not open the test database."));
    request.onsuccess = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(storeName)) {
        database.close();
        resolve([]);
        return;
      }
      const transaction = database.transaction(storeName, "readonly");
      const records = transaction.objectStore(storeName).getAll();
      let result: unknown[] = [];
      records.onsuccess = () => { result = records.result; };
      transaction.oncomplete = () => { database.close(); resolve(result); };
      transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error("Could not read the test database.")); };
    };
  }), { databaseName, storeName });
}

async function expectActiveSession(page: Page, expectedPublicId = publicId) {
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), activeSessionKey)).not.toBeNull();
  const session = await page.evaluate(key => localStorage.getItem(key), activeSessionKey);
  expect(JSON.parse(session ?? "null")).toMatchObject({ publicId: expectedPublicId });
}

async function expectLocalSessionData(page: Page, expectedCount: number) {
  await expect.poll(() => countStoreRecords(page, uploadDatabase, "uploads")).toBe(expectedCount);
  await expect.poll(() => countStoreRecords(page, transcriptionDatabase, "checkpoints")).toBe(expectedCount);
}

async function waitForDefaultTranscription(page: Page, calls: Calls, expectedCalls = 1) {
  await expect.poll(() => calls.transcribe).toBe(expectedCalls);
  await expect(page.getByText("Hoàn tất: 1/1 đoạn.", { exact: true })).toBeVisible();
  const transcript = page.getByRole("region", { name: "Transcript", exact: true });
  await expect(transcript).toContainText(english);
  await expect(transcript.getByRole("list", { name: "Các đoạn transcript", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nghe từ 00:00.200", exact: true })).toBeVisible();
}

function activeTranscript(page: Page) {
  return page.getByRole("region", { name: "Transcript", exact: true });
}

function transcriptItems(page: Page) {
  return page.locator('ol[aria-label="Các đoạn transcript"] li[data-segment-id]');
}

async function seekAudio(audio: ReturnType<Page["locator"]>, target: number) {
  await audio.evaluate((element, time) => new Promise<void>(resolve => {
    const player = element as HTMLAudioElement;
    player.addEventListener("seeked", () => resolve(), { once: true });
    player.currentTime = time;
  }), target);
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).currentTime)).toBeCloseTo(target, 1);
}

test("shows only the audio input and transcript workspace", async ({ page }) => {
  const providers = await mockProviders(page);
  await page.goto("/");

  await expect(page.getByRole("button", { name: "Chọn file audio", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Copy transcript", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Xong", exact: true })).toHaveCount(0);
  await expect(page.locator("audio")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Nhận diện lời thoại", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Dịch các đoạn đang chờ", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Khôi phục JSON", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sao lưu project", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Tải transcript", exact: true })).toHaveCount(0);
  await expect(page.getByText("Quản lý bài nghe", { exact: true })).toHaveCount(0);

  expect(providers.calls.sign).toBe(0);
  expect(providers.calls.directUpload).toBe(0);
  expect(providers.calls.transcribe).toBe(0);
  expect(providers.calls.translate).toBe(0);
  expect(providers.calls.playback).toBe(0);
});

test("automatically transcribes, copies plain text, and Xong clears the current session", async ({ page }) => {
  const providers = await mockProviders(page);
  const dialogs: string[] = [];
  page.on("dialog", async dialog => {
    dialogs.push(dialog.message());
    await dialog.accept();
  });

  await page.goto("/");
  await uploadWave(page);
  await waitForDefaultTranscription(page, providers.calls);
  await expectActiveSession(page);
  await expectLocalSessionData(page, 1);

  const transcript = activeTranscript(page);
  await expect(transcript).toBeVisible();
  await expect(transcript).toContainText("00:00.200");
  await expect(transcript).toContainText(english);
  await expect(page.getByRole("button", { name: "Nhận diện lời thoại", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Dịch các đoạn đang chờ", exact: true })).toHaveCount(0);
  const audio = page.locator('audio[aria-label="Nghe lại audio"]');
  await expect(audio).toHaveCount(1);
  await expect(audio).not.toHaveAttribute("src", /.+/);
  await expect(page.getByRole("checkbox", { name: "Tự cuộn theo audio" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Tải transcript", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sao lưu project", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Khôi phục JSON", exact: true })).toHaveCount(0);
  await expect(page.getByText("Quản lý bài nghe", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Chọn file audio", { exact: true })).toBeDisabled();

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy transcript", exact: true }).click();
  await expect(page.getByText("Đã copy transcript.", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(english);
  expect(await page.evaluate(() => navigator.clipboard.readText())).not.toMatch(/\b\d{1,2}:\d{2}\b/);

  await page.getByRole("button", { name: "Xong", exact: true }).click();
  await expect.poll(() => providers.calls.delete).toBe(1);
  await expect(page.getByRole("button", { name: "Chọn file audio", exact: true })).toBeEnabled();
  await expect(page.getByRole("textbox", { name: "Transcript", exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Xong", exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), activeSessionKey)).toBeNull();
  await expectLocalSessionData(page, 0);
  expect(dialogs).toEqual([]);

  await page.reload();
  await expect(page.getByRole("button", { name: "Chọn file audio", exact: true })).toBeEnabled();
  await expect(page.getByRole("textbox", { name: "Transcript", exact: true })).toHaveValue("");
  expect(providers.calls.transcribe).toBe(1);
  expect(providers.calls.delete).toBe(1);
  expect(providers.calls.translate).toBe(0);
  expect(providers.calls.playback).toBe(0);
});

test("Tạo mới clears a completed session and stops its playing audio before accepting the same file again", async ({ page }) => {
  const providers = await mockProviders(page);
  await page.goto("/");
  await uploadWave(page, "lesson.wav");
  await waitForDefaultTranscription(page, providers.calls);

  const audio = page.locator('audio[aria-label="Nghe lại audio"]');
  await page.getByRole("button", { name: "Nghe audio", exact: true }).click();
  await expect.poll(() => providers.calls.playback).toBe(1);
  await expect.poll(() => audio.evaluate(element => !(element as HTMLAudioElement).paused)).toBe(true);
  await audio.evaluate(element => {
    (window as Window & { __e2eOldAudio?: HTMLAudioElement }).__e2eOldAudio = element as HTMLAudioElement;
  });

  await page.getByRole("button", { name: "Tạo mới", exact: true }).click();
  await expect.poll(() => providers.calls.delete).toBe(1);
  await expect(page.locator("audio")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => {
    const player = (window as Window & { __e2eOldAudio?: HTMLAudioElement }).__e2eOldAudio;
    return { paused: player?.paused, src: player?.getAttribute("src") ?? null };
  })).toEqual({ paused: true, src: null });
  await expect(page.getByLabel("Chọn file audio", { exact: true })).toBeEnabled();
  await expect(page.getByRole("textbox", { name: "Transcript", exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Tạo mới", exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), activeSessionKey)).toBeNull();
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), pendingAudioCleanupsKey)).toBeNull();
  await expectLocalSessionData(page, 0);

  await uploadWave(page, "lesson.wav");
  await waitForDefaultTranscription(page, providers.calls, 2);
  await expectActiveSession(page, "audio-translator/00000002-1111-4111-8111-111111111111");
  await expectLocalSessionData(page, 1);
  expect(providers.calls.sign).toBe(2);
  expect(providers.calls.directUpload).toBe(2);
  expect(providers.calls.verify).toBe(2);
  expect(providers.calls.transcribeChunkIndices).toEqual([0, 0]);
});

test("Tạo mới closes an unsettled session and automatically retries its cleanup beside a new session", async ({ page }) => {
  const providers = await mockProviders(page, {
    deleteFails: true,
    deleteFailureStatus: 409,
    deleteFailureCode: "UPLOAD_NOT_SETTLED",
  });
  await page.goto("/");
  await uploadWave(page, "lesson.wav");
  await waitForDefaultTranscription(page, providers.calls);

  await page.getByRole("button", { name: "Tạo mới", exact: true }).click();
  await expect.poll(() => providers.calls.delete).toBe(1);
  await expect(page.getByLabel("Chọn file audio", { exact: true })).toBeEnabled();
  await expect(page.getByRole("textbox", { name: "Transcript", exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Xong", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Thử dọn audio cũ", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Đã xóa trên Cloudinary", exact: true })).toHaveCount(0);
  await expect(page.getByText("Còn bản ghi chờ dọn từ phiên trước.", { exact: true })).toHaveCount(0);
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), activeSessionKey)).toBeNull();
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "[]"), pendingAudioCleanupsKey)).toEqual([publicId]);
  await expect.poll(() => countStoreRecords(page, transcriptionDatabase, "checkpoints")).toBe(0);
  await expect.poll(() => countStoreRecords(page, uploadDatabase, "uploads")).toBe(1);
  await expect.poll(() => readStoreRecords(page, uploadDatabase, "uploads")).toMatchObject([
    { publicId, status: "cleanup-needed" },
  ]);

  await uploadWave(page, "lesson-2.wav");
  await waitForDefaultTranscription(page, providers.calls, 2);
  const secondPublicId = "audio-translator/00000002-1111-4111-8111-111111111111";
  await expectActiveSession(page, secondPublicId);
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "[]"), pendingAudioCleanupsKey)).toEqual([publicId]);
  await expect.poll(() => countStoreRecords(page, uploadDatabase, "uploads")).toBe(2);
  await expect.poll(() => countStoreRecords(page, transcriptionDatabase, "checkpoints")).toBe(1);

  providers.setDeleteFails(false);
  await page.evaluate(key => localStorage.setItem(key, "{}"), audioCleanupRetryAtKey);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => providers.calls.delete).toBe(2);
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), pendingAudioCleanupsKey)).toBeNull();
  await expect.poll(() => countStoreRecords(page, uploadDatabase, "uploads")).toBe(1);
  await expect.poll(() => countStoreRecords(page, transcriptionDatabase, "checkpoints")).toBe(1);
  await expectActiveSession(page, secondPublicId);
  await expect(activeTranscript(page)).toContainText(english);
});

test("automatically cleans a queued old upload after refresh without touching the active session", async ({ page }) => {
  const providers = await mockProviders(page, { deleteFails: true, deleteFailureStatus: 409, deleteFailureCode: "UPLOAD_NOT_SETTLED" });
  await page.goto("/");
  await uploadWave(page);
  await waitForDefaultTranscription(page, providers.calls);
  await page.getByRole("button", { name: "Tạo mới", exact: true }).click();
  await expect.poll(() => providers.calls.delete).toBe(1);
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "[]"), pendingAudioCleanupsKey)).toEqual([publicId]);

  await uploadWave(page, "new.wav");
  await waitForDefaultTranscription(page, providers.calls, 2);
  const secondPublicId = "audio-translator/00000002-1111-4111-8111-111111111111";
  await expectActiveSession(page, secondPublicId);
  await expect.poll(() => countStoreRecords(page, uploadDatabase, "uploads")).toBe(2);
  await expect.poll(() => countStoreRecords(page, transcriptionDatabase, "checkpoints")).toBe(1);

  providers.setDeleteFails(false);
  await page.evaluate(key => localStorage.setItem(key, "{}"), audioCleanupRetryAtKey);
  await page.reload();
  await expect(activeTranscript(page)).toContainText(english);
  await expectActiveSession(page, secondPublicId);
  await expect.poll(() => providers.calls.delete).toBe(2);
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), pendingAudioCleanupsKey)).toBeNull();
  await expect.poll(() => countStoreRecords(page, uploadDatabase, "uploads")).toBe(1);
  await expect.poll(() => countStoreRecords(page, transcriptionDatabase, "checkpoints")).toBe(1);
  await expect(page.getByRole("button", { name: "Thử dọn audio cũ", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Đã xóa trên Cloudinary", exact: true })).toHaveCount(0);
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  expect(providers.calls.delete).toBe(2);
  expect(providers.calls.transcribe).toBe(2);
});

test("keeps a temporarily failed queued cleanup and waits until it is due or the tab comes online", async ({ page }) => {
  const providers = await mockProviders(page, { deleteFails: true, deleteFailureStatus: 503 });
  await page.goto("/");
  await uploadWave(page);
  await waitForDefaultTranscription(page, providers.calls);
  await page.getByRole("button", { name: "Tạo mới", exact: true }).click();
  await expect.poll(() => providers.calls.delete).toBe(1);
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "[]"), pendingAudioCleanupsKey)).toEqual([publicId]);

  await uploadWave(page, "new.wav");
  await waitForDefaultTranscription(page, providers.calls, 2);
  const secondPublicId = "audio-translator/00000002-1111-4111-8111-111111111111";
  await expectActiveSession(page, secondPublicId);
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "{}"), audioCleanupRetryAtKey)).toMatchObject({
    [publicId]: expect.any(Number),
  });
  await expect.poll(() => page.evaluate(key => Number(JSON.parse(localStorage.getItem(key) ?? "{}")["audio-translator/11111111-1111-4111-8111-111111111111"]), audioCleanupRetryAtKey)).toBeGreaterThan(Date.now());

  providers.setDeleteFails(false);
  await page.waitForTimeout(1_200);
  expect(providers.calls.delete).toBe(1);
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "[]"), pendingAudioCleanupsKey)).toEqual([publicId]);
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Thử dọn audio cũ", exact: true })).toHaveCount(0);

  await page.evaluate(key => {
    const retryAt = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, number>;
    retryAt["audio-translator/11111111-1111-4111-8111-111111111111"] = 0;
    localStorage.setItem(key, JSON.stringify(retryAt));
  }, audioCleanupRetryAtKey);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => providers.calls.delete).toBe(2);
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), pendingAudioCleanupsKey)).toBeNull();
  await expect.poll(() => countStoreRecords(page, uploadDatabase, "uploads")).toBe(1);
  await expect.poll(() => countStoreRecords(page, transcriptionDatabase, "checkpoints")).toBe(1);
  await expectActiveSession(page, secondPublicId);
  await expect(activeTranscript(page)).toContainText(english);
});

test("toggles Vietnamese inside the timed segment and keeps cached translations out of the clipboard", async ({ page }) => {
  const providers = await mockProviders(page);
  await page.goto("/");
  await uploadWave(page);
  await waitForDefaultTranscription(page, providers.calls);

  const toggle = page.getByRole("button", { name: "Tiếng Việt", exact: true });
  const item = transcriptItems(page).first();
  const segmentId = await item.getAttribute("data-segment-id");
  const timestamp = item.getByRole("button", { name: "Nghe từ 00:00.200", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toBeEnabled();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => providers.calls.translate).toBe(1);
  await expect(item.locator('p[lang="en"]')).toHaveText(english);
  await expect(item.locator('p[lang="vi"]')).toHaveText("Một câu kiểm tra ngắn.");
  await expect(item).toHaveAttribute("data-segment-id", segmentId ?? "");
  await expect(timestamp).toBeVisible();

  await page.getByRole("button", { name: "Nghe audio", exact: true }).click();
  await expect.poll(() => providers.calls.playback).toBe(1);
  await expect.poll(() => page.locator('audio[aria-label="Nghe lại audio"]').evaluate(element => (element as HTMLAudioElement).currentTime)).toBeGreaterThanOrEqual(0.2);
  await expect(item).toHaveAttribute("aria-current", "true");

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy transcript", exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(english);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(item.locator('p[lang="vi"]')).toHaveCount(0);
  await expect(item).toHaveAttribute("aria-current", "true");
  await expect(timestamp).toBeVisible();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(item.locator('p[lang="vi"]')).toHaveText("Một câu kiểm tra ngắn.");
  expect(providers.calls.translate).toBe(1);
});

test("keeps English visible after a translation quota error and retries only when requested", async ({ page }) => {
  const providers = await mockProviders(page, { translation: "quota" });
  await page.goto("/");
  await uploadWave(page);
  await waitForDefaultTranscription(page, providers.calls);

  const toggle = page.getByRole("button", { name: "Tiếng Việt", exact: true });
  const item = transcriptItems(page).first();
  await toggle.click();
  await expect.poll(() => providers.calls.translate).toBe(1);
  await expect(page.locator("main").getByRole("alert")).toContainText("Hết quota dịch E2E.");
  await expect(item.locator('p[lang="en"]')).toHaveText(english);
  await expect(item.locator('p[lang="vi"]')).toContainText("Chưa có bản dịch.");
  await expect(page.getByRole("button", { name: "Thử dịch lại", exact: true })).toBeVisible();
  await page.waitForTimeout(250);
  expect(providers.calls.translate).toBe(1);

  providers.setTranslation("success");
  await page.getByRole("button", { name: "Thử dịch lại", exact: true }).click();
  await expect.poll(() => providers.calls.translate).toBe(2);
  await expect(item.locator('p[lang="en"]')).toHaveText(english);
  await expect(item.locator('p[lang="vi"]')).toHaveText("Một câu kiểm tra ngắn.");
});

test("restores cached Vietnamese after refresh without sending another translation request", async ({ page }) => {
  const providers = await mockProviders(page);
  await page.goto("/");
  await uploadWave(page);
  await waitForDefaultTranscription(page, providers.calls);

  await page.getByRole("button", { name: "Tiếng Việt", exact: true }).click();
  await expect.poll(() => providers.calls.translate).toBe(1);
  await expect(transcriptItems(page).first().locator('p[lang="vi"]')).toHaveText("Một câu kiểm tra ngắn.");

  await page.reload();
  await expect(page.getByRole("button", { name: "Tiếng Việt", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(activeTranscript(page)).toContainText(english);
  await expect(activeTranscript(page).locator('p[lang="vi"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Tiếng Việt", exact: true }).click();
  await expect(activeTranscript(page).locator('p[lang="vi"]')).toHaveText("Một câu kiểm tra ngắn.");
  expect(providers.calls.transcribe).toBe(1);
  expect(providers.calls.translate).toBe(1);
});

test("keeps Xong and Tạo mới disabled during translation while audio playback remains available", async ({ page }) => {
  const providers = await mockProviders(page, { translationDelayMs: 1_500 });
  await page.goto("/");
  await uploadWave(page);
  await waitForDefaultTranscription(page, providers.calls);

  await page.getByRole("button", { name: "Tiếng Việt", exact: true }).click();
  await expect.poll(() => providers.calls.translate).toBe(1);
  await expect(page.getByText("Đang dịch sang tiếng Việt…", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Xong", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Tạo mới", exact: true })).toBeDisabled();
  const listenButton = page.getByRole("button", { name: "Nghe audio", exact: true });
  await expect(listenButton).toBeEnabled();
  await listenButton.click();
  await expect.poll(() => providers.calls.playback).toBe(1);
  await expect(page.locator('audio[aria-label="Nghe lại audio"]')).toHaveAttribute("src", playbackUrl);
  await expect(page.getByRole("button", { name: "Xong", exact: true })).toBeDisabled();

  await expect(transcriptItems(page).first().locator('p[lang="vi"]')).toHaveText("Một câu kiểm tra ngắn.");
  await expect(page.getByRole("button", { name: "Xong", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Tạo mới", exact: true })).toBeEnabled();
});

test("plays audio on demand, follows the active transcript segment, and reuses the playback URL", async ({ page }) => {
  const providers = await mockProviders(page);
  await page.goto("/");
  await uploadWave(page);
  await waitForDefaultTranscription(page, providers.calls);

  const audio = page.locator('audio[aria-label="Nghe lại audio"]');
  const segment = transcriptItems(page).first();
  await expect(audio).not.toHaveAttribute("src", /.+/);
  await page.getByRole("button", { name: "Nghe audio", exact: true }).click();
  await expect.poll(() => providers.calls.playback).toBe(1);
  await expect(audio).toHaveAttribute("src", playbackUrl);
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).currentTime)).toBeGreaterThan(0);
  await expect.poll(() => audio.evaluate(element => !(element as HTMLAudioElement).paused)).toBe(true);
  await expect(segment).toHaveAttribute("aria-current", "true");

  await page.getByRole("button", { name: "Tạm dừng phát", exact: true }).click();
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).paused)).toBe(true);
  await page.getByLabel("Tốc độ phát", { exact: true }).selectOption("1.5");
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).playbackRate)).toBe(1.5);
  await page.getByRole("slider", { name: "Vị trí phát", exact: true }).fill("0.5");
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).currentTime)).toBeCloseTo(0.5, 1);
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).paused)).toBe(true);
  await page.getByRole("button", { name: "Nghe từ 00:00.200", exact: true }).click();
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).currentTime)).toBeGreaterThanOrEqual(0.2);
  await expect.poll(() => audio.evaluate(element => !(element as HTMLAudioElement).paused)).toBe(true);
  await expect(segment).toHaveAttribute("aria-current", "true");
  expect(providers.calls.playback).toBe(1);

  await audio.evaluate(element => {
    (window as Window & { __e2eAudio?: HTMLAudioElement }).__e2eAudio = element as HTMLAudioElement;
  });
  await page.getByRole("button", { name: "Xong", exact: true }).click();
  await expect.poll(() => providers.calls.delete).toBe(1);
  await expect(page.locator("audio")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => {
    const player = (window as Window & { __e2eAudio?: HTMLAudioElement }).__e2eAudio;
    return { paused: player?.paused, src: player?.getAttribute("src") ?? null };
  })).toEqual({ paused: true, src: null });
  expect(providers.calls.playback).toBe(1);
});

test("tracks the current segment, clears highlights in gaps, and respects the auto-scroll setting", async ({ page }) => {
  const providers = await mockProviders(page, { duration: 10, segmentsPerChunk: 10 });
  await page.goto("/");
  await uploadWave(page, "many-segments.wav", 10);
  await expect.poll(() => providers.calls.transcribe).toBe(1);
  await expect(page.getByText("Hoàn tất: 1/1 đoạn.", { exact: true })).toBeVisible();
  await expect(transcriptItems(page)).toHaveCount(10);

  const audio = page.locator('audio[aria-label="Nghe lại audio"]');
  const list = page.locator('ol[aria-label="Các đoạn transcript"]');
  await page.getByRole("button", { name: "Nghe audio", exact: true }).click();
  await expect.poll(() => providers.calls.playback).toBe(1);
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).readyState)).toBeGreaterThanOrEqual(1);
  await audio.evaluate(element => (element as HTMLAudioElement).pause());

  await seekAudio(audio, 5.5);
  const currentItems = page.locator('li[data-segment-id][aria-current="true"]');
  await expect(currentItems).toHaveCount(1);
  await expect(currentItems.first()).toContainText("Test sentence 6.");
  await expect.poll(() => list.evaluate(element => (element as HTMLOListElement).scrollTop)).toBeGreaterThan(0);

  await seekAudio(audio, 5.95);
  await expect(currentItems).toHaveCount(0);

  await page.getByRole("checkbox", { name: "Tự cuộn theo audio" }).uncheck();
  await page.waitForTimeout(350);
  await list.evaluate(element => { (element as HTMLOListElement).scrollTop = 0; });
  await expect.poll(() => list.evaluate(element => (element as HTMLOListElement).scrollTop)).toBe(0);
  await seekAudio(audio, 8.5);
  await expect(currentItems).toHaveCount(1);
  await expect(currentItems.first()).toContainText("Test sentence 9.");
  await expect.poll(() => list.evaluate(element => (element as HTMLOListElement).scrollTop)).toBe(0);
  expect(providers.calls.playback).toBe(1);
});

test("keeps the transcript and local recovery data when Cloudinary cleanup fails, then retries Xong", async ({ page }) => {
  const providers = await mockProviders(page, { deleteFails: true });
  await page.goto("/");
  await uploadWave(page);
  await waitForDefaultTranscription(page, providers.calls);

  await page.getByRole("button", { name: "Xong", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("E2E delete temporarily failed.");
  await expect(activeTranscript(page)).toContainText(english);
  await expect(page.getByRole("button", { name: "Nghe từ 00:00.200", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Xong", exact: true })).toBeVisible();
  await expectActiveSession(page);
  await expectLocalSessionData(page, 1);
  expect(providers.calls.delete).toBe(1);

  providers.setDeleteFails(false);
  await page.getByRole("button", { name: "Xong", exact: true }).click();
  await expect.poll(() => providers.calls.delete).toBe(2);
  await expect(page.getByRole("button", { name: "Chọn file audio", exact: true })).toBeEnabled();
  await expect(page.getByRole("textbox", { name: "Transcript", exact: true })).toHaveValue("");
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), activeSessionKey)).toBeNull();
  await expectLocalSessionData(page, 0);
  expect(providers.calls.transcribe).toBe(1);
});

test("rejects empty and malformed audio before signing or uploading", async ({ page }) => {
  const providers = await mockProviders(page);
  await page.goto("/");
  const picker = page.getByLabel("Chọn file audio", { exact: true });

  await picker.setInputFiles({ name: "empty.wav", mimeType: "audio/wav", buffer: Buffer.alloc(0) });
  await expect(page.locator("main").getByRole("alert")).toContainText("rỗng");
  await picker.setInputFiles({ name: "forged.wav", mimeType: "audio/wav", buffer: Buffer.from("not a wave file") });
  await expect(page.locator("main").getByRole("alert")).toContainText("Nội dung file không phải audio hợp lệ");

  expect(providers.calls.sign).toBe(0);
  expect(providers.calls.directUpload).toBe(0);
  expect(providers.calls.verify).toBe(0);
  expect(providers.calls.transcribe).toBe(0);
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), activeSessionKey)).toBeNull();
});

test("recovers an interrupted upload with Kiểm tra lại and starts transcription once verified", async ({ page }) => {
  const providers = await mockProviders(page, { uploadFails: true });
  await page.goto("/");
  await uploadWave(page, "interrupted.wav");

  await expect(page.locator("main").getByRole("alert")).toContainText("Upload bị gián đoạn");
  await expect(page.getByRole("button", { name: "Kiểm tra lại", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Xong", exact: true })).toBeVisible();
  await expect(page.getByLabel("Chọn file audio", { exact: true })).toBeDisabled();
  expect(providers.calls.sign).toBe(1);
  expect(providers.calls.directUpload).toBe(1);
  expect(providers.calls.verify).toBe(0);
  expect(providers.calls.transcribe).toBe(0);

  await page.getByRole("button", { name: "Kiểm tra lại", exact: true }).click();
  await waitForDefaultTranscription(page, providers.calls);
  await expect.poll(() => providers.calls.verify).toBe(1);
  expect(providers.calls.sign).toBe(1);
  expect(providers.calls.directUpload).toBe(1);
});

test("Xong cleans up an interrupted upload without starting transcription", async ({ page }) => {
  const providers = await mockProviders(page, { uploadFails: true });
  await page.goto("/");
  await uploadWave(page, "interrupted.wav");

  await expect(page.getByRole("button", { name: "Kiểm tra lại", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Xong", exact: true })).toBeVisible();
  await expectActiveSession(page);
  await expect.poll(() => countStoreRecords(page, uploadDatabase, "uploads")).toBe(1);

  await page.getByRole("button", { name: "Xong", exact: true }).click();
  await expect.poll(() => providers.calls.delete).toBe(1);
  await expect(page.getByRole("button", { name: "Chọn file audio", exact: true })).toBeEnabled();
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), activeSessionKey)).toBeNull();
  await expectLocalSessionData(page, 0);
  expect(providers.calls.verify).toBe(0);
  expect(providers.calls.transcribe).toBe(0);
});

test("finishes local cleanup after reload without repeating a confirmed Cloudinary delete", async ({ page }) => {
  const providers = await mockProviders(page);
  await page.addInitScript(() => {
    const failureKey = "e2e-fail-upload-delete-once";
    const originalDelete = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key: IDBValidKey | IDBKeyRange) {
      if (this.name === "uploads" && sessionStorage.getItem(failureKey) === "1") {
        sessionStorage.removeItem(failureKey);
        throw new DOMException("One test-only local cleanup failure.", "UnknownError");
      }
      return originalDelete.call(this, key);
    };
  });

  await page.goto("/");
  await uploadWave(page);
  await waitForDefaultTranscription(page, providers.calls);
  await page.evaluate(() => sessionStorage.setItem("e2e-fail-upload-delete-once", "1"));

  await page.getByRole("button", { name: "Xong", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await expect(page.getByText("Audio tạm đã được xóa. Bấm Xong để dọn nốt dữ liệu phiên.", { exact: true })).toBeVisible();
  const remoteDeleted = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? "null")?.remoteDeleted, activeSessionKey);
  await expect.poll(remoteDeleted).toBe(true);
  await expect.poll(() => countStoreRecords(page, uploadDatabase, "uploads")).toBe(1);
  await expect.poll(() => countStoreRecords(page, transcriptionDatabase, "checkpoints")).toBe(0);
  expect(providers.calls.delete).toBe(1);
  expect(providers.calls.transcribe).toBe(1);

  await page.reload();
  await expect(page.getByText("Audio tạm đã được xóa. Bấm Xong để dọn nốt dữ liệu phiên.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Kiểm tra lại", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Xong", exact: true })).toBeEnabled();
  expect(providers.calls.delete).toBe(1);
  expect(providers.calls.transcribe).toBe(1);

  await page.getByRole("button", { name: "Xong", exact: true }).click();
  await expect(page.getByRole("button", { name: "Chọn file audio", exact: true })).toBeEnabled();
  await expect(page.getByRole("textbox", { name: "Transcript", exact: true })).toHaveValue("");
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), activeSessionKey)).toBeNull();
  await expectLocalSessionData(page, 0);
  expect(providers.calls.delete).toBe(1);
  expect(providers.calls.transcribe).toBe(1);
});

test("does not automatically retry a quota failure after reload; manual Thử lại resumes", async ({ page }) => {
  const providers = await mockProviders(page, { transcription: "quota" });
  await page.goto("/");
  await uploadWave(page);

  await expect.poll(() => providers.calls.transcribe).toBe(1);
  await expect(page.locator("main").getByRole("alert")).toContainText("Hết quota E2E.");
  await expect(page.getByRole("button", { name: "Thử lại", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Thử lại", exact: true })).toBeVisible();
  await expect(page.locator("main").getByRole("alert")).toContainText("Hết quota E2E.");
  expect(providers.calls.transcribe).toBe(1);

  providers.setTranscription("success");
  await page.getByRole("button", { name: "Thử lại", exact: true }).click();
  await waitForDefaultTranscription(page, providers.calls, 2);
  expect(providers.calls.transcribe).toBe(2);
});

test("pauses after one chunk, survives reload, and resumes only the unfinished chunk", async ({ page }) => {
  const providers = await mockProviders(page, { duration: 30, firstChunkDelayMs: 750 });
  await page.goto("/");
  await uploadWave(page, "two-chunks.wav", 30);

  await expect.poll(() => providers.calls.transcribe).toBe(1);
  await expect(page.getByRole("button", { name: "Tạm dừng", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tạo mới", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Tạm dừng", exact: true }).click();
  await expect(page.getByText("Đã lưu tiến độ: 1/2 đoạn.", { exact: true })).toBeVisible();
  await expect(activeTranscript(page)).toContainText(english);
  await expect(page.getByRole("button", { name: "Nghe từ 00:00.200", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nghe audio", exact: true })).toBeDisabled();
  await expect(page.getByRole("slider", { name: "Vị trí phát", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Nghe từ 00:00.200", exact: true })).toBeDisabled();
  await expect(page.getByText("Audio sẵn sàng khi transcript hoàn tất.", { exact: true })).toBeVisible();
  expect(providers.calls.playback).toBe(0);
  expect(providers.calls.transcribeChunkIndices).toEqual([0]);

  await page.reload();
  await expect(page.getByText("Đã lưu tiến độ: 1/2 đoạn.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tiếp tục", exact: true })).toBeVisible();
  expect(providers.calls.transcribeChunkIndices).toEqual([0]);

  await page.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await expect(page.getByText("Hoàn tất: 2/2 đoạn.", { exact: true })).toBeVisible();
  await expect(activeTranscript(page)).toContainText(english);
  await expect(activeTranscript(page)).toContainText(secondEnglish);
  await expect(page.getByRole("button", { name: "Nghe từ 00:00.200", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nghe từ 00:27.200", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nghe audio", exact: true })).toBeEnabled();
  await expect(page.getByRole("slider", { name: "Vị trí phát", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Nghe từ 00:00.200", exact: true })).toBeEnabled();
  expect(providers.calls.playback).toBe(0);
  expect(providers.calls.transcribeChunkIndices).toEqual([0, 1]);
});

test("completes silent audio with an empty transcript and clears it with Xong", async ({ page }) => {
  const providers = await mockProviders(page, { transcription: "silence" });
  await page.goto("/");
  await uploadWave(page, "silent.wav");

  await expect.poll(() => providers.calls.transcribe).toBe(1);
  await expect(page.getByText("Hoàn tất: 1/1 đoạn.", { exact: true })).toBeVisible();
  await expect(page.getByText("Không nhận được lời thoại trong audio này.", { exact: true })).toBeVisible();
  await expect(activeTranscript(page)).toBeVisible();
  await expect(transcriptItems(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Nghe từ/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy transcript", exact: true })).toBeDisabled();
  expect(providers.calls.translate).toBe(0);

  await page.getByRole("button", { name: "Xong", exact: true }).click();
  await expect.poll(() => providers.calls.delete).toBe(1);
  await expect(page.getByRole("button", { name: "Chọn file audio", exact: true })).toBeEnabled();
  await expect(page.getByRole("textbox", { name: "Transcript", exact: true })).toHaveValue("");
  await expectLocalSessionData(page, 0);
});

test("shows an explicit retry for malformed provider output without discarding the current audio", async ({ page }) => {
  const providers = await mockProviders(page, { transcription: "malformed" });
  await page.goto("/");
  await uploadWave(page);

  await expect.poll(() => providers.calls.transcribe).toBe(1);
  await expect(page.locator("main").getByRole("alert")).toContainText("Kết quả transcript không hợp lệ");
  await expect(page.getByRole("button", { name: "Thử lại", exact: true })).toBeVisible();
  await expect(activeTranscript(page)).toBeVisible();
  await expect(transcriptItems(page)).toHaveCount(0);
  await expectActiveSession(page);
  await expectLocalSessionData(page, 1);
  expect(providers.calls.transcribe).toBe(1);
});
