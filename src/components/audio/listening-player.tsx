"use client";
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { activeSegment, clampSeek } from '@/lib/listening';
import type { Segment } from '@/types/audio-project';
import type { UploadRecord } from '@/types/upload';
import type { AudioPlayback } from '@/types/cloudinary';

export interface ListeningSelection { record: UploadRecord; time: number; sequence: number }
export function ListeningPlayer({ selection, segments, requestPlayback, onTime }: {
 selection: ListeningSelection | null; segments: Segment[];
 requestPlayback: (record: UploadRecord) => Promise<AudioPlayback | undefined>;
 onTime: (time: number) => void;
}) {
 const audio = useRef<HTMLAudioElement>(null);
 const [playing,setPlaying]=useState(false), [time,setTime]=useState(0), [rate,setRate]=useState(1), [volume,setVolume]=useState(1), [loop,setLoop]=useState(false), [error,setError]=useState(''), [loading,setLoading]=useState(false);
 const expires = useRef(0), sourceId=useRef(''), generation=useRef(0);
 const requestRef=useRef(requestPlayback), timeRef=useRef(onTime);
 useEffect(()=>{requestRef.current=requestPlayback;timeRef.current=onTime;},[requestPlayback,onTime]);
 const duration=selection?.record.asset?.duration??0;
 const current=activeSegment(segments,time);
 async function load(record: UploadRecord, offset: number, play: boolean) {
  const ticket=++generation.current;setLoading(true);setError('');audio.current?.pause();
  try {const result=await requestRef.current(record);if(ticket!==generation.current)return;if(!result)throw new Error();const el=audio.current;if(!el)return;expires.current=Date.parse(result.expiresAt);sourceId.current=record.publicId;el.src=result.url;
   el.onloadedmetadata=()=>{if(ticket!==generation.current)return;el.currentTime=clampSeek(offset,record.asset?.duration??0);el.playbackRate=rate;el.volume=volume;setLoading(false);if(play)void el.play().catch(()=>setError('Bấm Phát để nghe audio.'));};el.load();
  }catch{if(ticket===generation.current){setLoading(false);setError('Không thể mở audio. Bấm Làm mới link để thử lại.');}}
 }
 useEffect(()=>{const invalidate=()=>{generation.current++;};const timer=setTimeout(()=>{if(selection)void load(selection.record,selection.time,true);},0);if(!selection) {generation.current++;audio.current?.pause();sourceId.current='';}return()=>{clearTimeout(timer);invalidate();}; /* Selection is the explicit user playback command. */
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[selection]);
 function seek(value:number){const el=audio.current;if(!el||!selection)return;const target=clampSeek(value,duration);setTime(target);timeRef.current(target);if(sourceId.current!==selection.record.publicId||expires.current<=Date.now()){void load(selection.record,target,true);}else el.currentTime=target;}
 function toggle(){const el=audio.current;if(!el||!selection)return;if(!el.paused)el.pause();else if(expires.current<=Date.now())void load(selection.record,time,true);else void el.play().catch(()=>setError('Không phát được audio. Hãy làm mới link.'));}
 useEffect(()=>{function key(e:KeyboardEvent){const target=e.target as HTMLElement;if(e.altKey||e.ctrlKey||e.metaKey||target.closest('input,textarea,select,button,summary,a,[contenteditable=true]')||!selection)return;if(e.code==='Space'){e.preventDefault();toggle();}else if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();seek(time+(e.key==='ArrowRight'?5:-5));}}window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);});
 const loopRange=useRef<Segment|undefined>(undefined);
 function toggleLoop(){loopRange.current=loop?undefined:current;setLoop(!loop&&!!current);}
 function move(direction:number){const index=current?segments.findIndex(s=>s.id===current.id):segments.findIndex(s=>s.start>time)-1;const next=segments[Math.max(0,Math.min(segments.length-1,index+direction))];if(next){if(loop)loopRange.current=next;seek(next.start);}}
 useEffect(()=>{loopRange.current=undefined;const timer=setTimeout(()=>setLoop(false),0);return()=>clearTimeout(timer);},[selection?.record.publicId]);
 return <aside hidden={!selection} aria-label="Thanh phát luyện nghe" className="fixed inset-x-0 bottom-0 z-40 border-t bg-background p-3 shadow-sm">
 <audio ref={audio} preload="metadata" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onError={()=>{setLoading(false);setError('Audio không phát được. Hãy làm mới link.');}} onEnded={()=>{if(loopRange.current&&audio.current){audio.current.currentTime=loopRange.current.start;void audio.current.play().catch(()=>undefined);}else setPlaying(false);}} onTimeUpdate={()=>{const el=audio.current;if(!el)return;const range=loopRange.current;if(range&&(el.currentTime>=range.end||el.currentTime<range.start))el.currentTime=range.start;setTime(el.currentTime);timeRef.current(el.currentTime);}} />
 <div className="mx-auto max-w-5xl space-y-2">
 <div className="flex items-center justify-between gap-3"><p className="min-w-0 truncate text-xs font-medium">{selection?.record.name??'Chọn audio để luyện nghe'}{loading?' · Đang tải…':''}</p><span className="shrink-0 text-xs tabular-nums">{Math.floor(time/60)}:{String(Math.floor(time%60)).padStart(2,'0')} / {Math.floor(duration/60)}:{String(Math.floor(duration%60)).padStart(2,'0')}</span></div>
 <input aria-label="Vị trí phát" type="range" min={0} max={duration||1} step={0.05} value={Math.min(time,duration)} disabled={!selection||loading} onChange={e=>seek(Number(e.target.value))} className="h-5 w-full accent-primary" />
 <div className="flex flex-wrap items-center justify-center gap-2">
 <Button variant="outline" disabled={!selection||loading} onClick={()=>seek(time-10)} aria-label="Tua lùi 10 giây">−10s</Button>
 <Button disabled={!selection||loading} onClick={toggle}>{playing?'Tạm dừng phát':'Phát'}</Button>
 <Button variant="outline" disabled={!selection||loading} onClick={()=>seek(time+10)} aria-label="Tua tới 10 giây">+10s</Button>
 <Button variant="ghost" disabled={!segments.length} onClick={()=>move(-1)} aria-label="Đoạn trước">← Đoạn</Button><Button variant="ghost" disabled={!segments.length} onClick={()=>move(1)} aria-label="Đoạn sau">Đoạn →</Button>
 <Button variant="outline" aria-pressed={loop} disabled={!current} onClick={toggleLoop}>Lặp đoạn{loop?' · Bật':''}</Button>
 <label className="text-xs">Tốc độ <select aria-label="Tốc độ phát" value={rate} onChange={e=>{const value=Number(e.target.value);setRate(value);if(audio.current)audio.current.playbackRate=value;}} className="h-9 rounded border bg-background px-1">{[0.5,0.75,1,1.25,1.5,1.75,2].map(v=><option key={v} value={v}>{v}×</option>)}</select></label>
 <label className="flex items-center gap-1 text-xs">Âm lượng<input aria-label="Âm lượng" className="w-20 accent-primary" type="range" min={0} max={1} step={0.05} value={volume} onChange={e=>{const value=Number(e.target.value);setVolume(value);if(audio.current)audio.current.volume=value;}} /></label>
 {selection&&<Button variant="ghost" disabled={loading} onClick={()=>void load(selection.record,time,playing)}>Làm mới link</Button>}
 </div>{error&&<p role="alert" className="text-center text-xs text-destructive">{error}</p>}
 </div></aside>;
}
