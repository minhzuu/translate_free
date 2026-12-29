"use client";

import { Mic, Pause } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranscription } from "@/hooks/use-transcription";
import type { UploadRecord } from "@/types/upload";

function timestamp(value: number) {
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(Math.floor(value * 10) % 10)}`;
}

export function TranscriptionPanel({ record, disabled, onActivity, onSeek }: {
  record: UploadRecord; disabled: boolean; onActivity: (active: boolean) => void; onSeek: (seconds: number) => void;
}) {
  const state = useTranscription(record, onActivity);
  const checkpoint = state.checkpoint;
  const completed = checkpoint?.completedChunks.length ?? 0;
  const total = checkpoint?.chunks.length ?? 0;
  const finished = checkpoint?.status === "completed";
  return (
    <section aria-label={`Lời thoại ${record.name}`} className="mt-5 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="text-sm font-semibold">Lời thoại tiếng Anh</h4>
        {state.running ? <Button variant="outline" size="lg" onClick={state.pause} disabled={state.pausing}>
          <Pause aria-hidden="true" />{state.pausing ? "Đang tạm dừng…" : "Tạm dừng"}
        </Button> : !finished && <Button variant="secondary" size="lg" disabled={disabled || !state.ready} onClick={() => void state.start()}>
          <Mic aria-hidden="true" />{completed > 0 ? "Tiếp tục nhận diện" : checkpoint?.status === "error" ? "Thử nhận diện lại" : "Nhận diện lời thoại"}
        </Button>}
      </div>
      {!state.ready && !state.error && <p className="mt-3 text-xs text-muted-foreground">Đang đọc tiến độ đã lưu…</p>}
      {total > 0 && <div role="status" aria-live="polite" className="mt-3 text-xs leading-5 text-muted-foreground">
        {finished ? "Đã nhận diện" : state.running ? state.pausing ? "Đang lưu đoạn hiện tại để tạm dừng" : "Đang nhận diện" : "Tiến độ đã lưu"}: {completed}/{total} đoạn.
        {state.running && <progress aria-label="Tiến trình nhận diện lời thoại" value={completed} max={total} className="mt-2 h-2 w-full accent-primary" />}
      </div>}
      {!state.running && (state.error || checkpoint?.error) && <p role="alert" className="mt-3 text-xs leading-5 text-destructive">{state.error || checkpoint?.error}</p>}
      {state.segments.length > 0 && <ol className="mt-4 max-h-96 space-y-3 overflow-y-auto pr-2" aria-label="Các đoạn lời thoại">
        {state.segments.map(segment => <li key={segment.id} className="flex items-start gap-3 text-sm leading-6">
          <button type="button" disabled={disabled && !state.running} onClick={() => onSeek(segment.start)} className="shrink-0 rounded px-1 font-mono text-xs leading-6 text-teal-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-teal-400" aria-label={`Nghe từ ${timestamp(segment.start)}`}>{timestamp(segment.start)}</button>
          <p className="min-w-0 break-words" lang="en">{segment.originalText}</p>
        </li>)}
      </ol>}
      {finished && state.segments.length === 0 && <p className="mt-3 text-sm text-muted-foreground">Không nhận được lời thoại trong audio này. Có thể file im lặng hoặc tiếng nói chưa đủ rõ.</p>}
      {!checkpoint && <p className="mt-3 text-xs leading-5 text-muted-foreground">Nhận diện tiếng Anh theo từng đoạn nhỏ. Giữ trang mở khi xử lý; có thể tạm dừng hoặc tiếp tục sau khi tải lại trang.</p>}
    </section>
  );
}
