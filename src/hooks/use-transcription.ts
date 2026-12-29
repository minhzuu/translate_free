"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { mergeTranscriptionChunks, planTranscriptionChunks } from "@/lib/transcription-core";
import { loadTranscription, saveTranscription } from "@/lib/transcription-storage";
import { requestTranscriptionChunk, TranscriptionRequestError } from "@/lib/transcription-client";
import type { TranscriptionCheckpoint } from "@/types/transcription";
import type { UploadRecord } from "@/types/upload";
import type { Segment } from "@/types/audio-project";

export function useTranscription(record: UploadRecord, onActivity: (active: boolean) => void) {
  const asset = record.asset;
  const [checkpoint, setCheckpoint] = useState<TranscriptionCheckpoint | null>(null);
  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [pausing, setPausing] = useState(false);
  const current = useRef<TranscriptionCheckpoint | null>(null);
  const locked = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const pauseRequested = useRef(false);
  const mounted = useRef(true);
  const activity = useRef(onActivity);
  useEffect(() => { activity.current = onActivity; }, [onActivity]);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    loadTranscription(record.publicId).then(saved => {
      if (!active) return;
      const matching = saved && asset && saved.assetId === asset.assetId && saved.assetVersion === asset.version && Math.abs(saved.duration - asset.duration) < 0.001;
      current.current = matching ? saved : null;
      setCheckpoint(current.current); setReady(true);
    }).catch(() => { if (active) setError("Không thể đọc tiến độ nhận diện trong trình duyệt. Hãy tải lại trang khi lưu trữ hoạt động."); });
    return () => { active = false; mounted.current = false; pauseRequested.current = true; controller.current?.abort(); if (locked.current) activity.current(false); };
  }, [record.publicId, asset]);

  async function persist(next: TranscriptionCheckpoint) {
    await saveTranscription(next);
    current.current = next;
    if (mounted.current) setCheckpoint(next);
  }

  async function processChunks() {
    if (!asset) return;
    const signal = controller.current!.signal;
    let progress: TranscriptionCheckpoint = current.current ?? {
      publicId: record.publicId, assetId: asset.assetId, assetVersion: asset.version, duration: asset.duration,
      language: "en", chunks: planTranscriptionChunks(asset.duration), completedChunks: [], status: "idle", updatedAt: new Date().toISOString(),
    };
    try {
      progress = { ...progress, status: "processing", error: undefined, updatedAt: new Date().toISOString() };
      await persist(progress);
      for (const chunk of progress.chunks) {
        if (pauseRequested.current || signal.aborted) break;
        if (progress.completedChunks.some(item => item.chunkId === chunk.id)) continue;
        const result = await requestTranscriptionChunk(record, chunk.index, signal);
        if (result.assetId !== asset.assetId || result.assetVersion !== asset.version || result.duration !== asset.duration
          || result.totalChunks !== progress.chunks.length || result.chunk.id !== chunk.id || result.chunk.index !== chunk.index
          || result.chunk.start !== chunk.start || result.chunk.end !== chunk.end) {
          throw new TranscriptionRequestError("Audio đã thay đổi hoặc đoạn nhận diện không khớp. Giữ lại tiến độ và kiểm tra audio.", "ASSET_CHANGED", 409);
        }
        progress = { ...progress, completedChunks: [...progress.completedChunks, { chunkId: chunk.id, segments: result.segments }], updatedAt: new Date().toISOString() };
        await persist(progress);
      }
      const complete = progress.completedChunks.length === progress.chunks.length;
      await persist({ ...progress, status: complete ? "completed" : "paused", updatedAt: new Date().toISOString() });
    } catch (error) {
      const cancelled = signal.aborted;
      const message = error instanceof TranscriptionRequestError ? error.message : "Không thể lưu tiến độ nhận diện. Các đoạn đã lưu trước đó vẫn còn; hãy kiểm tra lưu trữ trình duyệt rồi tiếp tục.";
      // Never mark a successful provider result as checkpointed when its write failed.
      const saved = current.current ?? progress;
      try { await persist({ ...saved, status: cancelled ? "paused" : "error", error: cancelled ? undefined : message, updatedAt: new Date().toISOString() }); } catch { /* Keep the last durable checkpoint. */ }
      if (!cancelled && mounted.current) setError(message);
    }
  }

  async function start() {
    if (!ready || locked.current || !record.asset) return;
    if (!navigator.locks) {
      setError("Trình duyệt cần hỗ trợ Web Locks để tránh xử lý trùng giữa các tab. Hãy dùng trình duyệt mới qua HTTPS hoặc localhost.");
      return;
    }
    locked.current = true; pauseRequested.current = false; controller.current = new AbortController();
    setRunning(true); setPausing(false); setError(""); activity.current(true);
    try {
      await navigator.locks.request(`transcription:${record.publicId}`, { ifAvailable: true }, async lock => {
        if (!lock) { setError("Audio này đang được nhận diện ở tab khác. Hãy chờ tab đó hoàn tất."); return; }
        // Another tab may have finished chunks since this component loaded.
        const latest = await loadTranscription(record.publicId);
        if (latest && latest.assetId === record.asset?.assetId && latest.assetVersion === record.asset?.version && Math.abs(latest.duration - record.asset.duration) < 0.001) current.current = latest;
        await processChunks();
      });
    } catch {
      if (mounted.current) setError("Không thể mở tiến độ nhận diện. Hãy thử lại khi lưu trữ trình duyệt hoạt động.");
    } finally {
      locked.current = false; controller.current = null; activity.current(false);
      if (mounted.current) { setRunning(false); setPausing(false); }
    }
  }

  function pause() {
    pauseRequested.current = true; setPausing(true);
    // Let the current result save, then stop before starting another request.
  }

  const segments = useMemo(() => checkpoint ? mergeTranscriptionChunks(checkpoint.completedChunks, checkpoint.duration, checkpoint.chunks) : [], [checkpoint]);
  async function updateSegments(updates: Segment[]) {
    if (locked.current || !navigator.locks) throw new Error("Audio đang được xử lý hoặc trình duyệt không hỗ trợ khóa dữ liệu.");
    const expected = new Map(current.current?.completedChunks.flatMap(chunk => chunk.segments).map(segment => [segment.id, segment]));
    await navigator.locks.request(`transcription:${record.publicId}`, { ifAvailable: true }, async lock => {
      if (!lock) throw new Error("Audio đang được nhận diện ở tab khác.");
      const latest = await loadTranscription(record.publicId);
      if (!latest || latest.assetId !== asset?.assetId || latest.assetVersion !== asset.version) throw new Error("Audio đã thay đổi.");
      const byId = new Map(updates.map(segment => [segment.id, segment]));
      for (const segment of latest.completedChunks.flatMap(chunk => chunk.segments)) {
        const before = expected.get(segment.id);
        if (byId.has(segment.id) && (!before || before.originalText !== segment.originalText || before.translatedText !== segment.translatedText)) {
          throw new Error("Nội dung đã thay đổi ở tab khác. Hãy tải lại trước khi sửa hoặc dịch tiếp.");
        }
      }
      await persist({ ...latest, updatedAt: new Date().toISOString(), completedChunks: latest.completedChunks.map(chunk => ({ ...chunk, segments: chunk.segments.map(segment => {
        const updated = byId.get(segment.id);
        return updated ? { ...segment, originalText: updated.originalText, translatedText: updated.translatedText, status: updated.status } : segment;
      }) })) });
    });
  }
  return { checkpoint, ready, running, pausing, error, segments, start, pause, updateSegments };
}
