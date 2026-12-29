"use client";

import { AudioLines, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { TranscriptionPanel } from "@/components/transcript/transcription-panel";
import type { AudioPlayback } from "@/types/cloudinary";
import type { UploadRecord } from "@/types/upload";

function formatDuration(seconds: number) {
  return Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}` : "—";
}

export function UploadedAudioItem({ record, playback, disabled, active, onRecover, onPlayback, onDelete, onTranscriptionActivity }: {
  record: UploadRecord; playback?: AudioPlayback; disabled: boolean; active: boolean;
  onRecover: () => void; onPlayback: () => void; onDelete: () => void;
  onTranscriptionActivity: (active: boolean) => void;
}) {
  const [playbackError, setPlaybackError] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  const pendingSeek = useRef<number | null>(null);
  const uploaded = record.status === "uploaded" && record.asset;
  useEffect(() => {
    if (playback && pendingSeek.current !== null && player.current) {
      player.current.load();
      void player.current.play().catch(() => setPlaybackError(true));
    }
  }, [playback]);
  function seek(seconds: number) {
    setPlaybackError(false);
    if (player.current && playback && Date.parse(playback.expiresAt) > Date.now()) {
      player.current.currentTime = seconds;
      void player.current.play().catch(() => setPlaybackError(true));
    } else { pendingSeek.current = seconds; onPlayback(); }
  }
  return (
    <li className="border-b py-6 last:border-0" aria-busy={active}>
      <div className="flex items-start gap-3">
        <AudioLines aria-hidden="true" className="mt-1 size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h3 className="break-all text-sm font-semibold">{record.name}</h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {uploaded ? `${record.asset!.format.toUpperCase()} · ${formatDuration(record.asset!.duration)} · ${(record.asset!.bytes / 1024 / 1024).toFixed(2)} MiB` : "Upload chưa được xác minh. Kiểm tra lại trước khi tải file này lần nữa."}
          </p>
          {record.status === "cleanup-needed" && <p className="mt-2 text-xs leading-5 text-amber-700 dark:text-amber-300">Cần kiểm tra hoặc dọn file còn trên Cloudinary.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {uploaded ? <Button size="lg" variant="outline" disabled={disabled} onClick={() => { setPlaybackError(false); onPlayback(); }}>
              <RefreshCw aria-hidden="true" />{playback ? "Làm mới link nghe" : "Nghe audio"}
            </Button> : <Button size="lg" variant="outline" disabled={disabled} onClick={onRecover}>Kiểm tra upload</Button>}
            <Button size="lg" variant="ghost" disabled={disabled} onClick={onDelete} aria-label={`Xóa ${record.name}`}><Trash2 aria-hidden="true" />Xóa</Button>
            {active && <span className="text-xs text-muted-foreground">Đang xử lý…</span>}
          </div>
          {uploaded && playback && <div className="mt-4">
            {/* Native audio controls include keyboard support and never autoplay. */}
            <audio ref={player} key={playback.url} controls preload="none" src={playback.url} className="h-10 w-full" aria-label={`Nghe ${record.name}`} onError={() => setPlaybackError(true)}
              onLoadedMetadata={() => { if (pendingSeek.current !== null && player.current) { player.current.currentTime = pendingSeek.current; pendingSeek.current = null; } }}>
              Trình duyệt không hỗ trợ phát audio.
            </audio>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">Link nghe có thời hạn. Nếu không phát được, bấm “Làm mới link nghe”.</p>
          </div>}
          {playbackError && <p role="alert" className="mt-2 text-xs text-destructive">Chưa phát được audio. Hãy làm mới link hoặc thử lại khi mạng ổn định.</p>}
          {uploaded && <TranscriptionPanel record={record} disabled={disabled} onActivity={onTranscriptionActivity} onSeek={seek} />}
        </div>
      </div>
    </li>
  );
}
