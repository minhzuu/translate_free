"use client";

import { useEffect, useRef, useState } from "react";
import { matchesTranslationSnapshot, pendingTranslationSegments, translationFailureStopsJob } from "@/lib/translation-state";
import { requestTranslationBatch, TranslationRequestError } from "@/lib/translation-client";
import type { Segment } from "@/types/audio-project";
import type { TranscriptionCheckpoint } from "@/types/transcription";
import type { UploadRecord } from "@/types/upload";

type UpdateSegments = (updates: Segment[]) => Promise<void>;

export function useTranslation(
  record: UploadRecord,
  checkpoint: TranscriptionCheckpoint | null,
  segments: Segment[],
  onUpdateSegments: UpdateSegments,
  onActivity: (active: boolean) => void,
) {
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState("");
  const [segmentErrors, setSegmentErrors] = useState<Record<string, string>>({});
  const runningRef = useRef(false);
  const stopRequested = useRef(false);
  const mounted = useRef(true);
  const checkpointRef = useRef(checkpoint);
  const segmentsRef = useRef(segments);
  const updateRef = useRef(onUpdateSegments);
  const activityRef = useRef(onActivity);

  useEffect(() => {
    checkpointRef.current = checkpoint;
    segmentsRef.current = segments;
  }, [checkpoint, segments]);

  useEffect(() => { updateRef.current = onUpdateSegments; }, [onUpdateSegments]);
  useEffect(() => { activityRef.current = onActivity; }, [onActivity]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopRequested.current = true;
      if (runningRef.current) activityRef.current(false);
    };
  }, []);

  function rawSegment(id: string) {
    return checkpointRef.current?.completedChunks.flatMap(chunk => chunk.segments).find(segment => segment.id === id);
  }

  function applySavedUpdates(updates: Segment[]) {
    const byId = new Map(updates.map(segment => [segment.id, segment]));
    const saved = checkpointRef.current;
    const priorRawById = new Map(saved?.completedChunks.flatMap(chunk => chunk.segments).map(segment => [segment.id, segment]) ?? []);
    if (saved) {
      checkpointRef.current = {
        ...saved,
        completedChunks: saved.completedChunks.map(chunk => ({
          ...chunk,
          segments: chunk.segments.map(segment => {
            const updated = byId.get(segment.id);
            return updated ? { ...segment, originalText: updated.originalText, translatedText: updated.translatedText, status: updated.status } : segment;
          }),
        })),
      };
    }
    segmentsRef.current = segmentsRef.current.map(segment => {
      const updated = byId.get(segment.id);
      if (!updated) return segment;
      const priorRaw = priorRawById.get(segment.id);
      const originalText = priorRaw && priorRaw.originalText === updated.originalText ? segment.originalText : updated.originalText;
      return { ...segment, originalText, translatedText: updated.translatedText, status: updated.status };
    });
  }

  async function persist(updates: Segment[]) {
    if (!updates.length) return;
    await updateRef.current(updates);
    applySavedUpdates(updates);
  }

  async function saveEditedSegment(edited: Segment) {
    const current = segmentsRef.current.find(segment => segment.id === edited.id);
    const raw = rawSegment(edited.id);
    if (!current || !raw) throw new Error("Không tìm thấy đoạn lời thoại đã lưu. Hãy tải lại trang.");
    if (!edited.originalText.trim()) throw new Error("Nội dung tiếng Anh không được để trống.");
    if (edited.originalText.length > 1_000) throw new Error("Nội dung tiếng Anh tối đa 1.000 ký tự mỗi đoạn.");
    if (edited.translatedText.length > 10_000) throw new Error("Nội dung tiếng Việt tối đa 10.000 ký tự mỗi đoạn.");

    const sourceChanged = edited.originalText !== current.originalText;
    const targetChanged = edited.translatedText !== current.translatedText;
    const status: Segment["status"] = sourceChanged
      ? "pending"
      : edited.translatedText.trim() ? "completed" : "pending";
    const update: Segment = {
      ...raw,
      originalText: edited.originalText,
      translatedText: edited.translatedText,
      status: sourceChanged || targetChanged ? status : current.status,
    };
    await persist([update]);
    setSegmentErrors(previous => {
      const next = { ...previous };
      delete next[edited.id];
      return next;
    });
    setError("");
  }

  async function run(ids: string[], allowExistingTarget: boolean) {
    if (runningRef.current) return;
    if (checkpointRef.current?.status !== "completed") {
      setError("Hãy tạo xong transcript trước khi bật tiếng Việt.");
      return;
    }
    if (!ids.length) {
      setError("Không có đoạn cần dịch. Các bản dịch đã nhập sẵn được giữ nguyên.");
      return;
    }
    if (!navigator.locks) {
      setError("Trình duyệt cần hỗ trợ Web Locks để tránh gửi trùng yêu cầu dịch giữa các tab.");
      return;
    }

    runningRef.current = true;
    stopRequested.current = false;
    setRunning(true);
    setStopping(false);
    setError("");
    activityRef.current(true);
    try {
      await navigator.locks.request(`translation:${record.publicId}`, { ifAvailable: true }, async lock => {
        if (!lock) {
          setError("Audio này đang được dịch ở tab khác. Hãy đợi tab đó hoàn tất.");
          return;
        }

        for (let offset = 0; offset < ids.length; offset += 5) {
          if (stopRequested.current || !mounted.current) break;
          const batchIds = ids.slice(offset, offset + 5);
          const snapshots = new Map<string, { id: string; originalText: string; translatedText: string }>();
          const selected = batchIds.flatMap(id => {
            const segment = segmentsRef.current.find(value => value.id === id);
            if (!segment || !segment.originalText.trim()) return [];
            if (!allowExistingTarget && (segment.status === "completed" || segment.translatedText.trim())) return [];
            if (segment.originalText.length > 1_000) {
              setSegmentErrors(previous => ({ ...previous, [id]: "Đoạn tiếng Anh vượt giới hạn 1.000 ký tự. Hãy rút gọn hoặc chia nhỏ đoạn này." }));
              return [];
            }
            snapshots.set(id, { id, originalText: segment.originalText, translatedText: segment.translatedText });
            return [segment];
          });
          if (!selected.length) continue;

          try {
            await persist(selected.flatMap(segment => {
              const raw = rawSegment(segment.id);
              return raw ? [{ ...raw, status: "processing" as const }] : [];
            }));
          } catch (writeError) {
            setError(writeError instanceof Error ? writeError.message : "Không thể lưu trạng thái dịch. Hãy thử lại sau.");
            break;
          }

          let results;
          try {
            results = await requestTranslationBatch(record, selected.map(segment => ({ id: segment.id, text: segment.originalText })));
          } catch (requestError) {
            const message = requestError instanceof TranslationRequestError ? requestError.message : "Không thể gửi yêu cầu dịch.";
            try {
              await persist(selected.flatMap(segment => {
                const raw = rawSegment(segment.id);
                return raw ? [{ ...raw, status: "error" as const }] : [];
              }));
            } catch (writeError) {
              setError(writeError instanceof Error ? writeError.message : message);
              break;
            }
            setError(message);
            break;
          }
          if (!mounted.current) break;

          const updates: Segment[] = [];
          let stopAfterBatch = false;
          let stopMessage = "";
          for (const result of results) {
            const snapshot = snapshots.get(result.id);
            const current = segmentsRef.current.find(segment => segment.id === result.id);
            if (!snapshot || !matchesTranslationSnapshot(current, snapshot)) continue;
            const raw = rawSegment(result.id);
            if (!raw) continue;
            if (result.status === "completed") {
              updates.push({ ...raw, translatedText: result.translatedText, status: "completed" });
              setSegmentErrors(previous => { const next = { ...previous }; delete next[result.id]; return next; });
            } else {
              updates.push({ ...raw, status: "error" });
              setSegmentErrors(previous => ({ ...previous, [result.id]: result.error.message }));
              if (translationFailureStopsJob(result.error.code)) {
                stopAfterBatch = true;
                stopMessage = result.error.message;
              }
            }
          }
          try {
            await persist(updates);
          } catch (writeError) {
            setError(writeError instanceof Error ? writeError.message : "Không thể lưu kết quả dịch. Các đoạn sau chưa được gửi.");
            break;
          }
          if (stopAfterBatch) {
            setError(stopMessage || "Hạn mức hoặc cấu hình đang ngăn các yêu cầu dịch tiếp theo.");
            break;
          }
        }
        if (stopRequested.current && mounted.current) setError("Đã dừng sau khi hoàn tất yêu cầu đang chạy.");
      });
    } catch {
      if (mounted.current) setError("Không thể mở khóa dịch giữa các tab. Hãy tải lại trang rồi thử lại.");
    } finally {
      runningRef.current = false;
      activityRef.current(false);
      if (mounted.current) { setRunning(false); setStopping(false); }
    }
  }

  function translatePending() {
    const ids = pendingTranslationSegments(segmentsRef.current).map(segment => segment.id);
    void run(ids, false);
  }

  function translateSegment(id: string) {
    void run([id], true);
  }

  function stop() {
    stopRequested.current = true;
    setStopping(true);
  }

  return { running, stopping, error, segmentErrors, saveEditedSegment, translatePending, translateSegment, stop };
}
