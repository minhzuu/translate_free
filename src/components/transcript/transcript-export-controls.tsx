"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { downloadText } from "@/lib/download";
import { exportTranscript } from "@/lib/transcript-export";
import type { Segment } from "@/types/audio-project";

type Format = "srt" | "vtt" | "txt" | "json";
type Language = "english" | "vietnamese" | "both";
const mimeTypes = { srt: "application/x-subrip", vtt: "text/vtt", txt: "text/plain", json: "application/json" };

export function TranscriptExportControls({ name, segments, disabled }: { name: string; segments: Segment[]; disabled: boolean }) {
  const [format, setFormat] = useState<Format>("srt");
  const [language, setLanguage] = useState<Language>("both");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function run(copy = false) {
    setMessage(""); setError("");
    try {
      const text = exportTranscript(segments, copy ? "txt" : format, language);
      if (copy) {
        await navigator.clipboard.writeText(text);
        setMessage("Đã copy transcript.");
      } else {
        downloadText(`${name.replace(/\.[^.]+$/, "")}.${language}.${format}`, text, mimeTypes[format]);
        setMessage("Đã tạo file tải xuống.");
      }
    } catch (error) {
      setError(copy ? "Không thể copy. Hãy cho phép clipboard hoặc tải TXT xuống." : error instanceof Error ? error.message : "Không thể xuất transcript.");
    }
  }

  return <div className="mt-4 space-y-3" aria-label="Xuất transcript">
    <Button variant="outline" disabled={disabled || !segments.length} onClick={() => void run(true)}>Copy transcript</Button>
    <details className="rounded-lg border px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Xuất file</summary>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">Xuất toàn bộ kết quả đã lưu, kể cả khi đang tìm kiếm. Đoạn chưa dịch sẽ không có tiếng Việt; kết quả dở dang vẫn có thể xuất.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-xs">Ngôn ngữ xuất
          <select aria-label="Ngôn ngữ xuất" value={language} onChange={event => setLanguage(event.target.value as Language)} className="ml-2 rounded border bg-background p-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <option value="both">Song ngữ</option><option value="english">Tiếng Anh</option><option value="vietnamese">Tiếng Việt</option>
          </select>
        </label>
        <label className="text-xs">Định dạng
          <select aria-label="Định dạng xuất" value={format} onChange={event => setFormat(event.target.value as Format)} className="ml-2 rounded border bg-background p-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <option value="srt">SRT</option><option value="vtt">VTT</option><option value="txt">TXT</option><option value="json">JSON transcript</option>
          </select>
        </label>
        <Button variant="outline" disabled={disabled || !segments.length} onClick={() => void run()}>Tải transcript</Button>
      </div>
    </details>
    {message && <p role="status" className="mt-2 text-xs">{message}</p>}
    {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
  </div>;
}
