import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activeSegment, clampSeek, searchTranscript } from '@/lib/listening';
import type { Segment } from '@/types/audio-project';
const segments=[{id:'a',start:1,end:3},{id:'b',start:5,end:7}] as Segment[];
test('active segment respects end-exclusive ranges and silence gaps',()=>{assert.equal(activeSegment(segments,1)?.id,'a');assert.equal(activeSegment(segments,3),undefined);assert.equal(activeSegment(segments,4),undefined);assert.equal(activeSegment(segments,6)?.id,'b');assert.equal(activeSegment(segments,NaN),undefined);});
test('seek is bounded and rejects nonfinite values',()=>{assert.equal(clampSeek(-3,10),0);assert.equal(clampSeek(12,10),10);assert.equal(clampSeek(NaN,10),0);});
test('search matches Vietnamese accents and case without changing original text',()=>{assert.equal(searchTranscript('ĐƯỜNG tiếng Việt').includes(searchTranscript('duong TIENG')),true);});
