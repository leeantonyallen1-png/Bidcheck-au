import type { CompanyProfile } from "./types";

const DB_NAME = "bidcheck-pending-pack";
const STORE = "pack";
const KEY = "current";

type StoredFile = {
  name: string;
  type: string;
  lastModified: number;
  bytes: ArrayBuffer;
};

type StoredPack = {
  profile: CompanyProfile;
  files: StoredFile[];
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB unavailable"));
  });
}

export async function savePendingPack(files: File[], profile: CompanyProfile): Promise<void> {
  if (typeof indexedDB === "undefined" || !files.length) return;
  const stored: StoredPack = {
    profile,
    files: await Promise.all(
      files.map(async (file) => ({
        name: file.name,
        type: file.type || "application/pdf",
        lastModified: file.lastModified,
        bytes: await file.arrayBuffer(),
      })),
    ),
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(stored, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not store the pending tender pack"));
  });
  db.close();
}

export async function loadPendingPack(): Promise<{ files: File[]; profile: CompanyProfile } | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openDb();
  const stored = await new Promise<StoredPack | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(KEY);
    request.onsuccess = () => resolve(request.result as StoredPack | undefined);
    request.onerror = () => reject(request.error ?? new Error("Could not read the pending tender pack"));
  });
  db.close();
  if (!stored?.files?.length) return null;
  return {
    profile: stored.profile,
    files: stored.files.map(
      (file) => new File([file.bytes], file.name, { type: file.type, lastModified: file.lastModified }),
    ),
  };
}

export async function clearPendingPack(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not clear the pending tender pack"));
  });
  db.close();
}
