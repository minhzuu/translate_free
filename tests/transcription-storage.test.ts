import assert from "node:assert/strict";
import test from "node:test";
import { loadTranscription, removeTranscription, saveTranscription } from "@/lib/transcription-storage";
import { planTranscriptionChunks } from "@/lib/transcription-core";
import type { TranscriptionCheckpoint } from "@/types/transcription";

const publicId = "audio-translator/11111111-1111-4111-8111-111111111111";

function makeCheckpoint(): TranscriptionCheckpoint {
  const chunks = planTranscriptionChunks(60);
  return {
    publicId,
    assetId: "cloudinary-asset-123",
    assetVersion: 1234567890,
    duration: 60,
    language: "en",
    chunks,
    completedChunks: [{
      chunkId: chunks[0].id,
      segments: [{
        id: `${chunks[0].id}-segment-0-1000`,
        start: 1,
        end: 2,
        originalText: "A short transcript.",
        translatedText: "",
        status: "pending",
      }],
    }],
    status: "processing",
    updatedAt: "2026-12-29T00:00:00.000Z",
  };
}

function createMemoryIndexedDb() {
  const records = new Map<string, unknown>();
  const stores = new Set<string>();
  const database = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string) => { stores.add(name); return {}; },
    close: () => undefined,
    transaction: () => {
      const transaction = {
        oncomplete: null as ((event: Event) => void) | null,
        onerror: null as ((event: Event) => void) | null,
        onabort: null as ((event: Event) => void) | null,
        objectStore: () => ({
          get: (key: string) => makeRequest(transaction, () => records.get(key)),
          put: (value: unknown) => makeRequest(transaction, () => {
            const record = structuredClone(value) as { publicId: string };
            records.set(record.publicId, record);
            return record.publicId;
          }),
          delete: (key: string) => makeRequest(transaction, () => { records.delete(key); return undefined; }),
        }),
      };
      return transaction;
    },
  };
  return {
    open: () => {
      const request = {
        result: database,
        onupgradeneeded: null as ((event: Event) => void) | null,
        onsuccess: null as ((event: Event) => void) | null,
        onerror: null as ((event: Event) => void) | null,
        onblocked: null as ((event: Event) => void) | null,
      };
      queueMicrotask(() => {
        request.onupgradeneeded?.(new Event("upgradeneeded"));
        request.onsuccess?.(new Event("success"));
      });
      return request as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

function makeRequest(transaction: { oncomplete: ((event: Event) => void) | null }, action: () => unknown) {
  const request = {
    result: undefined as unknown,
    onsuccess: null as ((event: Event) => void) | null,
    onerror: null as ((event: Event) => void) | null,
  };
  queueMicrotask(() => {
    try {
      request.result = action();
      request.onsuccess?.(new Event("success"));
      queueMicrotask(() => transaction.oncomplete?.(new Event("complete")));
    } catch {
      request.onerror?.(new Event("error"));
    }
  });
  return request as unknown as IDBRequest<unknown>;
}

test("validates checkpoint data, persists completed chunks, and restores active work as paused", async () => {
  const malformed = { ...makeCheckpoint(), chunks: makeCheckpoint().chunks.slice(1) };
  await assert.rejects(saveTranscription(malformed), /saved transcription checkpoint is invalid/i);
  await assert.rejects(loadTranscription("audio-translator/not-a-uuid"), /audio identifier is invalid/i);

  const original = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  try {
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: createMemoryIndexedDb() });
    assert.equal(await loadTranscription(publicId), null);
    await saveTranscription(makeCheckpoint());
    const loaded = await loadTranscription(publicId);
    assert.ok(loaded);
    assert.equal(loaded.status, "paused");
    assert.equal(loaded.completedChunks.length, 1);
    assert.equal(loaded.completedChunks[0].segments[0].originalText, "A short transcript.");
    await removeTranscription(publicId);
    assert.equal(await loadTranscription(publicId), null);
  } finally {
    if (original) Object.defineProperty(globalThis, "indexedDB", original);
    else delete (globalThis as Record<string, unknown>).indexedDB;
  }
});
