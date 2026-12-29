"use client";

import { AudioLines, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { TranscriptionPanel } from "@/components/transcript/transcription-panel";
import type { UploadRecord } from "@/types/upload";
import type { Segment } from "@/types/audio-project";

function formatDuration(seconds: number) {
  return Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}` : "—";
}

export function UploadedAudioItem({ record, disabled, active, isActiveAudio, currentTime, onRecover, onPlayback, onDelete, onRename, onBackup, onTranscriptionActivity, onSeek, onSegmentsChange }: {
  record: UploadRecord; disabled: boolean; active: boolean; isActiveAudio: boolean; currentTime: number;
  onRecover: () => void; onPlayback: () => void; onDelete: () => void;
  onRename: (name: string) => Promise<boolean>; onBackup: () => void;
  onTranscriptionActivity: (active: boolean) => void; onSeek: (seconds: number) => void;
  onSegmentsChange: (publicId: string, segments: Segment[]) => void;
}) {
  const uploaded = record.status === "uploaded" && record.asset;
  const [expanded, setExpanded] = useState(true);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(record.name);
  const panelId = useId();
  return (
    <li className="border-b py-6 last:border-0" aria-busy={active} data-current-audio={isActiveAudio}>
      <div className="flex items-start gap-3">
        <AudioLines aria-hidden="true" className="mt-1 size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-all text-sm font-semibold">{record.name}</h3>
            {isActiveAudio && <span className="text-xs text-teal-700 dark:text-teal-400">Đang chọn để nghe</span>}
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {uploaded ? `${record.asset!.format.toUpperCase()} · ${formatDuration(record.asset!.duration)} · ${(record.asset!.bytes / 1024 / 1024).toFixed(2)} MiB` : "Upload chưa được xác minh. Kiểm tra lại trước khi tải file này lần nữa."}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Tạo lúc {new Date(record.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</p>
          {record.status === "cleanup-needed" && <p className="mt-2 text-xs leading-5 text-amber-700 dark:text-amber-300">Cần kiểm tra hoặc dọn file còn trên Cloudinary.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {uploaded ? <Button size="lg" variant="outline" disabled={disabled} onClick={onPlayback}><AudioLines aria-hidden="true" />Nghe audio</Button>
              : <Button size="lg" variant="outline" disabled={disabled} onClick={onRecover}>Kiểm tra upload</Button>}
            <Button size="lg" variant="ghost" disabled={disabled} onClick={onDelete} aria-label={`Xóa ${record.name}`}><Trash2 aria-hidden="true" />Xóa</Button>
            <Button size="lg" variant="ghost" disabled={disabled} onClick={() => { setName(record.name); setRenaming(true); }}>Đổi tên</Button>
            <Button size="lg" variant="outline" disabled={disabled} onClick={onBackup}>Sao lưu project</Button>
            {uploaded && <Button size="lg" variant="ghost" aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpanded(value => !value)}>{expanded ? "Thu gọn project" : "Mở project"}</Button>}
            {active && <span className="text-xs text-muted-foreground">Đang xử lý…</span>}
          </div>
          {renaming && <form className="mt-3 flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); void onRename(name).then(saved => { if (saved) setRenaming(false); }); }}>
            <input autoFocus aria-label="Tên project" value={name} maxLength={255} required disabled={disabled} onChange={event => setName(event.target.value)} className="min-w-0 flex-1 rounded border bg-background p-2 text-sm" />
            <Button type="submit" disabled={disabled || !name.trim()}>Lưu tên</Button>
            <Button type="button" variant="ghost" disabled={disabled} onClick={() => setRenaming(false)}>Hủy</Button>
          </form>}
          <div id={panelId} hidden={!expanded}>
            {uploaded && <TranscriptionPanel record={record} disabled={disabled} onActivity={onTranscriptionActivity} onSeek={onSeek}
              currentTime={currentTime} isActiveAudio={isActiveAudio} onSegmentsChange={onSegmentsChange} />}
          </div>
        </div>
      </div>
    </li>
  );
}
