import { z } from "zod";
import { planTranscriptionChunks } from "@/lib/transcription-core";
import type { TranscriptionCheckpoint } from "@/types/transcription";

const DATABASE_NAME = "translate-free-transcription-checkpoints";
const DATABASE_VERSION = 1;
const STORE_NAME = "checkpoints";
const MAX_SEGMENTS_PER_CHUNK = 2_000;
const MAX_TOTAL_SEGMENTS = 10_000;

let databasePromise: Promise<IDBDatabase> | undefined;

const segmentSchema = z.object({
  id: z.string().min(1).max(300),
  start: z.number().finite().nonnegative(),
  end: z.number().finite().positive(),
  originalText: z.string().max(10_000),
  translatedText: z.string().max(10_000),
  status: z.enum(["pending", "processing", "completed", "error"]),
}).strict().refine(segment => segment.end > segment.start);

const checkpointSchema = z.object({
  publicId: z.string().regex(/^audio-translator\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i),
  assetId: z.string().min(1).max(255),
  assetVersion: z.number().int().positive().safe(),
  duration: z.number().finite().positive().max(600),
  language: z.literal("en"),
  chunks: z.array(z.object({
    id: z.string().min(1).max(100),
    index: z.number().int().nonnegative().safe(),
    start: z.number().finite().nonnegative(),
    end: z.number().finite().positive(),
  }).strict()).min(1).max(24),
  completedChunks: z.array(z.object({
    chunkId: z.string().min(1).max(100),
    segments: z.array(segmentSchema).max(MAX_SEGMENTS_PER_CHUNK),
  }).strict()).max(24),
  status: z.enum(["idle", "processing", "paused", "completed", "error"]),
  updatedAt: z.string().refine(value => Number.isFinite(Date.parse(value))),
  error: z.string().max(500).optional(),
}).strict().superRefine((checkpoint, context) => {
  let expected: ReturnType<typeof planTranscriptionChunks>;
  try {
    expected = planTranscriptionChunks(checkpoint.duration);
  } catch {
    context.addIssue({ code: "custom", message: "Invalid source duration." });
    return;
  }

  if (checkpoint.chunks.length !== expected.length || checkpoint.chunks.some((chunk, index) => {
    const plan = expected[index];
    return chunk.id !== plan.id || chunk.index !== plan.index || chunk.start !== plan.start || chunk.end !== plan.end;
  })) {
    context.addIssue({ code: "custom", message: "Chunk plan does not match the source duration." });
  }

  const chunkIds = new Set(checkpoint.chunks.map(chunk => chunk.id));
  const chunkById = new Map(checkpoint.chunks.map(chunk => [chunk.id, chunk]));
  const completedIds = new Set<string>();
  const segmentIds = new Set<string>();
  let segmentCount = 0;
  for (const completed of checkpoint.completedChunks) {
    if (!chunkIds.has(completed.chunkId) || completedIds.has(completed.chunkId)) {
      context.addIssue({ code: "custom", message: "Completed chunk references are invalid." });
    }
    completedIds.add(completed.chunkId);
    segmentCount += completed.segments.length;
    const chunk = chunkById.get(completed.chunkId);
    for (const segment of completed.segments) {
      if (segmentIds.has(segment.id)) {
        context.addIssue({ code: "custom", message: "Segment identifiers must be unique." });
      }
      segmentIds.add(segment.id);
      if (!chunk || segment.start < chunk.start || segment.end > chunk.end || segment.end > checkpoint.duration) {
        context.addIssue({ code: "custom", message: "Segment timestamp is outside its chunk." });
      }
    }
  }
  if (segmentCount > MAX_TOTAL_SEGMENTS) {
    context.addIssue({ code: "custom", message: "Checkpoint contains too many segments." });
  }
  if (checkpoint.status === "completed" && completedIds.size !== checkpoint.chunks.length) {
    context.addIssue({ code: "custom", message: "A completed checkpoint must include every chunk." });
  }
});

export function parseTranscriptionCheckpoint(value: unknown): TranscriptionCheckpoint {
  const parsed = checkpointSchema.safeParse(value);
  if (!parsed.success) throw new Error("The saved transcription checkpoint is invalid.");
  return parsed.data as TranscriptionCheckpoint;
}

const parseCheckpoint = parseTranscriptionCheckpoint;

function isValidPublicId(publicId: string) {
  return /^audio-translator\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(publicId);
}

function openDatabase() {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("This browser does not support local transcription recovery."));
  }
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve, reject) => {
    let wasBlocked = false;
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: "publicId" });
    };
    request.onsuccess = () => {
      const database = request.result;
      if (wasBlocked) {
        database.close();
        return;
      }
      database.onclose = () => { databasePromise = undefined; };
      database.onversionchange = () => {
        database.close();
        databasePromise = undefined;
      };
      resolve(database);
    };
    request.onerror = () => {
      databasePromise = undefined;
      reject(new Error("Could not open local transcription recovery storage."));
    };
    request.onblocked = () => {
      wasBlocked = true;
      databasePromise = undefined;
      reject(new Error("Another tab is using transcription recovery storage. Close it and try again."));
    };
  });
  return databasePromise;
}

function runTransaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) {
  return openDatabase().then(database => new Promise<T>((resolve, reject) => {
    let value!: T;
    const transaction = database.transaction(STORE_NAME, mode);
    const request = operation(transaction.objectStore(STORE_NAME));
    request.onsuccess = () => { value = request.result; };
    request.onerror = () => reject(new Error("Could not access local transcription recovery storage."));
    transaction.oncomplete = () => resolve(value);
    transaction.onerror = () => reject(new Error("Could not complete local transcription recovery storage."));
    transaction.onabort = () => reject(new Error("The browser cancelled the transcription recovery operation."));
  }));
}

/** Returns null when no checkpoint exists; active work is restored in a resumable paused state. */
export async function loadTranscription(publicId: string): Promise<TranscriptionCheckpoint | null> {
  if (!isValidPublicId(publicId)) throw new Error("The audio identifier is invalid.");
  const stored = await runTransaction("readonly", store => store.get(publicId)) as unknown;
  if (stored === undefined) return null;
  const checkpoint = parseCheckpoint(stored);
  if (checkpoint.publicId !== publicId) throw new Error("The saved transcription checkpoint belongs to another audio asset.");
  return checkpoint.status === "processing" ? { ...checkpoint, status: "paused" } : checkpoint;
}

/** Saves only bounded transcript metadata; audio bytes and upload ownership tokens are excluded. */
export async function saveTranscription(checkpoint: TranscriptionCheckpoint): Promise<void> {
  const safeCheckpoint = parseCheckpoint(checkpoint);
  await runTransaction("readwrite", store => store.put(safeCheckpoint));
}

export async function removeTranscription(publicId: string): Promise<void> {
  if (!isValidPublicId(publicId)) throw new Error("The audio identifier is invalid.");
  await runTransaction("readwrite", store => store.delete(publicId));
}
