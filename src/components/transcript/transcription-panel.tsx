"use client";

import { Languages, Mic, Pause, Pencil, Save, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { activeSegment, searchTranscript } from "@/lib/listening";
import { Button } from "@/components/ui/button";
import { TranscriptExportControls } from "@/components/transcript/transcript-export-controls";
import { useTranscription } from "@/hooks/use-transcription";
import { useTranslation } from "@/hooks/use-translation";
import { pendingTranslationSegments } from "@/lib/translation-state";
import type { Segment } from "@/types/audio-project";
import type { UploadRecord } from "@/types/upload";

type ViewMode = "both" | "english" | "vietnamese";

function timestamp(value: number) {
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(Math.floor(value * 10) % 10)}`;
}

function translationStatusLabel(status: Segment["status"]) {
  switch (status) {
    case "completed": return null;
    case "processing": return "Đang dịch";
    case "error": return "Cần thử lại";
    case "pending": return "Chờ dịch";
  }
}

export function TranscriptionPanel({ record, disabled, onActivity, onSeek, currentTime = 0, isActiveAudio = false, onSegmentsChange }: {
  record: UploadRecord; disabled: boolean; onActivity: (active: boolean) => void; onSeek: (seconds: number) => void;
  currentTime?: number; isActiveAudio?: boolean; onSegmentsChange?: (publicId: string, segments: Segment[]) => void;
}) {
  const state = useTranscription(record, onActivity);
  const [query, setQuery] = useState("");
  const [autoScroll, setAutoScroll] = useState(true);
  const list = useRef<HTMLOListElement>(null);
  const activeId = isActiveAudio ? activeSegment(state.segments, currentTime)?.id : undefined;
  useEffect(() => { onSegmentsChange?.(record.publicId, state.segments); }, [onSegmentsChange, record.publicId, state.segments]);
  useEffect(() => {
    if (!autoScroll || !activeId || !list.current) return;
    const item = Array.from(list.current.children).find(child => child.getAttribute("data-segment-id") === activeId) as HTMLElement | undefined;
    if (item) list.current.scrollTo({ top: Math.max(0, item.offsetTop - list.current.clientHeight / 3), behavior: "smooth" });
  }, [activeId, autoScroll]);
  const filtered = state.segments.filter(segment => searchTranscript(`${segment.originalText} ${segment.translatedText}`).includes(searchTranscript(query)));
  const translation = useTranslation(record, state.checkpoint, state.segments, state.updateSegments, onActivity);
  const [viewMode, setViewMode] = useState<ViewMode>("both");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ originalText: "", translatedText: "" });
  const [saveError, setSaveError] = useState("");
  const checkpoint = state.checkpoint;
  const completed = checkpoint?.completedChunks.length ?? 0;
  const total = checkpoint?.chunks.length ?? 0;
  const finished = checkpoint?.status === "completed";
  const pendingCount = pendingTranslationSegments(state.segments).length;
  const canTranslate = finished && state.segments.length > 0;

  function beginEdit(segment: Segment) {
    setEditingId(segment.id);
    setDraft({ originalText: segment.originalText, translatedText: segment.translatedText });
    setSaveError("");
  }

  async function saveEdit(segment: Segment) {
    try {
      await translation.saveEditedSegment({ ...segment, ...draft });
      setEditingId(null);
      setSaveError("");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Không thể lưu thay đổi. Hãy thử lại.");
    }
  }

  function translateOne(segment: Segment) {
    if (segment.translatedText.trim()
      && !window.confirm("Dịch lại đoạn này sẽ thay thế bản tiếng Việt hiện tại sau khi máy chủ trả kết quả. Bạn muốn tiếp tục không?")) return;
    translation.translateSegment(segment.id);
  }

  return (
    <section aria-label={`Lời thoại ${record.name}`} className="mt-5 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">Lời thoại và bản dịch</h3>
        {state.running ? <Button variant="outline" size="lg" onClick={state.pause} disabled={state.pausing}>
          <Pause aria-hidden="true" />{state.pausing ? "Đang tạm dừng…" : "Tạm dừng nhận diện"}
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

      {canTranslate && (pendingCount > 0 || translation.running) && <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-l-2 border-primary pl-3">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          {translation.running ? pendingCount > 0 ? `Đang dịch · còn ${pendingCount} đoạn chờ` : "Đang hoàn tất lượt dịch" : `${pendingCount} đoạn đang chờ dịch`}
        </p>
        {translation.running ? <Button variant="ghost" size="sm" disabled={translation.stopping} onClick={translation.stop}>
          <Pause aria-hidden="true" />{translation.stopping ? "Đang dừng…" : "Dừng sau lượt hiện tại"}
        </Button> : <Button variant="ghost" size="sm" disabled={disabled || !state.ready || pendingCount === 0} onClick={translation.translatePending}>
          <Languages aria-hidden="true" />Dịch các đoạn đang chờ
        </Button>}
      </div>}
      {translation.running && <p role="status" aria-live="polite" className="mt-2 text-xs text-muted-foreground">Đang dịch tối đa 5 đoạn mỗi lượt. Bản dịch được lưu sau mỗi lượt.</p>}
      {translation.error && <p role="alert" className="mt-2 text-xs leading-5 text-destructive">{translation.error}</p>}

      {state.segments.length > 0 && <div className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{state.segments.length} đoạn lời thoại</p>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Hiển thị
            <select aria-label="Ngôn ngữ hiển thị lời thoại" value={viewMode} onChange={event => setViewMode(event.target.value as ViewMode)} className="h-8 rounded-md border bg-background px-2 text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <option value="both">Song ngữ</option>
              <option value="english">Tiếng Anh</option>
              <option value="vietnamese">Tiếng Việt</option>
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input type="search" aria-label="Tìm lời thoại và bản dịch" placeholder="Tìm lời thoại hoặc bản dịch…" value={query} onChange={event => setQuery(event.target.value)} className="min-w-0 flex-1 rounded border bg-background p-2 text-sm" />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={autoScroll} onChange={event => setAutoScroll(event.target.checked)} />Tự cuộn theo audio</label>
        </div>
        <p role="status" className="mt-2 text-xs text-muted-foreground">{filtered.length}/{state.segments.length} đoạn hiển thị</p>
        {!filtered.length && <p className="mt-3 text-sm text-muted-foreground">Không tìm thấy đoạn phù hợp.</p>}
        <ol ref={list} className="relative mt-3 h-[min(60dvh,42rem)] min-h-[20rem] overflow-y-auto pr-2" aria-label="Các đoạn lời thoại">
          {filtered.map(segment => {
            const editing = editingId === segment.id;
            const showEnglish = viewMode === "both" || viewMode === "english";
            const showVietnamese = viewMode === "both" || viewMode === "vietnamese";
            return <li key={segment.id} data-segment-id={segment.id} aria-current={activeId === segment.id ? "true" : undefined} className={`flex items-start gap-3 border-b border-b-border/70 border-l-2 py-4 pl-3 text-sm leading-6 ${activeId === segment.id ? "border-l-teal-600" : "border-l-transparent"}`}>
              <button type="button" disabled={disabled && !state.running} onClick={() => onSeek(segment.start)} className="shrink-0 rounded px-1 font-mono text-xs leading-6 text-teal-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-teal-400" aria-label={`Nghe từ ${timestamp(segment.start)}`}>
                {timestamp(segment.start)}
              </button>
              <div className="min-w-0 flex-1">
                {editing ? <div className="space-y-3">
                  <label className="block text-xs font-medium text-muted-foreground">
                    Tiếng Anh
                    <textarea aria-label={`Sửa tiếng Anh tại ${timestamp(segment.start)}`} maxLength={1_000} rows={3} value={draft.originalText} onChange={event => setDraft(previous => ({ ...previous, originalText: event.target.value }))} className="mt-1 w-full resize-y rounded-md border bg-background p-2 text-sm leading-5 text-foreground" />
                  </label>
                  <label className="block text-xs font-medium text-muted-foreground">
                    Tiếng Việt
                    <textarea aria-label={`Sửa tiếng Việt tại ${timestamp(segment.start)}`} maxLength={10_000} rows={3} value={draft.translatedText} onChange={event => setDraft(previous => ({ ...previous, translatedText: event.target.value }))} className="mt-1 w-full resize-y rounded-md border bg-background p-2 text-sm leading-5 text-foreground" />
                  </label>
                  {saveError && <p role="alert" className="text-xs text-destructive">{saveError}</p>}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={disabled || translation.running} onClick={() => void saveEdit(segment)}><Save aria-hidden="true" />Lưu</Button>
                    <Button size="sm" variant="outline" disabled={translation.running} onClick={() => { setEditingId(null); setSaveError(""); }}><X aria-hidden="true" />Hủy</Button>
                  </div>
                </div> : <div className="space-y-2">
                  {showEnglish && <p lang="en" className="break-words text-base leading-7 text-foreground">{segment.originalText}</p>}
                  {showVietnamese && (segment.translatedText
                    ? <p lang="vi" className="break-words text-sm leading-6 text-muted-foreground">{segment.translatedText}</p>
                    : <p lang="vi" className="text-xs italic text-muted-foreground">Chưa có bản dịch tiếng Việt.</p>)}
                  {segment.status !== "completed" && <p className="text-[11px] text-muted-foreground">{translationStatusLabel(segment.status)}</p>}
                  {translation.segmentErrors[segment.id] && <p role="alert" className="text-xs leading-5 text-destructive">{translation.segmentErrors[segment.id]}</p>}
                  <div className="flex flex-wrap gap-1 pt-1">
                    {finished && <Button size="sm" variant="ghost" disabled={disabled || translation.running || segment.originalText.length > 1_000} onClick={() => translateOne(segment)}>
                      <Languages aria-hidden="true" />{segment.translatedText ? "Dịch lại đoạn" : "Dịch đoạn"}
                    </Button>}
                    <Button size="sm" variant="ghost" disabled={disabled || translation.running} onClick={() => beginEdit(segment)}><Pencil aria-hidden="true" />Sửa</Button>
                  </div>
                </div>}
              </div>
            </li>;
          })}
        </ol>
      </div>}
      {state.segments.length > 0 && <TranscriptExportControls name={record.name} segments={state.segments} disabled={disabled || state.running || translation.running || editingId !== null} />}
      {finished && state.segments.length === 0 && <p className="mt-3 text-sm text-muted-foreground">Không nhận được lời thoại trong audio này. Có thể file im lặng hoặc tiếng nói chưa đủ rõ.</p>}
      {!checkpoint && <p className="mt-3 text-xs leading-5 text-muted-foreground">Nhận diện tiếng Anh theo từng đoạn nhỏ. Giữ trang mở khi xử lý; có thể tạm dừng hoặc tiếp tục sau khi tải lại trang.</p>}
    </section>
  );
}
