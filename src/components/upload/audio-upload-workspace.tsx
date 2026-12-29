"use client";

import { Plus, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SimpleTranscriptionPanel } from "@/components/transcript/simple-transcription-panel";
import { useAudioSession } from "@/hooks/use-audio-session";

const phaseLabels = {
  validating: "Đang kiểm tra audio…", uploading: "Đang tải audio lên…",
  verifying: "Đang hoàn tất tải lên…", finishing: "Đang dọn phiên…", cleaning: "Đang dọn audio cũ…",
};

export function AudioUploadWorkspace() {
  const state = useAudioSession();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const busy = !state.ready || state.phase !== null;
  const canChoose = !busy && !state.record;

  function chooseFiles(files: FileList | null) {
    if (!canChoose || !files?.length) return;
    if (files.length !== 1) { state.reportError("Mỗi lần chỉ chọn một file audio."); return; }
    void state.upload(files[0]);
  }

  return <section aria-label="Audio thành transcript" className="pb-8" onDragOver={event => event.preventDefault()} onDrop={event => {
    event.preventDefault();
    if (state.record) state.reportError("Bấm Xong để dọn phiên hiện tại trước khi thêm audio khác.");
  }}>
    <input ref={input} type="file" hidden accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4,audio/x-m4a" aria-label="Chọn file audio" disabled={!canChoose}
      onChange={event => { chooseFiles(event.target.files); event.target.value = ""; }} />
    {!state.record ? <>
      <div className={`rounded-xl border border-dashed px-6 py-12 text-center transition-colors sm:py-16 ${dragging ? "border-teal-600 bg-teal-50 dark:bg-teal-950/30" : "border-border bg-muted/20"}`}
        onDragOver={event => { event.preventDefault(); if (canChoose) setDragging(true); }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }}
        onDrop={event => { event.preventDefault(); setDragging(false); chooseFiles(event.dataTransfer.files); }}>
        <div className="mx-auto mb-5 flex size-12 items-center justify-center rounded-xl bg-teal-600/10 text-teal-700 dark:text-teal-400"><Upload aria-hidden="true" className="size-5" /></div>
        <h2 className="text-2xl font-semibold tracking-tight">Thả audio vào đây</h2>
        <p id="audio-requirements" className="mt-2 text-xs leading-6 text-muted-foreground">MP3, WAV, M4A · tối đa 25 MiB · 10 phút</p>
        <Button className="mt-5 min-h-10 px-5" disabled={!canChoose} aria-describedby="audio-requirements" onClick={() => input.current?.click()}>Chọn file audio</Button>
      </div>
      <div className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">Transcript</h2>
        <textarea aria-label="Transcript" value="" readOnly disabled rows={6} placeholder="Thêm audio để tự động tạo transcript tiếng Anh." className="w-full resize-none rounded-lg border bg-muted/10 p-3 text-sm leading-7 placeholder:text-muted-foreground" />
      </div>
    </> : <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="min-w-0 flex-1 break-all text-base font-semibold">{state.record.name}</h2>
        <Button variant="outline" disabled={busy || processing} onClick={() => void state.finish(true)}><Plus aria-hidden="true" />Tạo mới</Button>
      </div>
      {state.record.status === "uploaded" && state.record.asset && !state.remoteDeleted
        ? <SimpleTranscriptionPanel key={state.record.id} record={state.record} disabled={busy} onActivity={setProcessing} onDone={() => void state.finish()} />
        : <div className="mt-5 space-y-4">
          {!busy && <p className="text-sm text-muted-foreground">{state.remoteDeleted ? "Audio tạm đã được xóa. Bấm Xong để dọn nốt dữ liệu phiên." : "Tải lên bị gián đoạn. Kiểm tra lại để tiếp tục hoặc bấm Xong để dọn phiên."}</p>}
          <div className="flex gap-2">
            {!state.remoteDeleted && <Button variant="outline" disabled={busy} onClick={() => void state.recover()}>Kiểm tra lại</Button>}
            <Button disabled={busy || processing} onClick={() => void state.finish()}>Xong</Button>
          </div>
        </div>}
    </div>}
    {!state.ready && !state.error && <p role="status" className="mt-4 text-xs text-muted-foreground">Đang chuẩn bị…</p>}
    {state.phase && <div role="status" className="mt-4 text-sm text-muted-foreground">
      <p>{phaseLabels[state.phase]}{state.phase === "uploading" ? ` ${state.progress}%` : ""}</p>
      {state.phase === "uploading" && <progress aria-label="Tiến trình upload audio" value={state.progress} max={100} className="mt-2 h-2 w-full accent-primary" />}
    </div>}
    {state.error && <p role="alert" className="mt-4 rounded border border-destructive/30 p-3 text-sm leading-6 text-destructive">{state.error}</p>}
    {state.notice && <p role="status" className="mt-4 text-sm leading-6 text-muted-foreground">{state.notice}</p>}
    {state.pendingCleanup && <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
      <span>Còn bản ghi chờ dọn từ phiên trước.</span>
      <Button variant="outline" size="sm" disabled={busy || processing} onClick={() => void state.retryCleanup()}>Thử dọn audio cũ</Button>
      <Button variant="ghost" size="sm" disabled={busy || processing} onClick={() => void state.confirmManualCleanup()}>Đã xóa trên Cloudinary</Button>
      <p className="w-full">Nếu đã xóa các audio cũ thủ công trên Cloudinary, bấm “Đã xóa trên Cloudinary” để bỏ thông báo chờ dọn.</p>
    </div>}
  </section>;
}
