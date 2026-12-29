"use client";

import { useEffect, useRef, useState } from "react";
import { validateAudioFile, AudioFileValidationError } from "@/lib/audio-file";
import { signAudioUpload, uploadAudioDirect, verifyAudio, UploadRequestError } from "@/lib/cloudinary-client";
import { ACTIVE_AUDIO_SESSION_KEY, finishActiveAudio, loadActiveAudio, markActiveAudio, markRemoteAudioDeleted, deferActiveAudioCleanup, retryPendingAudioCleanups } from "@/lib/audio-session";
import { saveUpload, removeUpload } from "@/lib/upload-storage";
import type { UploadRecord } from "@/types/upload";

type Phase = "validating" | "uploading" | "verifying" | "finishing";

export function useAudioSession() {
  const [record, setRecord] = useState<UploadRecord | null>(null);
  const [ready, setReady] = useState(false);
  const [remoteDeleted, setRemoteDeleted] = useState(false);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const busy = useRef(false);

  useEffect(() => {
    let active = true;
    loadActiveAudio().then(saved => {
      if (active) { setRecord(saved?.record ?? null); setRemoteDeleted(saved?.remoteDeleted ?? false); setReady(true); }
    }).catch(() => { if (active) setError("Không thể đọc phiên audio. Hãy cho phép lưu dữ liệu trang web rồi tải lại."); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    let running = false;
    async function sweep() {
      if (!active || running || !navigator.locks || navigator.onLine === false || document.visibilityState === "hidden") return;
      running = true;
      try {
        await navigator.locks.request("audio-cleanup", { ifAvailable: true }, async lock => {
          if (lock && active) await retryPendingAudioCleanups();
        });
      } catch { /* Keep durable cleanup data and retry later without interrupting the current session. */ }
      finally { running = false; }
    }
    void sweep();
    const timer = window.setInterval(() => void sweep(), 60_000);
    const resume = () => void sweep();
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("online", resume); document.removeEventListener("visibilitychange", resume); };
  }, [record?.id]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === ACTIVE_AUDIO_SESSION_KEY && event.newValue === null) {
        setRecord(null); setProgress(0); setRemoteDeleted(false); setError("");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  async function persist(next: UploadRecord) {
    await saveUpload(next);
    setRecord(next);
    markActiveAudio(next.publicId);
  }

  async function run(next: Phase, action: () => Promise<void>) {
    if (!ready || busy.current) return;
    if (!navigator.locks) { setError("Cần trình duyệt hỗ trợ Web Locks qua HTTPS hoặc localhost."); return; }
    busy.current = true; setPhase(next); setError("");
    try {
      await navigator.locks.request("audio-session", { ifAvailable: true }, async lock => {
        if (!lock) throw new Error("Một tab khác đang xử lý audio. Hãy chờ rồi thử lại.");
        await action();
      });
    } catch (error) {
      setError(error instanceof UploadRequestError || error instanceof AudioFileValidationError || error instanceof Error
        ? error.message : "Không thể xử lý audio. Dữ liệu phiên được giữ lại để thử lại.");
      try { const active = await loadActiveAudio(); if (active?.remoteDeleted) setRemoteDeleted(true); } catch { /* Keep the current capability and error. */ }
    } finally { busy.current = false; setPhase(null); }
  }

  async function upload(file: File) {
    if (record) return;
    await run("validating", async () => {
      if (await loadActiveAudio()) throw new Error("Tab khác đang có một bài nghe. Hoàn tất bài đó trước khi tải bài mới.");
      const metadata = await validateAudioFile(file);
      const grant = await signAudioUpload(file, metadata.duration);
      const pending: UploadRecord = { id: grant.publicId, publicId: grant.publicId, ownerToken: grant.ownerToken,
        name: file.name, createdAt: new Date().toISOString(), uploadExpiresAt: grant.expiresAt, status: "pending" };
      try { await persist(pending); }
      catch (error) {
        // No bytes have been sent yet, so an unusable initial marker can be rolled back.
        try { await removeUpload(pending.publicId); setRecord(null); } catch { /* Preserve the recovery record on storage failure. */ }
        throw error;
      }
      setProgress(0); setRemoteDeleted(false);
      try {
        setPhase("uploading");
        await uploadAudioDirect(file, grant, setProgress);
        setPhase("verifying");
        const verified = await verifyAudio(pending);
        await persist({ ...pending, status: "uploaded", asset: verified.asset });
      } catch (error) {
        if (error instanceof UploadRequestError && error.code === "ASSET_REJECTED_AND_REMOVED") {
          // The provider already removed this asset. Finish only the local cleanup.
          markRemoteAudioDeleted(pending.publicId); setRemoteDeleted(true);
          await finishActiveAudio(pending);
          setRecord(null); setRemoteDeleted(false);
        } else {
          try { await persist({ ...pending, status: "cleanup-needed" }); } catch { /* The pending capability is durable. */ }
        }
        throw error;
      }
    });
  }

  async function recover() {
    if (!record) return;
    await run("verifying", async () => {
      const verified = await verifyAudio(record);
      await persist({ ...record, status: "uploaded", asset: verified.asset });
    });
  }

  async function finish(createNew = false) {
    if (!record) return;
    await run("finishing", async () => {
      await navigator.locks.request(`translation:${record.publicId}`, { ifAvailable: true }, async translationLock => {
        if (!translationLock) throw new Error("Audio đang được dịch ở tab khác. Hãy chờ rồi bấm Xong.");
        await navigator.locks.request(`transcription:${record.publicId}`, { ifAvailable: true }, async lock => {
          if (!lock) throw new Error("Audio đang được xử lý ở tab khác. Hãy chờ rồi bấm Xong.");
          try {
            await finishActiveAudio(record);
          } catch (error) {
            // Only provider request failures may defer a remote cleanup; storage errors stay visible.
            if (!createNew || !(error instanceof UploadRequestError)) throw error;
            await deferActiveAudioCleanup(record, error);
          }
          setRecord(null); setProgress(0); setRemoteDeleted(false);
        });
      });
    });
  }

  return { record, ready, remoteDeleted, phase, progress, error, upload, recover, finish, reportError: setError };
}
