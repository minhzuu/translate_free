import assert from "node:assert/strict";
import test from "node:test";
import {
  AudioFileValidationError,
  validateAudioFile,
  validateAudioFileHeader,
} from "@/lib/audio-file";
import { MAX_AUDIO_BYTES, MAX_AUDIO_DURATION_SECONDS } from "@/lib/limits";

function mp3Header() {
  return Uint8Array.from([0xff, 0xfb, 0x90, 0x64, 0x00, 0x00, 0x00, 0x00]);
}

function waveHeader() {
  const bytes = new Uint8Array(16);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  bytes.set([0x57, 0x41, 0x56, 0x45], 8);
  bytes.set([0x66, 0x6d, 0x74, 0x20], 12);
  return bytes;
}

function m4aHeader(brand = "M4A ") {
  const bytes = new Uint8Array(24);
  new DataView(bytes.buffer).setUint32(0, bytes.length);
  bytes.set([0x66, 0x74, 0x79, 0x70], 4);
  bytes.set([...brand].map(character => character.charCodeAt(0)), 8);
  bytes.set([..."isom"].map(character => character.charCodeAt(0)), 16);
  return bytes;
}

function validate(name: string, type: string, header: Uint8Array, size = header.length) {
  return validateAudioFileHeader({ name, type, size }, header);
}

function isValidationError(code: AudioFileValidationError["code"]) {
  return (error: unknown) => error instanceof AudioFileValidationError && error.code === code;
}

test("recognizes MP3 frames, ID3-tagged MP3, WAV and M4A headers", () => {
  const id3 = new Uint8Array(18);
  id3.set([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x04]);
  id3.set(mp3Header().subarray(0, 4), 14);
  assert.equal(validate("speech.mp3", "audio/mpeg", mp3Header()), "mp3");
  assert.equal(validate("speech.mp3", "audio/mpeg", id3), "mp3");
  assert.equal(validate("speech.wav", "audio/wav", waveHeader()), "wav");
  assert.equal(validate("speech.m4a", "audio/mp4", m4aHeader()), "m4a");
});

test("allows an empty browser MIME only when extension and bytes match", () => {
  assert.equal(validate("speech.mp3", "", mp3Header()), "mp3");
  assert.equal(validate("speech.wav", "application/octet-stream", waveHeader()), "wav");
  assert.throws(() => validate("speech.bin", "", mp3Header()), isValidationError("unsupported-format"));
});

test("rejects spoofed content, extension mismatch and declared video MIME", () => {
  const pngHeader = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.throws(() => validate("recording.mp3", "audio/mpeg", pngHeader), isValidationError("invalid-file"));
  assert.throws(() => validate("recording.mp3", "audio/wav", mp3Header()), isValidationError("unsupported-mime"));
  assert.throws(() => validate("recording.wav", "audio/wav", mp3Header()), isValidationError("invalid-file"));
  assert.throws(() => validate("recording.m4a", "video/mp4", m4aHeader()), isValidationError("unsupported-mime"));
  assert.throws(() => validate("recording.m4v", "video/mp4", m4aHeader("M4V ")), isValidationError("unsupported-format"));
});

test("rejects empty, malformed and oversized audio files before decoding", () => {
  assert.throws(() => validate("empty.wav", "audio/wav", waveHeader(), 0), isValidationError("invalid-file"));
  assert.throws(() => validate("broken.wav", "audio/wav", waveHeader().subarray(0, 10)), isValidationError("invalid-file"));
  assert.throws(() => validate("large.mp3", "audio/mpeg", mp3Header(), MAX_AUDIO_BYTES + 1), isValidationError("file-too-large"));
});

test("decodes audio metadata and enforces the ten-minute duration cap", async () => {
  let fakeDuration = 12;
  class FakeAudio extends EventTarget {
    preload = "";
    private source = "";
    get duration() { return fakeDuration; }
    get src() { return this.source; }
    set src(value: string) { this.source = value; }
    load() {
      if (this.source) queueMicrotask(() => this.dispatchEvent(new Event("loadedmetadata")));
    }
    pause() {}
    removeAttribute(name: string) { if (name === "src") this.source = ""; }
  }

  const previousAudio = globalThis.Audio;
  globalThis.Audio = FakeAudio as unknown as typeof Audio;
  const file = new File([waveHeader()], "speech.wav", { type: "audio/wav" });
  try {
    assert.deepEqual(await validateAudioFile(file), { format: "wav", duration: 12 });
    const id3TagSize = 200 * 1024;
    const frameOffset = 10 + id3TagSize;
    const taggedBytes = new Uint8Array(frameOffset + 4);
    taggedBytes.set([0x49, 0x44, 0x33, 0x04, 0x00, 0x00,
      (id3TagSize >> 21) & 0x7f,
      (id3TagSize >> 14) & 0x7f,
      (id3TagSize >> 7) & 0x7f,
      id3TagSize & 0x7f]);
    taggedBytes.set(mp3Header().subarray(0, 4), frameOffset);
    const albumArtMp3 = new File([taggedBytes], "album-art.mp3", { type: "audio/mpeg" });
    assert.deepEqual(await validateAudioFile(albumArtMp3), { format: "mp3", duration: 12 });

    taggedBytes[frameOffset] = 0x00;
    const invalidFrame = new File([taggedBytes], "invalid-frame.mp3", { type: "audio/mpeg" });
    await assert.rejects(validateAudioFile(invalidFrame), isValidationError("invalid-file"));

    fakeDuration = MAX_AUDIO_DURATION_SECONDS + 0.01;
    await assert.rejects(validateAudioFile(file), isValidationError("duration-too-long"));
    fakeDuration = Number.POSITIVE_INFINITY;
    await assert.rejects(validateAudioFile(file), isValidationError("invalid-duration"));
  } finally {
    globalThis.Audio = previousAudio;
  }
});
