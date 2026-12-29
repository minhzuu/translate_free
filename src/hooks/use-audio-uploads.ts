"use client";

import { useEffect, useRef, useState } from "react";
import { AudioFileValidationError, validateAudioFile } from "@/lib/audio-file";
import { deleteAudio, refreshAudioPlayback, signAudioUpload, uploadAudioDirect, UploadRequestError, verifyAudio } from "@/lib/cloudinary-client";
import { loadUploads, removeUpload, saveUpload } from "@/lib/upload-storage";
import { removeTranscription } from "@/lib/transcription-storage";
import type { UploadRecord } from "@/types/upload";
import type { AudioPlayback } from "@/types/cloudinary";

type Operation = { phase: "validating" | "signing" | "uploading" | "verifying" | "playback" | "deleting" | "saving"; publicId?: string };

function errorMessage(error: unknown) {
  return error instanceof AudioFileValidationError || error instanceof UploadRequestError
    ? error.message
    : "Không thể lưu hoặc cập nhật dữ liệu trong trình duyệt. Giữ lại tab này và thử lại thao tác.";
}

export function useAudioUploads() {
  const [records, setRecords] = useState<UploadRecord[]>([]);
  const [playback, setPlayback] = useState<Record<string, AudioPlayback>>({});
  const [ready, setReady] = useState(false);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const locked = useRef(false);

  useEffect(() => {
    let active = true;
    loadUploads().then(items => {
      if (active) { setRecords(items); setReady(true); }
    }).catch(() => {
      if (active) setError("Trình duyệt đang chặn lưu thông tin upload. Hãy cho phép lưu dữ liệu trang web rồi tải lại trang.");
    });
    return () => { active = false; };
  }, []);

  async function persist(record: UploadRecord) {
    await saveUpload(record);
    setRecords(items => [record, ...items.filter(item => item.publicId !== record.publicId)].sort((left, right) => right.createdAt.localeCompare(left.createdAt)));
  }

  async function forget(record: UploadRecord) {
    await removeTranscription(record.publicId);
    await removeUpload(record.publicId);
    setRecords(items => items.filter(item => item.publicId !== record.publicId));
    setPlayback(items => { const next = { ...items }; delete next[record.publicId]; return next; });
  }

  async function failed(error: unknown, record?: UploadRecord) {
    let message = errorMessage(error);
    if (record) {
      if (error instanceof UploadRequestError && error.code === "ASSET_REJECTED_AND_REMOVED") {
        try { await forget(record); } catch { message += " Không thể xóa bản ghi local; hãy giữ lại và thử dọn file lần nữa."; }
      } else {
        try { await persist({ ...record, status: "cleanup-needed" }); } catch { /* Original capability is already persisted. */ }
      }
    }
    setError(message);
  }

  function start(phase: Operation["phase"], publicId?: string) {
    if (!ready || locked.current) return false;
    locked.current = true;
    setError(""); setNotice(""); setOperation({ phase, publicId });
    return true;
  }
  function finish() { locked.current = false; setOperation(null); }

  async function uploadFile(file: File) {
    if (!start("validating")) return;
    let record: UploadRecord | undefined;
    setProgress(0);
    try {
      const metadata = await validateAudioFile(file);
      setOperation({ phase: "signing" });
      const grant = await signAudioUpload(file, metadata.duration);
      const pending: UploadRecord = {
        id: grant.publicId, publicId: grant.publicId, ownerToken: grant.ownerToken,
        name: file.name, createdAt: new Date().toISOString(), uploadExpiresAt: grant.expiresAt, status: "pending",
      };
      await persist(pending);
      record = pending;
      setOperation({ phase: "uploading", publicId: pending.publicId });
      await uploadAudioDirect(file, grant, setProgress);
      setOperation({ phase: "verifying", publicId: pending.publicId });
      const verified = await verifyAudio(pending);
      await persist({ ...pending, status: "uploaded", asset: verified.asset });
      setPlayback(items => ({ ...items, [pending.publicId]: verified.playback }));
      setNotice("Audio đã được tải lên và xác minh. Có thể nghe thử bên dưới.");
    } catch (error) {
      await failed(error, record);
    } finally { finish(); }
  }

  async function recover(record: UploadRecord) {
    if (!start("verifying", record.publicId)) return;
    try {
      const verified = await verifyAudio(record);
      await persist({ ...record, status: "uploaded", asset: verified.asset });
      setPlayback(items => ({ ...items, [record.publicId]: verified.playback }));
      setNotice("Đã kiểm tra lại và khôi phục audio.");
    } catch (error) { await failed(error, record); } finally { finish(); }
  }

  async function getPlayback(record: UploadRecord) {
    if (!start("playback", record.publicId)) return;
    try {
      const url = await refreshAudioPlayback(record);
      setPlayback(items => ({ ...items, [record.publicId]: url }));
      setNotice("Link nghe đã sẵn sàng. Bấm phát để nghe audio.");
      return url;
    } catch (error) { setError(errorMessage(error)); } finally { finish(); }
  }

  async function deleteRecord(record: UploadRecord) {
    if (!ready || locked.current || !window.confirm(`Xóa “${record.name}” khỏi Cloudinary và trình duyệt? Thao tác này không thể hoàn tác.`)) return;
    if (!start("deleting", record.publicId)) return;
    try {
      await deleteAudio(record);
      await forget(record);
      setNotice("Đã xóa audio khỏi Cloudinary và trình duyệt.");
    } catch (error) { await failed(error, record); } finally { finish(); }
  }

  async function renameRecord(record: UploadRecord, name: string) {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 255) { setError("Tên project cần có từ 1 đến 255 ký tự."); return false; }
    if (!start("saving", record.publicId)) return false;
    try {
      const latest = (await loadUploads()).find(item => item.publicId === record.publicId);
      if (!latest) { setError("Project đã được xóa ở tab khác. Hãy tải lại trang."); return false; }
      await persist({ ...latest, name: trimmed });
      setNotice("Đã đổi tên project.");
      return true;
    } catch (error) { setError(errorMessage(error)); return false; } finally { finish(); }
  }

  async function reloadRecords() {
    setRecords(await loadUploads());
  }

  return { records, playback, ready, operation, progress, error, notice, uploadFile, recover, getPlayback, deleteRecord, renameRecord, reloadRecords, reportError: setError };
}
