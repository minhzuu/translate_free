import { parseProjectBackup } from "@/lib/project-backup";
import { addUpload, loadUploads } from "@/lib/upload-storage";
import { loadTranscription, removeTranscription, saveTranscription } from "@/lib/transcription-storage";

/** Restore only a new project; transcript locks also protect work in another tab. */
export async function restoreProject(text: string) {
  const backup = parseProjectBackup(text);
  const { upload, checkpoint } = backup;
  if (!navigator.locks) throw new Error("Khôi phục cần trình duyệt hỗ trợ Web Locks qua HTTPS hoặc localhost.");
  await navigator.locks.request(`transcription:${upload.publicId}`, { ifAvailable: true }, async lock => {
    if (!lock) throw new Error("Project đang được xử lý ở tab khác. Hãy chờ rồi thử lại.");
    const existing = (await loadUploads()).some(record => record.publicId === upload.publicId);
    const oldCheckpoint = await loadTranscription(upload.publicId);
    const canResumeImport = oldCheckpoint && checkpoint && JSON.stringify(oldCheckpoint) === JSON.stringify(checkpoint);
    if (existing || (oldCheckpoint && !canResumeImport)) throw new Error("Project này đã có dữ liệu trong trình duyệt. Bản hiện tại được giữ nguyên; hãy mở project hoặc khôi phục ở trình duyệt khác.");
    const wroteCheckpoint = Boolean(checkpoint && !oldCheckpoint);
    if (checkpoint && !oldCheckpoint) await saveTranscription(checkpoint);
    try {
      await addUpload(upload);
    } catch {
      // Cross-database writes cannot be atomic. Remove only our newly written checkpoint.
      if (wroteCheckpoint) {
        try { await removeTranscription(upload.publicId); }
        catch { throw new Error("Khôi phục chưa hoàn tất và chưa dọn được checkpoint. Giữ bản sao lưu, kiểm tra lưu trữ và tải lại trang."); }
      }
      throw new Error("Không thể lưu project. Dữ liệu đang có được giữ nguyên; kiểm tra dung lượng trình duyệt rồi thử lại.");
    }
  });
  return upload;
}
