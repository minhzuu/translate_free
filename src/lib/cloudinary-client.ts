import type { SignedAudioUpload, VerifiedAudioUpload, AudioPlayback } from "@/types/cloudinary";
import type { UploadRecord } from "@/types/upload";

export class UploadRequestError extends Error {
  constructor(message: string, public readonly code: string, public readonly status: number, public readonly retryAfterSeconds?: number) {
    super(message);
  }
}

export async function cloudinaryApi<T>(path: string, input: unknown, method = "POST"): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/cloudinary/${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      cache: "no-store",
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new UploadRequestError("Không thể kết nối. Kết quả có thể chưa hoàn tất; hãy kiểm tra lại trước khi tải file mới.", "NETWORK_ERROR", 0);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const delay = Number(response.headers.get("retry-after"));
    throw new UploadRequestError(body?.error?.message ?? "Không thể xử lý yêu cầu. Vui lòng thử lại.", body?.error?.code ?? "REQUEST_FAILED", response.status,
      Number.isFinite(delay) && delay > 0 ? Math.min(86_400, Math.ceil(delay)) : undefined);
  }
  if (body === null) throw new UploadRequestError("Phản hồi không hợp lệ. Vui lòng kiểm tra lại.", "INVALID_RESPONSE", 502);
  return body as T;
}

export const assetAccess = (record: UploadRecord) => ({ publicId: record.publicId, ownerToken: record.ownerToken });
export const signAudioUpload = (file: File, duration: number) => cloudinaryApi<SignedAudioUpload>("sign", { name: file.name, size: file.size, type: file.type, duration });
export const verifyAudio = (record: UploadRecord) => cloudinaryApi<VerifiedAudioUpload>("verify", assetAccess(record));
export const refreshAudioPlayback = (record: UploadRecord) => cloudinaryApi<AudioPlayback>("playback", assetAccess(record));
export const deleteAudio = (record: UploadRecord) => cloudinaryApi<{ deleted: true }>("asset", assetAccess(record), "DELETE");

/** Upload bytes directly to Cloudinary; the website server only receives metadata. */
export function uploadAudioDirect(file: File, grant: SignedAudioUpload, onProgress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const body = new FormData();
    for (const [name, value] of Object.entries(grant.parameters)) body.append(name, value);
    body.append("file", file);
    xhr.open("POST", grant.uploadUrl);
    xhr.timeout = 180_000;
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(Math.min(100, Math.round(event.loaded / event.total * 100)));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new UploadRequestError("Cloudinary chưa nhận được audio hợp lệ. Hãy kiểm tra lại hoặc xóa bản ghi đang chờ.", "DIRECT_UPLOAD_FAILED", xhr.status));
    };
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(new UploadRequestError(
      "Upload bị gián đoạn. Bản ghi đã được giữ lại để kiểm tra và xử lý file còn trên Cloudinary.", "UPLOAD_INTERRUPTED", 0,
    ));
    xhr.send(body);
  });
}
