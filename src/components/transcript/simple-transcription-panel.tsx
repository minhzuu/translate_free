"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Square, SquareCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranscription } from "@/hooks/use-transcription";
import { useTranslation } from "@/hooks/use-translation";
import { pendingTranslationSegments } from "@/lib/translation-state";
import { transcriptText } from "@/lib/transcript-text";
import { activeSegment, clampSeek } from "@/lib/listening";
import { refreshAudioPlayback } from "@/lib/cloudinary-client";
import type { UploadRecord } from "@/types/upload";

interface SimpleTranscriptionPanelProps {
  record: UploadRecord;
  disabled: boolean;
  onActivity: (active: boolean) => void;
  onDone: () => void;
}

export function SimpleTranscriptionPanel({ record, disabled, onActivity, onDone }: SimpleTranscriptionPanelProps) {
  const state = useTranscription(record, onActivity);
  const translation = useTranslation(record, state.checkpoint, state.segments, state.updateSegments, onActivity);
  const [showVietnamese, setShowVietnamese] = useState(false);
  const [copyMessage, setCopyMessage] = useState("");
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const expires = useRef(0);
  const loadingPlayback = useRef(false);
  const playbackGeneration = useRef(0);
  const [playbackLoading, setPlaybackLoading] = useState(false);
  const [playbackError, setPlaybackError] = useState("");
  const [time, setTime] = useState<number | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const autoStarted = useRef(false);
  const startRef = useRef(state.start);
  const text = transcriptText(state.segments);
  const copied = copiedText === text && copyMessage === "Đã copy transcript.";
  const activeId = time === null ? undefined : activeSegment(state.segments, time)?.id;
  const completed = state.checkpoint?.completedChunks.length ?? 0;
  const total = state.checkpoint?.chunks.length ?? 0;
  const finished = state.checkpoint?.status === "completed";
  const failed = Boolean(state.error || state.checkpoint?.status === "error");
  const pendingTranslations = pendingTranslationSegments(state.segments).length;

  function toggleVietnamese() {
    if (showVietnamese) {
      setShowVietnamese(false);
      if (translation.running) translation.stop();
    } else {
      setShowVietnamese(true);
      if (pendingTranslations > 0 && !translation.running) translation.translatePending();
    }
  }

  useEffect(() => {
    if (!autoScroll || !activeId || !list.current) return;
    const item = Array.from(list.current.children).find(child => child.getAttribute("data-segment-id") === activeId) as HTMLElement | undefined;
    if (item) list.current.scrollTo({ top: Math.max(0, item.offsetTop - list.current.clientHeight / 3), behavior: "smooth" });
  }, [activeId, autoScroll, showVietnamese, state.segments]);

  useEffect(() => {
    const element = audio.current;
    const invalidate = () => { playbackGeneration.current++; };
    return () => {
      invalidate();
      if (element) {
        element.onloadedmetadata = null; element.onerror = null;
        element.pause(); element.removeAttribute("src"); element.load();
      }
    };
  }, []);

  async function playFrom(offset: number) {
    const element = audio.current;
    if (!element || disabled || loadingPlayback.current) return;
    const target = clampSeek(offset, record.asset?.duration ?? 0);
    if (element.src && expires.current > Date.now()) {
      element.currentTime = target; setTime(target);
      void element.play().catch(error => {
        if (audio.current === element && error?.name !== "AbortError") setPlaybackError("Bấm nút phát trên thanh audio để nghe.");
      });
      return;
    }
    loadingPlayback.current = true; setPlaybackLoading(true); setPlaybackError("");
    const generation = ++playbackGeneration.current;
    element.pause();
    try {
      const playback = await refreshAudioPlayback(record);
      if (generation !== playbackGeneration.current || audio.current !== element) return;
      expires.current = Date.parse(playback.expiresAt);
      element.onerror = () => {
        if (generation !== playbackGeneration.current || audio.current !== element || !element.error) return;
        expires.current = 0; loadingPlayback.current = false; setPlaybackLoading(false);
        setPlaybackError("Audio không phát được. Bấm Nghe audio để làm mới link.");
      };
      element.onloadedmetadata = () => {
        if (generation !== playbackGeneration.current) return;
        element.currentTime = target; setTime(target);
        loadingPlayback.current = false; setPlaybackLoading(false);
        void element.play().catch(error => {
          if (generation === playbackGeneration.current && error?.name !== "AbortError") setPlaybackError("Bấm nút phát trên thanh audio để nghe.");
        });
      };
      element.src = playback.url;
      element.load();
    } catch {
      if (generation === playbackGeneration.current) {
        loadingPlayback.current = false; setPlaybackLoading(false);
        setPlaybackError("Không mở được audio. Bấm Nghe audio để thử lại.");
      }
    }
  }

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
    setCopyMessage("");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(text);
      setCopyMessage("Đã copy transcript.");
    } catch {
      setCopiedText(null);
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
          <Button variant="outline" title={copied ? "Đã copy transcript" : "Copy transcript"} className={copied ? "border-teal-600/50 bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300" : ""} disabled={disabled || state.running || !text} onClick={() => void copyTranscript()}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            Copy transcript
          </Button>
          <Button variant="outline" className={showVietnamese ? "border-teal-600/50 bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300" : ""} title={showVietnamese ? "Tiếng Việt đang bật" : "Tiếng Việt đang tắt"} aria-pressed={showVietnamese} disabled={disabled || !finished || !state.segments.length} onClick={toggleVietnamese}>
            {showVietnamese ? <SquareCheck aria-hidden="true" /> : <Square aria-hidden="true" />}
            Tiếng Việt
          </Button>
          <Button disabled={disabled || state.running || translation.running} onClick={onDone}>Xong</Button>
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
      {translation.running && <p role="status" className="text-sm text-muted-foreground">{translation.stopping ? "Đang lưu lượt dịch hiện tại…" : "Đang dịch sang tiếng Việt…"}</p>}
      {showVietnamese && translation.error && <p role="alert" className="text-sm text-destructive">{translation.error}</p>}
      {showVietnamese && !translation.running && pendingTranslations > 0 && <Button variant="outline" size="sm" disabled={disabled} onClick={translation.translatePending}>Thử dịch lại</Button>}

      <div className="space-y-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="outline" disabled={disabled || playbackLoading} onClick={() => void playFrom(audio.current?.ended ? 0 : time ?? 0)}>{playbackLoading ? "Đang mở audio…" : "Nghe audio"}</Button>
          <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={autoScroll} onChange={event => setAutoScroll(event.target.checked)} />Tự cuộn theo audio</label>
        </div>
        <audio ref={audio} controls preload="metadata" aria-label="Nghe lại audio" className="w-full" onPlay={() => setPlaybackError("")} onTimeUpdate={event => setTime(event.currentTarget.currentTime)} onSeeked={event => setTime(event.currentTarget.currentTime)} />
        {playbackError && <p role="alert" className="text-xs text-destructive">{playbackError}</p>}
      </div>
      <div role="region" aria-label="Transcript" tabIndex={0} className="rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <ol ref={list} aria-label="Các đoạn transcript" className="relative max-h-[60dvh] min-h-48 overflow-y-auto p-3">
          {state.segments.map(segment => <li key={segment.id} data-segment-id={segment.id} aria-current={activeId === segment.id ? "true" : undefined}
            className={`flex gap-3 border-l-2 px-3 py-3 leading-7 ${activeId === segment.id ? "border-teal-600 bg-teal-50 dark:bg-teal-950/40" : "border-transparent"}`}>
            <button type="button" aria-label={`Nghe từ ${formatTime(segment.start)}`} disabled={disabled || playbackLoading} onClick={() => void playFrom(segment.start)} className="mt-1 shrink-0 self-start rounded text-left font-mono text-xs leading-5 text-teal-700 focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-teal-400"><span className="block underline underline-offset-4">{formatTime(segment.start)}</span><span className="block text-[10px] text-muted-foreground">→ {formatTime(segment.end)}</span></button>
            <div className="min-w-0 flex-1 space-y-1">
              <p lang="en" className="whitespace-pre-wrap break-words text-base">{segment.originalText}</p>
              {showVietnamese && (segment.translatedText
                ? <p lang="vi" className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{segment.translatedText}</p>
                : <p lang="vi" className="text-xs text-muted-foreground">{translation.segmentErrors[segment.id] || (translation.running ? "Đang chờ bản dịch…" : "Chưa có bản dịch.")}</p>)}
            </div>
          </li>)}
          {state.segments.length === 0 && <li className="p-3 text-sm text-muted-foreground">Transcript sẽ xuất hiện ở đây…</li>}
        </ol>
      </div>

      {finished && state.segments.length === 0 && <p className="text-sm text-muted-foreground">
        Không nhận được lời thoại trong audio này.
      </p>}
      {copyMessage && (copied || copyMessage !== "Đã copy transcript.") && <p role={copyMessage.startsWith("Không thể") ? "alert" : "status"} aria-live="polite" className="text-sm text-muted-foreground">
        {copyMessage}
      </p>}
    </section>
  );
}

function formatTime(seconds: number) {
  const ms = Math.round(seconds * 1_000);
  return `${String(Math.floor(ms / 60_000)).padStart(2, "0")}:${String(Math.floor(ms / 1_000) % 60).padStart(2, "0")}.${String(ms % 1_000).padStart(3, "0")}`;
}
