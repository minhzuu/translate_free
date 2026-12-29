import type { Segment } from '@/types/audio-project';
export function activeSegment(segments: Segment[], time: number) { return Number.isFinite(time) ? segments.find(s => s.start <= time && time < s.end) : undefined; }
export function clampSeek(time: number, duration: number) { return Number.isFinite(time) && Number.isFinite(duration) ? Math.max(0, Math.min(time, duration)) : 0; }
export function searchTranscript(text: string) { return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase(); }
