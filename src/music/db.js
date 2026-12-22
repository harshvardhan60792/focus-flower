// Your own audio files, kept in this browser (IndexedDB). Nothing is uploaded.
const NAME = 'ff-music', STORE = 'files';
let dbp = null;
const open = () => (dbp ||= new Promise((res, rej) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => { dbp = null; rej(r.error); };
}));
async function run(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => res(req?.result);
    tx.onerror = tx.onabort = () => rej(tx.error);
  });
}
export const listFiles = () => run('readonly', (s) => s.getAll());
export const getFile = (id) => run('readonly', (s) => s.get(id));
export const putFile = (f) => run('readwrite', (s) => s.put(f));
export const deleteFile = (id) => run('readwrite', (s) => s.delete(id));
