import {
  MAX_AUDIO_BYTES,
  MAX_AUDIO_DURATION_SECONDS,
} from "@/lib/limits";

export type AudioFormat = "mp3" | "wav" | "m4a";

export class AudioFileValidationError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "unsupported-format"
      | "invalid-file"
      | "file-too-large"
      | "unsupported-mime"
      | "decode-failed"
      | "metadata-timeout"
      | "invalid-duration"
      | "duration-too-long",
  ) {
    super(message);
    this.name = "AudioFileValidationError";
  }
}

interface FileMetadata {
  name: string;
  type: string;
  size: number;
}

const formatsByExtension: Record<string, AudioFormat> = {
  mp3: "mp3",
  wav: "wav",
  m4a: "m4a",
};

const acceptedMimeTypes: Record<AudioFormat, readonly string[]> = {
  mp3: ["audio/mpeg", "audio/mp3", "application/octet-stream"],
  wav: ["audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave", "application/octet-stream"],
  m4a: ["audio/mp4", "audio/m4a", "audio/x-m4a", "application/octet-stream"],
};

const METADATA_TIMEOUT_MS = 12_000;
const MAX_HEADER_BYTES = 64 * 1024;

function fail(message: string, code: AudioFileValidationError["code"]): never {
  throw new AudioFileValidationError(message, code);
}

function mpegFrameAt(bytes: Uint8Array, offset: number) {
  if (offset + 3 >= bytes.length || bytes[offset] !== 0xff || (bytes[offset + 1] & 0xe0) !== 0xe0) return false;
  const version = (bytes[offset + 1] >> 3) & 0x03;
  const layer = (bytes[offset + 1] >> 1) & 0x03;
  const bitRate = (bytes[offset + 2] >> 4) & 0x0f;
  const sampleRate = (bytes[offset + 2] >> 2) & 0x03;
  return version !== 0x01 && layer !== 0 && bitRate !== 0x0f && sampleRate !== 0x03;
}

function id3FrameOffset(bytes: Uint8Array) {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null;
  const tagSize = ((bytes[6] & 0x7f) << 21)
    | ((bytes[7] & 0x7f) << 14)
    | ((bytes[8] & 0x7f) << 7)
    | (bytes[9] & 0x7f);
  if ([6, 7, 8, 9].some(index => (bytes[index] & 0x80) !== 0)) return null;
  return 10 + tagSize + ((bytes[5] & 0x10) ? 10 : 0);
}

function isMp3(bytes: Uint8Array) {
  if (mpegFrameAt(bytes, 0)) return true;
  const frameOffset = id3FrameOffset(bytes);
  return frameOffset !== null && frameOffset + 4 <= bytes.length && mpegFrameAt(bytes, frameOffset);
}

function isWave(bytes: Uint8Array) {
  return bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45;
}

function isM4a(bytes: Uint8Array) {
  if (bytes.length < 16 || bytes[4] !== 0x66 || bytes[5] !== 0x74 || bytes[6] !== 0x79 || bytes[7] !== 0x70) return false;
  const majorBrand = String.fromCharCode(...bytes.subarray(8, 12));
  // These brands commonly identify M4A/M4B audio or an MP4-compatible file.
  // The server verifies that an uploaded MP4 container has an audio track only.
  const audioCompatibleBrands = new Set([
    "M4A ", "M4B ", "M4P ", "isom", "iso2", "iso3", "iso4", "iso5", "iso6", "mp41", "mp42",
  ]);
  if (audioCompatibleBrands.has(majorBrand)) return true;
  for (let offset = 16; offset + 4 <= bytes.length; offset += 4) {
    if (audioCompatibleBrands.has(String.fromCharCode(...bytes.subarray(offset, offset + 4)))) return true;
  }
  return false;
}

function detectFormat(bytes: Uint8Array): AudioFormat | null {
  if (isMp3(bytes)) return "mp3";
  if (isWave(bytes)) return "wav";
  if (isM4a(bytes)) return "m4a";
  return null;
}

/** Verifies the extension, declared MIME and file header before media decoding. */
export function validateAudioFileHeader(
  metadata: FileMetadata,
  header: Uint8Array,
): AudioFormat {
  if (!Number.isSafeInteger(metadata.size) || metadata.size <= 0) {
    fail("File audio đang rỗng hoặc có dung lượng không hợp lệ.", "invalid-file");
  }
  if (metadata.size > MAX_AUDIO_BYTES) {
    fail("File audio vượt giới hạn 25 MiB.", "file-too-large");
  }

  const extension = metadata.name.trim().toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const expectedFormat = extension ? formatsByExtension[extension] : undefined;
  if (!expectedFormat) {
    fail("Chỉ hỗ trợ file MP3, WAV hoặc M4A.", "unsupported-format");
  }

  const mimeType = metadata.type.trim().toLowerCase();
  if (mimeType && !acceptedMimeTypes[expectedFormat].includes(mimeType)) {
    fail("Định dạng MIME của file không phải audio MP3, WAV hoặc M4A.", "unsupported-mime");
  }

  let detectedFormat = detectFormat(header);
  const frameOffset = id3FrameOffset(header);
  if (!detectedFormat && expectedFormat === "mp3" && frameOffset !== null && frameOffset + 4 <= metadata.size) {
    // Large ID3 artwork can push the MPEG frame outside the small header read.
    // validateAudioFile reads just the four frame bytes at this declared offset.
    detectedFormat = "mp3";
  }
  if (!detectedFormat) {
    fail("Nội dung file không phải audio hợp lệ hoặc trình duyệt không nhận dạng được định dạng.", "invalid-file");
  }
  if (detectedFormat !== expectedFormat) {
    fail("Phần mở rộng file không khớp với nội dung audio.", "invalid-file");
  }
  if (expectedFormat === "mp3" && frameOffset !== null && frameOffset + 4 > metadata.size) {
    fail("File MP3 bị cắt trước khi bắt đầu phần âm thanh.", "invalid-file");
  }
  return detectedFormat;
}

async function validateId3Frame(file: File, header: Uint8Array) {
  const frameOffset = id3FrameOffset(header);
  if (frameOffset === null) return;
  if (frameOffset + 4 <= header.length) {
    if (!mpegFrameAt(header, frameOffset)) {
      fail("Không tìm thấy khung âm thanh MP3 sau thẻ ID3.", "invalid-file");
    }
    return;
  }

  // Skip an arbitrarily large attached-picture tag without loading it into RAM.
  const frameHeader = new Uint8Array(await file.slice(frameOffset, frameOffset + 4).arrayBuffer());
  if (frameHeader.length !== 4 || !mpegFrameAt(frameHeader, 0)) {
    fail("Không tìm thấy khung âm thanh MP3 sau thẻ ID3.", "invalid-file");
  }
}

function readAudioDuration(file: File) {
  return new Promise<number>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = "metadata";
    let settled = false;
    const timeout = setTimeout(() => {
      finish(() => reject(new AudioFileValidationError(
        "Không đọc được thời lượng audio. Hãy thử lại hoặc xuất file sang MP3, WAV hay M4A.",
        "metadata-timeout",
      )));
    }, METADATA_TIMEOUT_MS);

    function cleanup() {
      clearTimeout(timeout);
      audio.removeEventListener("loadedmetadata", onLoaded);
      audio.removeEventListener("error", onError);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(objectUrl);
    }

    function finish(action: () => void) {
      if (settled) return;
      settled = true;
      try {
        cleanup();
      } finally {
        action();
      }
    }

    function onLoaded() {
      const duration = audio.duration;
      if (!Number.isFinite(duration) || duration <= 0) {
        finish(() => reject(new AudioFileValidationError(
          "Không đọc được thời lượng audio trong file này.",
          "invalid-duration",
        )));
        return;
      }
      if (duration > MAX_AUDIO_DURATION_SECONDS) {
        finish(() => reject(new AudioFileValidationError(
          "Audio dài quá 10 phút. Hãy rút ngắn file rồi thử lại.",
          "duration-too-long",
        )));
        return;
      }
      finish(() => resolve(duration));
    }

    function onError() {
      finish(() => reject(new AudioFileValidationError(
        "Trình duyệt không giải mã được audio này. Hãy kiểm tra file hoặc xuất sang MP3, WAV hay M4A.",
        "decode-failed",
      )));
    }

    audio.addEventListener("loadedmetadata", onLoaded);
    audio.addEventListener("error", onError);
    try {
      audio.src = objectUrl;
      audio.load();
    } catch {
      finish(() => reject(new AudioFileValidationError(
        "Không thể mở file audio trong trình duyệt.",
        "decode-failed",
      )));
    }
  });
}

/** Validates a browser file and decodes it to confirm its actual media duration. */
export async function validateAudioFile(file: File): Promise<{ format: AudioFormat; duration: number }> {
  const header = new Uint8Array(await file.slice(0, Math.min(file.size, MAX_HEADER_BYTES)).arrayBuffer());
  const format = validateAudioFileHeader(file, header);
  if (format === "mp3") await validateId3Frame(file, header);
  const duration = await readAudioDuration(file);
  return { format, duration };
}
