const DB_NAME = 'shop-ledger';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const STATE_KEY = 'state';

const open = () =>
  new Promise((ok, no) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(STORE_NAME)) {
        r.result.createObjectStore(STORE_NAME);
      }
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

let dbp;

async function getDb() {
  if (!dbp) {
    dbp = open().catch((err) => {
      dbp = null;
      throw err;
    });
  }
  return dbp;
}

export async function tx(fn) {
  const db = await getDb();
  return new Promise((ok, no) => {
    const t = db.transaction(STORE_NAME, 'readwrite');
    const kv = t.objectStore(STORE_NAME);
    let out;
    let err;

    const g = kv.get(STATE_KEY);
    g.onsuccess = () => {
      try {
        out = fn(g.result, kv);
      } catch (e) {
        err = e;
        t.abort();
      }
    };
    g.onerror = () => {
      err = g.error;
      t.abort();
    };

    t.oncomplete = () => ok(out);
    t.onabort = () => no(err || t.error);
    t.onerror = () => no(err || t.error);
  });
}

export async function getKey(key) {
  const db = await getDb();
  return new Promise((ok, no) => {
    const t = db.transaction(STORE_NAME, 'readonly');
    const kv = t.objectStore(STORE_NAME);
    const g = kv.get(key);
    g.onsuccess = () => ok(g.result);
    g.onerror = () => no(g.error);
  });
}

export async function exportStateBackup() {
  const state = await tx((cur) => cur ?? null);
  const payload = {
    app: DB_NAME,
    exportedAt: new Date().toISOString(),
    state,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `shop-ledger-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importStateBackup(file) {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const nextState =
    parsed && typeof parsed === 'object' && 'state' in parsed
      ? parsed.state
      : parsed;

  await tx((_, kv) => {
    kv.put(nextState, STATE_KEY);
    return nextState;
  });
  return nextState;
}