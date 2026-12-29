import type { UploadRecord } from "@/types/upload";
import { loadUploads, removeUpload } from "@/lib/upload-storage";
import { removeTranscription } from "@/lib/transcription-storage";
import { deleteAudio } from "@/lib/cloudinary-client";

export const ACTIVE_AUDIO_SESSION_KEY = "translate-free:active-audio-session";
interface SessionMarker { publicId: string; remoteDeleted?: boolean }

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
