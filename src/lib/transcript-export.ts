import type { Segment } from "@/types/audio-project";

export type TranscriptFormat = "srt" | "vtt" | "txt" | "json";
export type TranscriptLanguage = "english" | "vietnamese" | "both";

interface ExportCue {
  id: string;
  start: number;
  end: number;
  english: string;
  vietnamese: string;
}

function toMilliseconds(seconds: number, field: string): number {
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new Error(`${field} must be a finite, non-negative number.`);
  }
  const milliseconds = Math.round(seconds * 1000);
  if (!Number.isSafeInteger(milliseconds)) {
    throw new Error(`${field} is outside the supported timestamp range.`);
  }
  return milliseconds;
}

function normalizeText(text: string): string {
  return text.trim().replace(/\s+/gu, " ");
}

function makeCues(segments: Segment[]): ExportCue[] {
  return segments.map((segment, index) => {
    const start = toMilliseconds(segment.start, `segments[${index}].start`);
    const end = toMilliseconds(segment.end, `segments[${index}].end`);
    if (start >= end) {
      throw new Error(`segments[${index}] must have start before end at millisecond precision.`);
    }
    return {
      id: segment.id,
      start,
      end,
      english: normalizeText(segment.originalText),
      vietnamese: normalizeText(segment.translatedText),
    };
  });
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

function formatTime(milliseconds: number, separator: "," | "."): string {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor(milliseconds / 60_000) % 60;
  const seconds = Math.floor(milliseconds / 1000) % 60;
  const millis = milliseconds % 1000;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${separator}${pad(millis, 3)}`;
}

function cueText(cue: ExportCue, language: TranscriptLanguage): string {
  if (language === "english") return cue.english;
  if (language === "vietnamese") return cue.vietnamese;
  return [cue.english, cue.vietnamese].filter(Boolean).join("\n");
}

function subtitleCues(cues: ExportCue[], language: TranscriptLanguage, separator: "," | ".", vtt: boolean): string {
  const blocks: string[] = [];
  let cueNumber = 0;
  for (const cue of cues) {
    const text = cueText(cue, language);
    if (!text) continue;
    const safeText = vtt ? text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;") : text;
    const number = vtt ? "" : `${++cueNumber}\n`;
    blocks.push(`${number}${formatTime(cue.start, separator)} --> ${formatTime(cue.end, separator)}\n${safeText}`);
  }
  return blocks.join("\n\n");
}

function plainText(cues: ExportCue[], language: TranscriptLanguage): string {
  return cues.map(cue => {
    const text = cueText(cue, language);
    return text ? `${formatTime(cue.start, ".")} - ${formatTime(cue.end, ".")}\n${text}` : "";
  }).filter(Boolean).join("\n\n");
}

function jsonTranscript(cues: ExportCue[], language: TranscriptLanguage): string {
  type JsonSegment =
    | { id: string; start: number; end: number; text: string }
    | { id: string; start: number; end: number; english: string; vietnamese: string };
  const segments: JsonSegment[] = [];
  for (const cue of cues) {
    const timing = { id: cue.id, start: cue.start / 1000, end: cue.end / 1000 };
    if (language === "english" && cue.english) segments.push({ ...timing, text: cue.english });
    else if (language === "vietnamese" && cue.vietnamese) segments.push({ ...timing, text: cue.vietnamese });
    else if (language === "both" && (cue.english || cue.vietnamese)) {
      segments.push({ ...timing, english: cue.english, vietnamese: cue.vietnamese });
    }
  }
  return `${JSON.stringify({ format: "translate-free-transcript", version: 1, language, segments }, null, 2)}\n`;
}

/** Returns transcript-only text in SRT, WebVTT, TXT, or a versioned JSON format. */
export function exportTranscript(segments: Segment[], format: TranscriptFormat, language: TranscriptLanguage): string {
  const cues = makeCues(segments);
  switch (format) {
    case "srt": return subtitleCues(cues, language, ",", false);
    case "vtt": {
      const content = subtitleCues(cues, language, ".", true);
      return content ? `WEBVTT\n\n${content}` : "WEBVTT\n";
    }
    case "txt": return plainText(cues, language);
    case "json": return jsonTranscript(cues, language);
  }
}
