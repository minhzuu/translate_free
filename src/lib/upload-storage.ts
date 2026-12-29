import type { UploadRecord } from "@/types/upload";
import { MAX_AUDIO_BYTES, MAX_AUDIO_DURATION_SECONDS } from "@/lib/limits";

const DATABASE_NAME = "translate-free-upload-recovery";
const DATABASE_VERSION = 1;
const STORE_NAME = "uploads";

let databasePromise: Promise<IDBDatabase> | undefined;

function validateRecordBase(record: UploadRecord) {
  if (
    !record
    || typeof record !== "object"
    || typeof record.publicId !== "string"
    || !/^audio-translator\/[a-f0-9-]{36}$/i.test(record.publicId)
    || record.id !== record.publicId
    || typeof record.ownerToken !== "string"
    || record.ownerToken.length < 16
    || record.ownerToken.length > 4_096
    || typeof record.name !== "string"
    || record.name.length < 1
    || record.name.length > 255
    || !Number.isFinite(Date.parse(record.createdAt))
    || typeof record.uploadExpiresAt !== "string"
    || !Number.isFinite(Date.parse(record.uploadExpiresAt))
    || !["pending", "uploaded", "cleanup-needed"].includes(record.status)
  ) {
    throw new Error("Thông tin khôi phục upload không hợp lệ.");
  }
}

function isValidAsset(asset: UploadRecord["asset"], publicId: string) {
  return !!asset
    && typeof asset === "object"
    && asset.publicId === publicId
    && typeof asset.assetId === "string"
    && asset.assetId.length > 0
    && asset.assetId.length <= 255
    && Number.isSafeInteger(asset.version)
    && asset.version > 0
    && asset.resourceType === "video"
    && ["mp3", "wav", "m4a"].includes(asset.format)
    && Number.isFinite(asset.duration)
    && asset.duration > 0
    && asset.duration <= MAX_AUDIO_DURATION_SECONDS
    && Number.isSafeInteger(asset.bytes)
    && asset.bytes > 0
    && asset.bytes <= MAX_AUDIO_BYTES
    && asset.deliveryType === "authenticated";
}

function openDatabase() {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("Trình duyệt này không hỗ trợ lưu thông tin khôi phục upload."));
  }
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve, reject) => {
    let wasBlocked = false;
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      if (wasBlocked) {
        database.close();
        return;
      }
      database.onclose = () => { databasePromise = undefined; };
      database.onversionchange = () => {
        database.close();
        databasePromise = undefined;
      };
      resolve(database);
    };
    request.onerror = () => {
      databasePromise = undefined;
      reject(new Error("Không thể mở lưu trữ upload trong trình duyệt."));
    };
    request.onblocked = () => {
      wasBlocked = true;
      databasePromise = undefined;
      reject(new Error("Đang có tab khác sử dụng lưu trữ upload. Hãy đóng tab cũ rồi thử lại."));
    };
  });
  return databasePromise;
}

function runTransaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
) {
  return openDatabase().then(database => new Promise<T>((resolve, reject) => {
    let value: T;
    const transaction = database.transaction(STORE_NAME, mode);
    const request = operation(transaction.objectStore(STORE_NAME));
    request.onsuccess = () => { value = request.result; };
    request.onerror = () => { reject(new Error("Không thể cập nhật lưu trữ upload.")); };
    transaction.oncomplete = () => resolve(value);
    transaction.onerror = () => reject(new Error("Không thể cập nhật lưu trữ upload."));
    transaction.onabort = () => reject(new Error("Trình duyệt đã hủy thao tác lưu upload."));
  })).catch(error => {
    if (error instanceof Error && ["Không thể", "Trình duyệt", "Đang có tab"].some(prefix => error.message.startsWith(prefix))) {
      throw error;
    }
    throw new Error("Không thể truy cập thông tin khôi phục upload.");
  });
}

/** Loads browser-local upload ownership and recovery records. */
export async function loadUploads(): Promise<UploadRecord[]> {
  const records = await runTransaction("readonly", store => store.getAll()) as UploadRecord[];
  const safeRecords = records.map(record => {
    validateRecordBase(record);
    if ((record.status === "uploaded" && !isValidAsset(record.asset, record.publicId))
      || (record.asset !== undefined && !isValidAsset(record.asset, record.publicId))) {
      return { ...record, status: "cleanup-needed" as const, asset: undefined };
    }
    return record;
  });
  return safeRecords.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

/** Persist the capability before uploading so a refresh cannot orphan the asset. */
export async function saveUpload(record: UploadRecord): Promise<void> {
  validateRecordBase(record);
  if ((record.status === "uploaded" && !isValidAsset(record.asset, record.publicId))
    || (record.asset !== undefined && !isValidAsset(record.asset, record.publicId))) {
    throw new Error("Thông tin audio đã xác minh không hợp lệ.");
  }
  await runTransaction("readwrite", store => store.put(record));
}

/** Restore without overwriting an existing project's ownership or metadata. */
export async function addUpload(record: UploadRecord): Promise<void> {
  validateRecordBase(record);
  if ((record.status === "uploaded" && !isValidAsset(record.asset, record.publicId))
    || (record.asset !== undefined && !isValidAsset(record.asset, record.publicId))) {
    throw new Error("Thông tin audio đã xác minh không hợp lệ.");
  }
  await runTransaction("readwrite", store => store.add(record));
}

/** Only remove a local owner record after Cloudinary confirms deletion. */
export async function removeUpload(publicId: string): Promise<void> {
  if (!/^audio-translator\/[a-f0-9-]{36}$/i.test(publicId)) {
    throw new Error("Mã upload không hợp lệ.");
  }
  await runTransaction("readwrite", store => store.delete(publicId));
}
