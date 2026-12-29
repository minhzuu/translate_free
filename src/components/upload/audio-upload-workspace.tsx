"use client";

import { Upload, CircleCheck } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { ListeningPlayer, type ListeningSelection } from "@/components/audio/listening-player";
import type { Segment } from "@/types/audio-project";
import { Button } from "@/components/ui/button";
import { UploadedAudioItem } from "@/components/audio/uploaded-audio-item";
import { useAudioUploads } from "@/hooks/use-audio-uploads";

const phaseLabels = {
  validating: "Đang kiểm tra định dạng và thời lượng…", signing: "Đang chuẩn bị upload…",
  uploading: "Đang tải audio lên Cloudinary…", verifying: "Đang xác minh audio trên server…",
  playback: "Đang tạo link nghe…", deleting: "Đang xóa audio…",
};

export function AudioUploadWorkspace() {
  const state = useAudioUploads();
  const [selection, setSelection] = useState<ListeningSelection | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [segmentsByAudio, setSegmentsByAudio] = useState<Record<string, Segment[]>>({});
  const publishSegments = useCallback((publicId: string, segments: Segment[]) => setSegmentsByAudio(previous => previous[publicId] === segments ? previous : { ...previous, [publicId]: segments }), []);
  const selected = selection && state.records.some(record => record.publicId === selection.record.publicId) ? selection : null;
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [transcribing, setTranscribing] = useState<string | null>(null);
  const disabled = !state.ready || Boolean(state.operation) || transcribing !== null;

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
        <h2 className="text-base font-semibold">Audio trong trình duyệt này{state.records.length ? ` (${state.records.length})` : ""}</h2>
        {state.ready && state.records.length === 0 && <p className="mt-3 text-sm leading-6 text-muted-foreground">Chưa có audio. Thêm một bài nghe để bắt đầu.</p>}
        <ul>{state.records.map(record => <UploadedAudioItem key={record.id} record={record} disabled={disabled} active={state.operation?.publicId === record.publicId}
          isActiveAudio={selected?.record.publicId === record.publicId} currentTime={selected?.record.publicId === record.publicId ? currentTime : 0} onSegmentsChange={publishSegments}
          onSeek={time => setSelection({ record, time, sequence: Date.now() })}
          onTranscriptionActivity={active => setTranscribing(current => active ? record.publicId : current === record.publicId ? null : current)}
          onRecover={() => void state.recover(record)} onPlayback={() => setSelection({ record, time: 0, sequence: Date.now() })} onDelete={() => void state.deleteRecord(record)} />)}</ul>
        <p className="mt-5 border-t pt-4 text-xs leading-6 text-muted-foreground">Audio, lời thoại, bản dịch và tiến độ được quản lý trong trình duyệt này. Xóa dữ liệu trang web có thể làm mất transcript và quyền xóa file; audio trên Cloudinary không tự bị xóa.</p>
      </div>
      <ListeningPlayer selection={selected} segments={selected ? segmentsByAudio[selected.record.publicId] ?? [] : []} requestPlayback={state.getPlayback} onTime={setCurrentTime} />
    </section>
  );
}
