"use client";

import { Upload, CircleCheck } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { ListeningPlayer, type ListeningSelection } from "@/components/audio/listening-player";
import type { Segment } from "@/types/audio-project";
import { Button } from "@/components/ui/button";
import { UploadedAudioItem } from "@/components/audio/uploaded-audio-item";
import { useAudioUploads } from "@/hooks/use-audio-uploads";
import { createProjectBackup } from "@/lib/project-backup";
import { restoreProject } from "@/lib/project-recovery";
import { loadTranscription } from "@/lib/transcription-storage";
import { downloadText } from "@/lib/download";
import type { UploadRecord } from "@/types/upload";

const phaseLabels = {
  validating: "Đang kiểm tra định dạng và thời lượng…", signing: "Đang chuẩn bị upload…",
  uploading: "Đang tải audio lên Cloudinary…", verifying: "Đang xác minh audio trên server…",
  playback: "Đang tạo link nghe…", deleting: "Đang xóa audio…", saving: "Đang lưu project…",
};

export function AudioUploadWorkspace() {
  const state = useAudioUploads();
  const [selection, setSelection] = useState<ListeningSelection | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [segmentsByAudio, setSegmentsByAudio] = useState<Record<string, Segment[]>>({});
  const publishSegments = useCallback((publicId: string, segments: Segment[]) => setSegmentsByAudio(previous => previous[publicId] === segments ? previous : { ...previous, [publicId]: segments }), []);
  const selected = selection && state.records.some(record => record.publicId === selection.record.publicId) ? selection : null;
  const input = useRef<HTMLInputElement>(null);
  const backupInput = useRef<HTMLInputElement>(null);
  const backupLock = useRef(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupNotice, setBackupNotice] = useState("");
  const [dragging, setDragging] = useState(false);
  const [transcribing, setTranscribing] = useState<string | null>(null);
  const disabled = !state.ready || Boolean(state.operation) || transcribing !== null || backupBusy;

  async function backupProject(record: UploadRecord) {
    if (disabled || backupLock.current) return;
    backupLock.current = true; setBackupBusy(true); setBackupNotice(""); state.reportError("");
    try {
      if (!navigator.locks) throw new Error("Sao lưu cần trình duyệt hỗ trợ Web Locks qua HTTPS hoặc localhost.");
      await navigator.locks.request(`transcription:${record.publicId}`, { ifAvailable: true }, async lock => {
        if (!lock) throw new Error("Project đang được xử lý ở tab khác. Hãy chờ rồi sao lưu.");
        const checkpoint = await loadTranscription(record.publicId);
        downloadText(`${record.name}.project.json`, createProjectBackup(record, checkpoint ?? undefined), "application/json");
        setBackupNotice("Đã tạo bản sao lưu project. Giữ file riêng để khôi phục ở trình duyệt khác.");
      });
    } catch (error) { state.reportError(error instanceof Error ? error.message : "Không thể sao lưu project."); }
    finally { backupLock.current = false; setBackupBusy(false); }
  }

  async function importProject(file: File) {
    if (disabled || backupLock.current) return;
    backupLock.current = true; setBackupBusy(true); setBackupNotice(""); state.reportError("");
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("File sao lưu vượt quá 10 MiB.");
      const record = await restoreProject(await file.text());
      await state.reloadRecords();
      setBackupNotice(`Đã khôi phục “${record.name}”. Link nghe sẽ được xác minh và cấp lại khi bạn bấm Nghe audio.`);
    } catch (error) { state.reportError(error instanceof Error ? error.message : "Không thể khôi phục project."); }
    finally { backupLock.current = false; setBackupBusy(false); }
  }

  function chooseFiles(files: FileList | null) {
    if (disabled || !files?.length) return;
    if (files.length !== 1) { state.reportError("Mỗi lần tải lên một file audio anh nhé."); return; }
    void state.uploadFile(files[0]);
  }

  return (
    <section id="upload" aria-labelledby="upload-title" className="scroll-mt-8 pb-72 sm:pb-56">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-2 text-xs font-medium tracking-widest text-muted-foreground uppercase">Bắt đầu bài nghe</p>
          <h2 id="upload-title" className="text-2xl font-semibold tracking-tight">Thêm audio của bạn</h2>
        </div>
        <span className="text-xs text-muted-foreground">Không cần đăng nhập</span>
      </div>
      <div
        className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors sm:p-10 ${dragging ? "border-primary bg-muted" : "border-border"}`}
        onDragOver={event => { event.preventDefault(); if (!disabled) setDragging(true); }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }}
        onDrop={event => { event.preventDefault(); setDragging(false); chooseFiles(event.dataTransfer.files); }}
      >
        <Upload aria-hidden="true" className="mx-auto mb-4 size-7 text-muted-foreground" />
        <p className="text-sm font-medium">Kéo thả bài nghe vào đây</p>
        <p id="audio-requirements" className="mt-2 text-sm leading-6 text-muted-foreground">MP3, WAV hoặc M4A · tối đa 25 MiB · dài tối đa 10 phút.</p>
        <input ref={input} type="file" hidden accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4,audio/x-m4a" aria-label="Chọn file audio" disabled={disabled}
          onChange={event => { chooseFiles(event.target.files); event.target.value = ""; }} />
        <Button className="mt-5 min-h-11 px-5" aria-describedby="audio-requirements" disabled={disabled} onClick={() => input.current?.click()}>Chọn file audio</Button>
      </div>

      {!state.ready && !state.error && <p role="status" className="mt-4 text-sm text-muted-foreground">Đang mở danh sách audio trong trình duyệt…</p>}
      {state.operation && <div className="mt-5" role="status" aria-live="polite">
        <p className="text-sm">{phaseLabels[state.operation.phase]}{state.operation.phase === "uploading" ? ` ${state.progress}%` : ""}</p>
        {state.operation.phase === "uploading" && <progress aria-label="Tiến trình upload audio" value={state.progress} max={100} className="mt-3 h-2 w-full accent-primary" />}
      </div>}
      {state.error && <p role="alert" className="mt-4 rounded-lg border border-destructive/30 p-4 text-sm leading-6 text-destructive">{state.error}</p>}
      {state.notice && <p role="status" className="mt-4 flex items-start gap-2 text-sm leading-6"><CircleCheck aria-hidden="true" className="mt-1 size-4 shrink-0 text-teal-700 dark:text-teal-400" />{state.notice}</p>}

      <div className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Lịch sử project{state.records.length ? ` (${state.records.length})` : ""}</h2>
          <Button variant="outline" disabled={disabled} onClick={() => backupInput.current?.click()}>Khôi phục JSON</Button>
          <input ref={backupInput} type="file" hidden accept=".json,application/json" aria-label="Chọn bản sao lưu project JSON" disabled={disabled} onChange={event => { const file = event.target.files?.[0]; if (file) void importProject(file); event.target.value = ""; }} />
        </div>
        <p className="mt-3 text-xs leading-6 text-muted-foreground">Lưu trên trình duyệt này, không tự đồng bộ giữa thiết bị. Bản sao lưu project chứa quyền nghe, xử lý và xóa audio: chỉ giữ hoặc chia sẻ với người bạn tin tưởng. JSON transcript chỉ chứa lời thoại và không dùng để khôi phục project.</p>
        {backupBusy && <p role="status" className="mt-3 text-sm">Đang xử lý bản sao lưu…</p>}
        {backupNotice && <p role="status" className="mt-3 text-sm">{backupNotice}</p>}
        {state.ready && state.records.length === 0 && <p className="mt-3 text-sm leading-6 text-muted-foreground">Chưa có audio. Thêm một bài nghe để bắt đầu.</p>}
        <ul>{state.records.map(record => <UploadedAudioItem key={record.id} record={record} disabled={disabled} active={state.operation?.publicId === record.publicId}
          isActiveAudio={selected?.record.publicId === record.publicId} currentTime={selected?.record.publicId === record.publicId ? currentTime : 0} onSegmentsChange={publishSegments}
          onSeek={time => setSelection({ record, time, sequence: Date.now() })}
          onTranscriptionActivity={active => setTranscribing(current => active ? record.publicId : current === record.publicId ? null : current)}
          onRename={name => state.renameRecord(record, name)} onBackup={() => void backupProject(record)}
          onRecover={() => void state.recover(record)} onPlayback={() => setSelection({ record, time: 0, sequence: Date.now() })} onDelete={() => void state.deleteRecord(record)} />)}</ul>
        <p className="mt-5 border-t pt-4 text-xs leading-6 text-muted-foreground">Audio, lời thoại, bản dịch và tiến độ được quản lý trong trình duyệt này. Xóa dữ liệu trang web có thể làm mất transcript và quyền xóa file; audio trên Cloudinary không tự bị xóa.</p>
      </div>
      <ListeningPlayer selection={selected} segments={selected ? segmentsByAudio[selected.record.publicId] ?? [] : []} requestPlayback={state.getPlayback} onTime={setCurrentTime} />
    </section>
  );
}
