/**
 * IndexedDB helper for persisting FileSystemDirectoryHandle per project key.
 * Studio-only module (excluded from standalone pure viewer HTML exports).
 */

const DB_NAME = 'diagramtool_folder_store';
const STORE_NAME = 'handles';
const DB_VERSION = 1;

export function getProjectKey(data) {
  const raw = data?.meta?.exportPrefix || data?.meta?.title || '';
  return String(raw).trim().toLowerCase().replace(/\s+/g, '-') || 'default';
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB 미지원'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB 열기 실패'));
  });
}

export async function saveFolderHandle(projectKey, handle, fileSnapshot = null) {
  if (!projectKey || !handle) return;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({
        key: projectKey,
        handle,
        folderName: handle.name || projectKey,
        fileSnapshot: fileSnapshot || null,
        updatedAt: Date.now()
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage failures silently
  }
}

export async function loadFolderHandle(projectKey) {
  if (!projectKey) return null;
  try {
    const db = await openDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(projectKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function deleteFolderHandle(projectKey) {
  if (!projectKey) return;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(projectKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
