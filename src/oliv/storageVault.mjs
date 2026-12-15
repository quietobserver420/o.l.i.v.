/**
 * Sovereign Dual-Tier Browser Storage Vault (`oliv_sovereign_vault`, schema v1).
 *
 * Zero-dependency IndexedDB wrapper with automatic `localStorage` (and bounded
 * in-memory fallback) for sovereign user state that must NEVER be evicted by
 * ephemeral Redis caches or committed to Git:
 *  - `preferences`    — UI, clock timezone, custom home coordinates, keep-awake
 *  - `oph_containers` — Stage 2 Ophis v12 saved `.oph` containers
 *  - `watches`        — user-defined cycle & telemetry watches
 *  - `waypoints`      — local client-side GPS field pins & bookmarks
 *  - `ledgers`        — personal prediction / backtest scorecards
 *
 * Pure browser ESM with zero Node builtins or `server/` imports.
 */

export const OLIV_VAULT_DB_NAME = 'oliv_sovereign_vault';
export const OLIV_VAULT_SCHEMA_VERSION = 1;
export const OLIV_VAULT_STORES = Object.freeze([
  'preferences',
  'oph_containers',
  'watches',
  'waypoints',
  'ledgers',
]);

const VALID_STORES = new Set(OLIV_VAULT_STORES);
const FALLBACK_STORAGE_PREFIX = 'oliv_sovereign_vault:v1:';
const VAULT_BACKUP_SCHEMA = 'oliv-sovereign-vault';
const VAULT_SYMBOL = Symbol.for('oliv.sovereignVault');

function assertValidStore(storeName) {
  if (!VALID_STORES.has(storeName)) {
    throw new Error(
      `Invalid O.L.I.V. vault store "${String(storeName)}". Expected one of: ${OLIV_VAULT_STORES.join(', ')}`,
    );
  }
}

function cloneRecord(value) {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      /* fall through to JSON clone */
    }
  }
  return JSON.parse(JSON.stringify(value));
}

function normalizeRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new TypeError('O.L.I.V. vault records must be plain objects');
  }
  const id = String(record.id ?? '').trim();
  if (!id) {
    throw new TypeError('O.L.I.V. vault record requires a non-empty string id');
  }
  return {
    ...cloneRecord(record),
    id,
    updatedAt: record.updatedAt || new Date().toISOString(),
  };
}

function createLocalStorageBackend(storage) {
  const memStores = new Map(OLIV_VAULT_STORES.map((s) => [s, new Map()]));

  const readStoreMap = (storeName) => {
    const key = `${FALLBACK_STORAGE_PREFIX}${storeName}`;
    if (storage) {
      try {
        const raw = storage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const map = new Map();
            for (const [k, v] of Object.entries(parsed)) {
              map.set(k, v);
            }
            memStores.set(storeName, map);
            return map;
          }
        }
      } catch {
        /* degrade cleanly to in-memory mirror */
      }
    }
    return memStores.get(storeName);
  };

  const writeStoreMap = (storeName, map) => {
    memStores.set(storeName, map);
    if (!storage) return;
    try {
      const obj = {};
      for (const [k, v] of map.entries()) {
        obj[k] = v;
      }
      storage.setItem(
        `${FALLBACK_STORAGE_PREFIX}${storeName}`,
        JSON.stringify(obj),
      );
    } catch {
      /* storage quota exceeded or private mode: keep in-memory copy */
    }
  };

  return {
    driver: storage ? 'localStorage' : 'memory',
    async get(storeName, id) {
      const map = readStoreMap(storeName);
      const hit = map.get(String(id));
      return hit === undefined ? null : cloneRecord(hit);
    },
    async put(storeName, record) {
      const normalized = normalizeRecord(record);
      const map = readStoreMap(storeName);
      map.set(normalized.id, normalized);
      writeStoreMap(storeName, map);
      return cloneRecord(normalized);
    },
    async delete(storeName, id) {
      const map = readStoreMap(storeName);
      const existed = map.delete(String(id));
      writeStoreMap(storeName, map);
      return existed;
    },
    async getAll(storeName) {
      const map = readStoreMap(storeName);
      return [...map.values()].map((item) => cloneRecord(item));
    },
    async clear(storeName) {
      const map = new Map();
      writeStoreMap(storeName, map);
    },
    close() {},
  };
}

function openIndexedDb(idbFactory, dbName, version) {
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = idbFactory.open(dbName, version);
    } catch (err) {
      reject(err);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const storeName of OLIV_VAULT_STORES) {
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, { keyPath: 'id' });
        }
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (db && typeof db === 'object') {
        db.onversionchange = () => {
          try {
            db.close?.();
          } catch {
            /* ignore close errors */
          }
        };
      }
      resolve(db);
    };
    request.onerror = () =>
      reject(request.error || new Error('IndexedDB open failed'));
    request.onblocked = () =>
      reject(new Error('IndexedDB open blocked by another tab'));
  });
}

function runIdbRequest(db, storeName, mode, op) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try {
      const req = op(store);
      req.onsuccess = () => {
        result = req.result;
      };
      req.onerror = () => reject(req.error || new Error('IndexedDB op failed'));
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () =>
      reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () =>
      reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Create a Sovereign Storage Vault instance backed by IndexedDB
 * (`oliv_sovereign_vault`, v1) with transparent `localStorage`/memory fallback.
 */
export function createSovereignVault({
  indexedDB: idbOverride,
  localStorage: storageOverride,
  dbName = OLIV_VAULT_DB_NAME,
  version = OLIV_VAULT_SCHEMA_VERSION,
} = {}) {
  const idbFactory =
    idbOverride !== undefined
      ? idbOverride
      : typeof globalThis.indexedDB !== 'undefined'
        ? globalThis.indexedDB
        : null;
  let storage = null;
  if (storageOverride !== undefined) {
    storage = storageOverride;
  } else {
    try {
      storage =
        typeof globalThis.localStorage !== 'undefined'
          ? globalThis.localStorage
          : null;
    } catch {
      storage = null;
    }
  }

  const fallback = createLocalStorageBackend(storage);
  let dbPromise = null;
  let activeDriver = idbFactory ? 'indexedDB' : fallback.driver;

  const resolveDb = async () => {
    if (!idbFactory) return null;
    if (!dbPromise) {
      dbPromise = openIndexedDb(idbFactory, dbName, version).catch(() => {
        activeDriver = fallback.driver;
        return null;
      });
    }
    const db = await dbPromise;
    if (!db) activeDriver = fallback.driver;
    return db;
  };

  const api = {
    dbName,
    schemaVersion: version,
    stores: OLIV_VAULT_STORES,

    get driver() {
      return activeDriver;
    },

    async ready() {
      await resolveDb();
      return activeDriver;
    },

    async get(storeName, id) {
      assertValidStore(storeName);
      if (id === undefined || id === null || id === '') return null;
      const db = await resolveDb();
      if (!db) return fallback.get(storeName, id);
      const hit = await runIdbRequest(db, storeName, 'readonly', (store) =>
        store.get(String(id)),
      );
      return hit === undefined ? null : cloneRecord(hit);
    },

    async put(storeName, record) {
      assertValidStore(storeName);
      const normalized = normalizeRecord(record);
      const db = await resolveDb();
      if (!db) return fallback.put(storeName, normalized);
      await runIdbRequest(db, storeName, 'readwrite', (store) =>
        store.put(normalized),
      );
      return cloneRecord(normalized);
    },

    async delete(storeName, id) {
      assertValidStore(storeName);
      if (id === undefined || id === null || id === '') return false;
      const db = await resolveDb();
      if (!db) return fallback.delete(storeName, id);
      await runIdbRequest(db, storeName, 'readwrite', (store) =>
        store.delete(String(id)),
      );
      return true;
    },

    async getAll(storeName) {
      assertValidStore(storeName);
      const db = await resolveDb();
      if (!db) return fallback.getAll(storeName);
      const rows = await runIdbRequest(db, storeName, 'readonly', (store) =>
        store.getAll(),
      );
      return Array.isArray(rows) ? rows.map((row) => cloneRecord(row)) : [];
    },

    async clear(storeName) {
      assertValidStore(storeName);
      const db = await resolveDb();
      if (!db) return fallback.clear(storeName);
      await runIdbRequest(db, storeName, 'readwrite', (store) => store.clear());
    },

    /** Convenience helpers for the `preferences` store. */
    async getPreference(id, defaultValue = null) {
      const record = await api.get('preferences', id);
      return record && 'value' in record ? record.value : defaultValue;
    },

    async setPreference(id, value) {
      return api.put('preferences', { id: String(id), value });
    },

    /**
     * Export the entire sovereign vault into a portable JSON-serializable
     * snapshot for 1-tap offline backup.
     */
    async exportBackup() {
      const stores = {};
      for (const storeName of OLIV_VAULT_STORES) {
        stores[storeName] = await api.getAll(storeName);
      }
      return {
        schema: VAULT_BACKUP_SCHEMA,
        version: OLIV_VAULT_SCHEMA_VERSION,
        dbName,
        exportedAt: new Date().toISOString(),
        stores,
      };
    },

    /**
     * Export serialized JSON string ready for `.json` file download.
     */
    async exportBackupJson() {
      const payload = await api.exportBackup();
      return `${JSON.stringify(payload, null, 2)}\n`;
    },

    /**
     * Import a validated `.json` backup payload (either parsed object or JSON
     * string) into the vault. Defaults to `merge: true` so existing entries not
     * present in the backup are preserved; pass `{ merge: false }` to replace.
     */
    async importBackup(input, { merge = true } = {}) {
      let parsed = input;
      if (typeof input === 'string') {
        try {
          parsed = JSON.parse(input);
        } catch {
          throw new SyntaxError('Invalid O.L.I.V. vault backup JSON');
        }
      }
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        parsed.schema !== VAULT_BACKUP_SCHEMA ||
        !parsed.stores ||
        typeof parsed.stores !== 'object'
      ) {
        throw new TypeError(
          'Unrecognized O.L.I.V. vault backup schema (expected oliv-sovereign-vault)',
        );
      }
      const counts = {};
      for (const storeName of OLIV_VAULT_STORES) {
        const items = parsed.stores[storeName];
        if (!merge) {
          await api.clear(storeName);
        }
        let imported = 0;
        if (Array.isArray(items)) {
          for (const item of items) {
            if (item && typeof item === 'object' && item.id) {
              await api.put(storeName, item);
              imported += 1;
            }
          }
        }
        counts[storeName] = imported;
      }
      return { ok: true, counts };
    },

    /**
     * Trigger a 1-tap browser `.json` download of the sovereign vault backup.
     */
    async downloadBackupFile(targetWindow = globalThis) {
      const json = await api.exportBackupJson();
      const doc = targetWindow?.document;
      const UrlCtor = targetWindow?.URL || globalThis.URL;
      const BlobCtor = targetWindow?.Blob || globalThis.Blob;
      if (!doc || !UrlCtor?.createObjectURL || !BlobCtor) {
        return { filename: 'oliv-vault-backup.json', json, downloaded: false };
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `oliv-sovereign-vault-${stamp}.json`;
      const blob = new BlobCtor([json], { type: 'application/json' });
      const href = UrlCtor.createObjectURL(blob);
      const anchor = doc.createElement('a');
      anchor.href = href;
      anchor.download = filename;
      anchor.rel = 'noopener';
      anchor.style.display = 'none';
      doc.body?.appendChild(anchor);
      anchor.click?.();
      anchor.remove?.();
      const revoke = () => UrlCtor.revokeObjectURL?.(href);
      if (typeof targetWindow.setTimeout === 'function') {
        targetWindow.setTimeout(revoke, 1000);
      } else {
        revoke();
      }
      return { filename, json, downloaded: true };
    },

    async close() {
      if (dbPromise) {
        const db = await dbPromise.catch(() => null);
        db?.close?.();
        dbPromise = null;
      }
      fallback.close();
    },

    async deleteDatabase({ timeoutMs = 2000 } = {}) {
      await api.close();
      for (const storeName of OLIV_VAULT_STORES) {
        await fallback.clear(storeName);
      }
      if (!idbFactory || typeof idbFactory.deleteDatabase !== 'function') {
        return { deleted: true, driver: fallback.driver };
      }
      return new Promise((resolve) => {
        let settled = false;
        const finish = (status) => {
          if (settled) return;
          settled = true;
          resolve({ deleted: status !== 'error', status, driver: 'indexedDB' });
        };
        const timer =
          typeof setTimeout === 'function'
            ? setTimeout(() => finish('timeout'), timeoutMs)
            : null;
        const done = (status) => {
          if (timer !== null && typeof clearTimeout === 'function') {
            clearTimeout(timer);
          }
          finish(status);
        };
        try {
          const req = idbFactory.deleteDatabase(dbName);
          req.onsuccess = () => done('success');
          req.onerror = () => done('error');
          req.onblocked = () => {
            void api.close().catch(() => {});
          };
        } catch {
          done('error');
        }
      });
    },
  };

  return api;
}

/**
 * Install the singleton Sovereign Vault on `targetWindow.olivVault` (and
 * `globalThis.olivVault` when running in the primary window).
 */
export function installSovereignVault(targetWindow = globalThis, options = {}) {
  if (!targetWindow) return null;
  if (targetWindow[VAULT_SYMBOL]) {
    return targetWindow[VAULT_SYMBOL];
  }
  const vault = createSovereignVault({
    indexedDB:
      options.indexedDB !== undefined
        ? options.indexedDB
        : targetWindow.indexedDB,
    localStorage:
      options.localStorage !== undefined
        ? options.localStorage
        : (() => {
            try {
              return targetWindow.localStorage;
            } catch {
              return null;
            }
          })(),
    dbName: options.dbName,
    version: options.version,
  });
  targetWindow[VAULT_SYMBOL] = vault;
  targetWindow.olivVault = vault;
  if (globalThis !== targetWindow) {
    globalThis.olivVault = vault;
  }
  return vault;
}
