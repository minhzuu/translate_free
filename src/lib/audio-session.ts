import type { UploadRecord } from "@/types/upload";
import { loadUploads, removeUpload, saveUpload } from "@/lib/upload-storage";
import { removeTranscription } from "@/lib/transcription-storage";
import { deleteAudio, UploadRequestError } from "@/lib/cloudinary-client";

export const ACTIVE_AUDIO_SESSION_KEY = "translate-free:active-audio-session";
export const PENDING_AUDIO_CLEANUPS_KEY = "translate-free:pending-audio-cleanups";
export const AUDIO_CLEANUP_RETRY_AT_KEY = "translate-free:audio-cleanup-retry-at";
interface SessionMarker { publicId: string; remoteDeleted?: boolean }

export function nextAudioCleanupAttempt(record: UploadRecord, error: unknown, now = Date.now()): number {
  const requestedDelay = error instanceof UploadRequestError ? error.retryAfterSeconds ?? 60 : 60;
  const delay = Number.isFinite(requestedDelay) ? Math.max(60, Math.min(86_400, requestedDelay)) : 60;
  const next = now + delay * 1_000;
  return error instanceof UploadRequestError && error.code === "UPLOAD_NOT_SETTLED"
    ? Math.max(next, Date.parse(record.uploadExpiresAt) + 5 * 60_000)
    : next;
}

function cleanupRetryTimes(): Record<string, number> {
  const value: unknown = JSON.parse(localStorage.getItem(AUDIO_CLEANUP_RETRY_AT_KEY) ?? "{}");
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.entries(value).some(([id, time]) => !/^audio-translator\/[a-f0-9-]{36}$/i.test(id) || typeof time !== "number" || !Number.isFinite(time) || time < 0)) throw new Error("Lịch dọn audio không hợp lệ.");
  return value as Record<string, number>;
}

function scheduleCleanup(publicId: string, retryAt?: number) {
  const times = cleanupRetryTimes();
  if (retryAt === undefined) delete times[publicId];
  else times[publicId] = retryAt;
  if (Object.keys(times).length) localStorage.setItem(AUDIO_CLEANUP_RETRY_AT_KEY, JSON.stringify(times));
  else localStorage.removeItem(AUDIO_CLEANUP_RETRY_AT_KEY);
}

export function pendingAudioCleanups(): string[] {
  const value: unknown = JSON.parse(localStorage.getItem(PENDING_AUDIO_CLEANUPS_KEY) ?? "[]");
  if (!Array.isArray(value) || value.some(id => typeof id !== "string" || !/^audio-translator\/[a-f0-9-]{36}$/i.test(id))) throw new Error("Danh sách dọn audio không hợp lệ.");
  return [...new Set(value)];
}

function savePendingCleanups(ids: string[]) {
  if (ids.length) localStorage.setItem(PENDING_AUDIO_CLEANUPS_KEY, JSON.stringify(ids));
  else localStorage.removeItem(PENDING_AUDIO_CLEANUPS_KEY);
}

function marker(): SessionMarker | null {
  const raw = localStorage.getItem(ACTIVE_AUDIO_SESSION_KEY);
  if (!raw) return null;
  const value = JSON.parse(raw) as SessionMarker;
  if (!value || typeof value.publicId !== "string" || !/^audio-translator\/[a-f0-9-]{36}$/i.test(value.publicId)
    || (value.remoteDeleted !== undefined && typeof value.remoteDeleted !== "boolean")) throw new Error("Phiên audio không hợp lệ.");
  return value;
}

export function markActiveAudio(publicId: string) {
  localStorage.setItem(ACTIVE_AUDIO_SESSION_KEY, JSON.stringify({ publicId }));
}

export function markRemoteAudioDeleted(publicId: string) {
  if (marker()?.publicId !== publicId) throw new Error("Phiên đã thay đổi ở tab khác. Hãy tải lại trang.");
  localStorage.setItem(ACTIVE_AUDIO_SESSION_KEY, JSON.stringify({ publicId, remoteDeleted: true }));
}

/** Only resume an unfinished single-use session, never the legacy project library. */
export async function loadActiveAudio() {
  const saved = marker();
  if (!saved) return null;
  const record = (await loadUploads()).find(item => item.publicId === saved.publicId);
  const latest = marker();
  if (latest?.publicId !== saved.publicId) return null;
  if (!record) { localStorage.removeItem(ACTIVE_AUDIO_SESSION_KEY); return null; }
  return { record, remoteDeleted: latest.remoteDeleted === true };
}

/** Keep the durable capability until remote deletion succeeds. Resume partial local cleanup. */
export async function finishActiveAudio(record: UploadRecord) {
  const saved = marker();
  if (!saved || saved.publicId !== record.publicId) throw new Error("Phiên đã thay đổi ở tab khác. Hãy tải lại trang.");
  if (!saved.remoteDeleted) {
    const result = await deleteAudio(record);
    if (result.deleted !== true) throw new Error("Chưa xác nhận xóa audio. Transcript được giữ lại; hãy bấm Xong để thử lại.");
    markRemoteAudioDeleted(record.publicId);
  }
  await removeTranscription(record.publicId);
  await removeUpload(record.publicId);
  // Never remove a newer session's marker.
  if (marker()?.publicId === record.publicId) localStorage.removeItem(ACTIVE_AUDIO_SESSION_KEY);
}

/** Close the visible session while preserving the capability of an unconfirmed remote delete. */
export async function deferActiveAudioCleanup(record: UploadRecord, error?: unknown) {
  const saved = marker();
  if (!saved || saved.publicId !== record.publicId || saved.remoteDeleted) throw new Error("Phiên đã thay đổi. Hãy tải lại trang để dọn tiếp.");
  await saveUpload({ ...record, status: "cleanup-needed" });
  savePendingCleanups([...new Set([...pendingAudioCleanups(), record.publicId])]);
  scheduleCleanup(record.publicId, nextAudioCleanupAttempt(record, error));
  await removeTranscription(record.publicId);
  if (marker()?.publicId === record.publicId) localStorage.removeItem(ACTIVE_AUDIO_SESSION_KEY);
}

/** Retry only explicitly queued assets; never touch the active session or legacy library. */
export async function retryPendingAudioCleanups() {
  const times = cleanupRetryTimes();
  const due = pendingAudioCleanups().filter(id => (times[id] ?? 0) <= Date.now()).slice(0, 3);
  if (!due.length) return;
  const uploads = await loadUploads();
  for (const publicId of due) {
    if (marker()?.publicId === publicId) continue;
    const record = uploads.find(item => item.publicId === publicId);
    if (record) {
      try {
        const result = await deleteAudio(record);
        if (result.deleted !== true) throw new Error("Chưa xác nhận xóa audio cũ.");
        await removeTranscription(publicId);
        await removeUpload(publicId);
      } catch (error) {
        scheduleCleanup(publicId, nextAudioCleanupAttempt(record, error));
        continue;
      }
    }
    savePendingCleanups(pendingAudioCleanups().filter(id => id !== publicId));
    scheduleCleanup(publicId);
  }
}
