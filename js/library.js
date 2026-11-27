// "Mein Buch": Speicherung aller Seiten in IndexedDB (bleibt auf dem Gerät).
// Seite = { id, title, created, updated, source, pattern, paint, done, thumb, photo (Blob) }

const DB_NAME = 'pixelbuch';
const STORE = 'pages';
let dbPromise = null;

function openDB() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    Promise.resolve(fn(store)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Speichern abgebrochen'));
  }));
}

function reqP(req) {
  return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
}

export async function allPages() {
  const pages = await tx('readonly', s => reqP(s.getAll()));
  return (pages || []).sort((a, b) => a.created - b.created);
}

export function getPage(id) { return tx('readonly', s => reqP(s.get(id))); }

export function savePage(page) {
  page.updated = Date.now();
  return tx('readwrite', s => reqP(s.put(page)));
}

export function deletePage(id) { return tx('readwrite', s => reqP(s.delete(id))); }

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** Browser bitten, die Daten nicht automatisch zu löschen. */
export async function askPersistent() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (e) { /* nicht unterstützt */ }
  return false;
}

// ---------- Backup ----------

function blobToDataURL(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

async function dataURLToBlob(url) {
  const res = await fetch(url);
  return res.blob();
}

/** Ganzes Buch als JSON-Datei (Fotos eingebettet). */
export async function exportBook() {
  const pages = await allPages();
  const out = [];
  for (const p of pages) {
    const copy = { ...p };
    if (p.photo instanceof Blob) copy.photo = await blobToDataURL(p.photo);
    out.push(copy);
  }
  const json = JSON.stringify({ app: 'pixelbuch', version: 1, exported: new Date().toISOString(), pages: out });
  return new Blob([json], { type: 'application/json' });
}

/** Backup einlesen. Seiten mit gleicher id werden überschrieben, alle anderen bleiben. */
export async function importBook(file) {
  const data = JSON.parse(await file.text());
  if (!data || data.app !== 'pixelbuch' || !Array.isArray(data.pages)) throw new Error('Das ist keine Pixelbuch-Sicherung.');
  let n = 0;
  for (const p of data.pages) {
    if (!p.id || !p.pattern) continue;
    if (typeof p.photo === 'string' && p.photo.startsWith('data:')) p.photo = await dataURLToBlob(p.photo);
    await tx('readwrite', s => reqP(s.put(p)));
    n++;
  }
  return n;
}
