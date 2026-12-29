"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useTranscription } from "@/hooks/use-transcription";
import { timedTranscriptText, transcriptText } from "@/lib/transcript-text";
import type { UploadRecord } from "@/types/upload";

interface SimpleTranscriptionPanelProps {
  record: UploadRecord;
  disabled: boolean;
  onActivity: (active: boolean) => void;
  onDone: () => void;
}

export function SimpleTranscriptionPanel({ record, disabled, onActivity, onDone }: SimpleTranscriptionPanelProps) {
  const state = useTranscription(record, onActivity);
  const [copyMessage, setCopyMessage] = useState("");
  const autoStarted = useRef(false);
  const startRef = useRef(state.start);
  const text = transcriptText(state.segments);
  const displayText = timedTranscriptText(state.segments);
  const completed = state.checkpoint?.completedChunks.length ?? 0;
  const total = state.checkpoint?.chunks.length ?? 0;
  const finished = state.checkpoint?.status === "completed";
  const failed = Boolean(state.error || state.checkpoint?.status === "error");

  useEffect(() => {
    startRef.current = state.start;
  }, [state.start]);

  useEffect(() => {
    if (disabled || !state.ready || state.checkpoint || autoStarted.current) return;

    const timer = window.setTimeout(() => {
      if (autoStarted.current) return;
      autoStarted.current = true;
      void startRef.current();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [disabled, state.checkpoint, state.ready]);

  async function copyTranscript() {
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage("Đã copy transcript.");
    } catch {
      setCopyMessage("Không thể copy transcript. Hãy kiểm tra quyền clipboard của trình duyệt.");
    }
  }

  const canStart = state.ready && !state.running && !finished && (Boolean(state.checkpoint) || failed);
  const startLabel = failed && completed === 0
    ? "Thử lại"
    : state.checkpoint
      ? "Tiếp tục"
      : "Tạo transcript";

  return (
    <section aria-label={`Transcript ${record.name}`} className="mt-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Transcript</h2>
        <div className="flex flex-wrap gap-2">
          {state.running ? (
            <Button variant="outline" disabled={state.pausing} onClick={state.pause}>
              {state.pausing ? "Đang tạm dừng…" : "Tạm dừng"}
            </Button>
          ) : canStart ? (
            <Button variant="outline" disabled={disabled} onClick={() => void state.start()}>
              {startLabel}
            </Button>
          ) : null}
          <Button variant="secondary" disabled={disabled || state.running || !text} onClick={() => void copyTranscript()}>
            Copy transcript
          </Button>
          <Button disabled={disabled || state.running} onClick={onDone}>Xong</Button>
        </div>
      </div>

      {!state.ready && !state.error && <p role="status" className="text-sm text-muted-foreground">Đang chuẩn bị transcript…</p>}
      {state.running && total > 0 && <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
        Đang xử lý: {completed}/{total} đoạn.
      </p>}
      {finished && total > 0 && <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
        Hoàn tất: {completed}/{total} đoạn.
      </p>}
      {!state.running && !finished && state.checkpoint && total > 0 && <p className="text-sm text-muted-foreground">
        Đã lưu tiến độ: {completed}/{total} đoạn.
      </p>}

      {!state.running && failed && <p role="alert" className="text-sm text-destructive">
        {state.error || state.checkpoint?.error || "Chưa tạo xong transcript. Hãy thử lại."}
      </p>}

      <textarea
        aria-label="Transcript"
        readOnly
        value={displayText}
        placeholder="Transcript sẽ xuất hiện ở đây…"
        rows={Math.max(5, Math.min(14, displayText.split("\n").length + 2))}
        className="w-full resize-y rounded-lg border border-border bg-background p-3 text-base leading-7 text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />

      {finished && state.segments.length === 0 && <p className="text-sm text-muted-foreground">
        Không nhận được lời thoại trong audio này.
      </p>}
      {copyMessage && <p role={copyMessage.startsWith("Không thể") ? "alert" : "status"} aria-live="polite" className="text-sm text-muted-foreground">
        {copyMessage}
      </p>}
      <p className="text-xs leading-5 text-muted-foreground">Sau khi copy, bấm Xong để xóa audio tạm và dọn transcript của phiên này.</p>
    </section>
  );
}
