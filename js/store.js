// IndexedDB storage.
//
// This is his history. If the shape ever has to change, raise DB_VERSION and
// add a step in onupgradeneeded. Never delete or rename an existing store.
const DB_NAME = 'pressup-counter';
const DB_VERSION = 1;

let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      if (e.oldVersion < 1) {
        db.createObjectStore('sessions', { keyPath: 'id' });
        db.createObjectStore('settings');
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { opening = null; };
      db.onversionchange = () => { db.close(); opening = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  }).catch((err) => { opening = null; throw err; });
  return opening;
}

async function attempt(store, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Storage failed'));
  });
}

// One at a time and in order, so an older count can never overwrite a newer one.
// iOS can drop the database connection in the background: reopen and retry once.
let queue = Promise.resolve();
function run(store, mode, work) {
  const result = queue.then(() =>
    attempt(store, mode, work).catch(() => {
      opening = null;
      return attempt(store, mode, work);
    }));
  queue = result.catch(() => {});
  return result;
}

export const allSessions = () => run('sessions', 'readonly', (s) => s.getAll());
export const deleteSession = (id) => run('sessions', 'readwrite', (s) => s.delete(id));
export const getSetting = (key) => run('settings', 'readonly', (s) => s.get(key));
export const setSetting = (key, value) => run('settings', 'readwrite', (s) => s.put(value, key));

export function saveSession(session) {
  const copy = { ...session };
  return run('sessions', 'readwrite', (s) => s.put(copy));
}

export function saveSessions(sessions) {
  return run('sessions', 'readwrite', (s) => { sessions.forEach((x) => s.put(x)); });
}
