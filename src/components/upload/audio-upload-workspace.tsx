"use client";

import { Upload, FileText, ChevronDown } from "lucide-react";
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
  validating: "Đang kiểm tra audio…", signing: "Đang chuẩn bị tải lên…",
  uploading: "Đang tải audio lên…", verifying: "Đang hoàn tất tải lên…",
  playback: "Đang mở audio…", deleting: "Đang xóa audio…", saving: "Đang lưu tên…",
};

export function AudioUploadWorkspace() {
  const state = useAudioUploads();
  const [viewingId, setViewingId] = useState<string | null>(null);
  const viewing = state.records.find(record => record.publicId === viewingId) ?? state.records[0];
  const hasAudio = state.records.length > 0;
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
      setViewingId(record.publicId);
      setBackupNotice(`Đã khôi phục “${record.name}”.`);
    } catch (error) { state.reportError(error instanceof Error ? error.message : "Không thể khôi phục project."); }
    finally { backupLock.current = false; setBackupBusy(false); }
  }

  function chooseFiles(files: FileList | null) {
    if (disabled || !files?.length) return;
    if (files.length !== 1) { state.reportError("Mỗi lần tải lên một file audio anh nhé."); return; }
    setViewingId(null); setSelection(null); setCurrentTime(0);
    void state.uploadFile(files[0]);
  }

  return (
    <section id="upload" aria-labelledby="upload-title" className={`scroll-mt-8 ${selected ? "pb-72 sm:pb-44" : "pb-8"}`}>
      <div
        className={`rounded-xl border border-dashed transition-colors ${hasAudio ? "flex flex-wrap items-center gap-4 px-4 py-4 sm:px-5" : "px-6 py-12 text-center sm:py-16"} ${dragging ? "border-teal-600 bg-teal-50 dark:bg-teal-950/30" : "border-border bg-muted/20"}`}
        onDragOver={event => { event.preventDefault(); if (!disabled) setDragging(true); }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }}
        onDrop={event => { event.preventDefault(); setDragging(false); chooseFiles(event.dataTransfer.files); }}
      >
        <div className={`flex items-center justify-center rounded-xl bg-teal-600/10 text-teal-700 dark:text-teal-400 ${hasAudio ? "size-10 shrink-0" : "mx-auto mb-5 size-12"}`}><Upload aria-hidden="true" className="size-5" /></div>
        <div className={hasAudio ? "min-w-0 flex-1" : ""}>
          <h2 id="upload-title" className={hasAudio ? "text-sm font-medium" : "text-2xl font-semibold tracking-tight"}>{hasAudio ? "Thêm bài nghe khác" : "Thả audio vào đây"}</h2>
          <p id="audio-requirements" className="mt-1 text-xs leading-6 text-muted-foreground">MP3, WAV, M4A · tối đa 25 MiB · 10 phút</p>
        </div>
        <input ref={input} type="file" hidden accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4,audio/x-m4a" aria-label="Chọn file audio" disabled={disabled}
          onChange={event => { chooseFiles(event.target.files); event.target.value = ""; }} />
        <Button className={`${hasAudio ? "" : "mt-5"} min-h-10 px-5`} aria-describedby="audio-requirements" disabled={disabled} onClick={() => input.current?.click()}>Chọn file audio</Button>
      </div>

      {!state.ready && !state.error && <p role="status" className="mt-4 text-sm text-muted-foreground">Đang mở danh sách audio trong trình duyệt…</p>}
      {state.operation && <div className="mt-5" role="status" aria-live="polite">
        <p className="text-sm">{phaseLabels[state.operation.phase]}{state.operation.phase === "uploading" ? ` ${state.progress}%` : ""}</p>
        {state.operation.phase === "uploading" && <progress aria-label="Tiến trình upload audio" value={state.progress} max={100} className="mt-3 h-2 w-full accent-primary" />}
      </div>}
      {state.error && <p role="alert" className="mt-4 rounded-lg border border-destructive/30 p-4 text-sm leading-6 text-destructive">{state.error}</p>}
      {state.notice && <p role="status" className={state.notice.startsWith("Audio đã được tải lên") || state.notice.startsWith("Link nghe") ? "sr-only" : "mt-3 text-xs leading-5 text-muted-foreground"}>{state.notice}</p>}

      <div className="mt-6">
        {state.records.length > 1 && <label className="mb-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">Bài nghe đang mở
          <select aria-label="Chọn bài nghe" value={viewing?.publicId} disabled={disabled} onChange={event => { setViewingId(event.target.value); setSelection(null); setCurrentTime(0); }} className="min-w-0 max-w-full rounded border bg-background p-2 text-sm text-foreground sm:max-w-80">
            {state.records.map(record => <option key={record.id} value={record.publicId}>{record.name}</option>)}
          </select>
        </label>}
        {backupBusy && <p role="status" className="mt-3 text-sm">Đang xử lý bản sao lưu…</p>}
        {backupNotice && <p role="status" className="mt-3 text-sm">{backupNotice}</p>}
        {!hasAudio && <div className="border-t pt-6">
          <h2 className="text-sm font-semibold">Transcript</h2>
          <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center text-muted-foreground">
            <FileText aria-hidden="true" className="size-6 opacity-50" />
            <p className="text-sm">Lời thoại và bản dịch sẽ xuất hiện ở đây.</p>
            {state.ready && <p className="text-xs">Chưa có audio. Thêm một bài nghe để bắt đầu.</p>}
          </div>
        </div>}
        <ul>{state.records.map(record => <UploadedAudioItem key={record.id} record={record} disabled={disabled} active={state.operation?.publicId === record.publicId}
          visible={viewing?.publicId === record.publicId}
          isActiveAudio={selected?.record.publicId === record.publicId} currentTime={selected?.record.publicId === record.publicId ? currentTime : 0} onSegmentsChange={publishSegments}
          onSeek={time => setSelection({ record, time, sequence: Date.now() })}
          onTranscriptionActivity={active => setTranscribing(current => active ? record.publicId : current === record.publicId ? null : current)}
          onRename={name => state.renameRecord(record, name)} onBackup={() => void backupProject(record)}
          onRecover={() => void state.recover(record)} onPlayback={() => setSelection({ record, time: 0, sequence: Date.now() })} onDelete={() => void state.deleteRecord(record)} />)}</ul>
        <details className="group/storage mt-5 border-t pt-4">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-2 rounded text-xs text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">Lưu trữ và khôi phục<ChevronDown aria-hidden="true" className="size-3 transition-transform group-open/storage:rotate-180" /></summary>
          <div className="mt-4 max-w-2xl space-y-3 text-xs leading-6 text-muted-foreground">
            <p>Audio, lời thoại, bản dịch và tiến độ được quản lý trong trình duyệt này. Xóa dữ liệu trang web có thể làm mất transcript và quyền xóa file; audio trên Cloudinary không tự bị xóa.</p>
            <Button variant="outline" disabled={disabled} onClick={() => backupInput.current?.click()}>Khôi phục JSON</Button>
            <p>Bản sao lưu project có quyền nghe, xử lý và xóa audio. Chỉ chia sẻ với người bạn tin tưởng. JSON transcript chỉ chứa lời thoại, không dùng để khôi phục project.</p>
          </div>
        </details>
        <input ref={backupInput} type="file" hidden accept=".json,application/json" aria-label="Chọn bản sao lưu project JSON" disabled={disabled} onChange={event => { const file = event.target.files?.[0]; if (file) void importProject(file); event.target.value = ""; }} />
      </div>
      <ListeningPlayer selection={selected} segments={selected ? segmentsByAudio[selected.record.publicId] ?? [] : []} requestPlayback={state.getPlayback} onTime={setCurrentTime} />
    </section>
  );
}
