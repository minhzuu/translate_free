"use client";

import { AudioLines, ChevronDown, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TranscriptionPanel } from "@/components/transcript/transcription-panel";
import type { UploadRecord } from "@/types/upload";
import type { Segment } from "@/types/audio-project";

function formatDuration(seconds: number) {
  return Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}` : "—";
}

export function UploadedAudioItem({ record, disabled, active, visible, isActiveAudio, currentTime, onRecover, onPlayback, onDelete, onRename, onBackup, onTranscriptionActivity, onSeek, onSegmentsChange }: {
  record: UploadRecord; disabled: boolean; active: boolean; isActiveAudio: boolean; currentTime: number;
  visible: boolean;
  onRecover: () => void; onPlayback: () => void; onDelete: () => void;
  onRename: (name: string) => Promise<boolean>; onBackup: () => void;
  onTranscriptionActivity: (active: boolean) => void; onSeek: (seconds: number) => void;
  onSegmentsChange: (publicId: string, segments: Segment[]) => void;
}) {
  const uploaded = record.status === "uploaded" && record.asset;
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(record.name);
  return (
    <li hidden={!visible} className="min-w-0 py-5" aria-busy={active} data-current-audio={isActiveAudio}>
      <div className="min-w-0">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="break-all text-base font-semibold tracking-tight">{record.name}</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {uploaded ? `${record.asset!.format.toUpperCase()} · ${formatDuration(record.asset!.duration)}` : "Upload chưa được xác minh. Kiểm tra lại trước khi tải file này lần nữa."}
              </p>
            </div>
            {uploaded ? <Button variant="outline" disabled={disabled} onClick={onPlayback}><AudioLines aria-hidden="true" />Nghe audio</Button>
              : <Button variant="outline" disabled={disabled} onClick={onRecover}>Kiểm tra upload</Button>}
          </div>
          {record.status === "cleanup-needed" && <p className="mt-2 text-xs leading-5 text-amber-700 dark:text-amber-300">Cần kiểm tra hoặc dọn file còn trên Cloudinary.</p>}
          {uploaded && <TranscriptionPanel record={record} disabled={disabled} onActivity={onTranscriptionActivity} onSeek={onSeek}
            currentTime={currentTime} isActiveAudio={isActiveAudio} onSegmentsChange={onSegmentsChange} />}
          <details className="group/management mt-4 border-t pt-3">
            <summary className="flex w-fit cursor-pointer list-none items-center gap-2 rounded text-xs text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">Quản lý bài nghe<ChevronDown aria-hidden="true" className="size-3 transition-transform group-open/management:rotate-180" /></summary>
            <p className="mt-3 text-xs leading-5 text-muted-foreground">Tạo lúc {new Date(record.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}{uploaded ? ` · ${(record.asset!.bytes / 1024 / 1024).toFixed(2)} MiB` : ""}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button variant="outline" disabled={disabled} onClick={() => { setName(record.name); setRenaming(true); }}>Đổi tên</Button>
              <Button variant="outline" disabled={disabled} onClick={onBackup}>Sao lưu project</Button>
              <Button variant="ghost" disabled={disabled} onClick={onDelete} aria-label={`Xóa ${record.name}`}><Trash2 aria-hidden="true" />Xóa</Button>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">Bản sao lưu có quyền quản lý và xóa audio. Chỉ chia sẻ với người bạn tin tưởng.</p>
            {renaming && <form className="mt-3 flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); void onRename(name).then(saved => { if (saved) setRenaming(false); }); }}>
              <input autoFocus aria-label="Tên project" value={name} maxLength={255} required disabled={disabled} onChange={event => setName(event.target.value)} className="min-w-0 flex-1 rounded border bg-background p-2 text-sm" />
              <Button type="submit" disabled={disabled || !name.trim()}>Lưu tên</Button>
              <Button type="button" variant="ghost" disabled={disabled} onClick={() => setRenaming(false)}>Hủy</Button>
            </form>}
          </details>
        </div>
      </div>
    </li>
  );
}
