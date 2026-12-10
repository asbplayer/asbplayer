export const shareTargetPath = 'share-target';
export const shareTargetField = 'files';
export const sharedFilesParam = 'shared-files';
export const sharedFilesError = 'error';

const storeName = 'shares';
const expirationMs = 24 * 60 * 60 * 1000;

interface SharedFiles {
    id: string;
    files: File[];
    expiresAt: number;
}

function transact<T>(operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        const open = indexedDB.open('asbplayer-shared-files', 1);
        open.onupgradeneeded = () => {
            const store = open.result.createObjectStore(storeName, { keyPath: 'id' });
            store.createIndex('expiresAt', 'expiresAt');
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const db = open.result;
            try {
                const transaction = db.transaction(storeName, 'readwrite');
                const request = operation(transaction.objectStore(storeName));
                transaction.oncomplete = () => resolve(request.result);
                transaction.onabort = () => reject(transaction.error);
            } catch (error) {
                reject(error);
            } finally {
                db.close();
            }
        };
    });
}

export async function stageSharedFiles(files: File[]): Promise<string> {
    const now = Date.now();
    const share: SharedFiles = { id: crypto.randomUUID(), files, expiresAt: now + expirationMs };
    await transact((store) => {
        const expired = store.index('expiresAt').openKeyCursor(IDBKeyRange.upperBound(now));
        expired.onsuccess = () => {
            const cursor = expired.result;
            if (cursor) {
                store.delete(cursor.primaryKey);
                cursor.continue();
            }
        };
        return store.add(share);
    });
    return share.id;
}

export async function takeSharedFiles(id: string): Promise<File[] | undefined> {
    // Claim the share in one transaction so reopening the URL cannot import it twice.
    const share = await transact<SharedFiles | undefined>((store) => {
        const request = store.get(id);
        request.onsuccess = () => {
            if (request.result) store.delete(id);
        };
        return request;
    });
    return share && share.expiresAt > Date.now() ? share.files : undefined;
}
