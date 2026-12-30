const DB_NAME = "ciclo_pwa_db";
const DB_VERSION = 1;

const STORES = {
  LOGS: "daily_logs",
  SETTINGS: "settings",
};

const VALID_FLOWS = new Set(["none", "spotting", "light", "medium", "heavy"]);

export const DEFAULT_SETTINGS = {
  id: "preferences",
  defaultCycleLength: 28,
  defaultPeriodLength: 5,
  lutealPhaseLength: 14,
  theme: "system",
};

let dbPromise = null;

/**
 * Abre (o reutiliza) la conexión a IndexedDB.
 */
export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains(STORES.LOGS)) {
        db.createObjectStore(STORES.LOGS, { keyPath: "date" });
      }

      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });

  return dbPromise;
}

/**
 * Valida formato estricto YYYY-MM-DD para evitar errores de zona horaria.
 */
function assertValidDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`Fecha inválida: "${date}". Debe usar formato YYYY-MM-DD.`);
  }
}

/**
 * Normaliza un registro diario antes de guardarlo en IndexedDB.
 */
function normalizeLog(input) {
  assertValidDate(input?.date);

  const flow = VALID_FLOWS.has(input.flow) ? input.flow : "none";
  const symptoms = Array.isArray(input.symptoms)
    ? [...new Set(input.symptoms.filter((s) => typeof s === "string" && s.trim()))]
    : [];

  return {
    date: input.date,
    flow,
    symptoms,
    mood: typeof input.mood === "string" && input.mood.trim() ? input.mood.trim() : null,
    note: typeof input.note === "string" ? input.note.trim() : "",
    extra: input.extra && typeof input.extra === "object" && !Array.isArray(input.extra)
      ? input.extra
      : {},
    updatedAt: input.updatedAt || new Date().toISOString(),
  };
}

// ==========================================
// CRUD: daily_logs
// ==========================================

export async function saveDailyLog(logInput) {
  const db = await openDB();
  const record = normalizeLog({ ...logInput, updatedAt: new Date().toISOString() });

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.LOGS, "readwrite");
    tx.objectStore(STORES.LOGS).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getDailyLog(date) {
  assertValidDate(date);
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.LOGS, "readonly");
    const req = tx.objectStore(STORES.LOGS).get(date);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllDailyLogs() {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.LOGS, "readonly");
    const req = tx.objectStore(STORES.LOGS).getAll();
    // Como la llave es "YYYY-MM-DD", getAll() ya devuelve los días en orden cronológico.
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getDailyLogsByRange(startDate, endDate) {
  assertValidDate(startDate);
  assertValidDate(endDate);
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.LOGS, "readonly");
    const range = IDBKeyRange.bound(startDate, endDate);
    const req = tx.objectStore(STORES.LOGS).getAll(range);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteDailyLog(date) {
  assertValidDate(date);
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.LOGS, "readwrite");
    tx.objectStore(STORES.LOGS).delete(date);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Inserta o actualiza múltiples registros en una sola transacción.
 * Puerta de entrada pensada para importadores externos (ej. P.C).
 */
export async function bulkUpsertLogs(logs) {
  if (!Array.isArray(logs)) {
    throw new Error("bulkUpsertLogs espera un arreglo de registros.");
  }

  const normalized = logs.map((item) => normalizeLog(item));
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.LOGS, "readwrite");
    const store = tx.objectStore(STORES.LOGS);

    for (const record of normalized) {
      store.put(record);
    }

    tx.oncomplete = () => resolve(normalized.length);
    tx.onerror = () => reject(tx.error);
  });
}

// ==========================================
// CRUD: settings
// ==========================================

export async function getSettings() {
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SETTINGS, "readonly");
    const req = tx.objectStore(STORES.SETTINGS).get("preferences");
    req.onsuccess = () => resolve({ ...DEFAULT_SETTINGS, ...(req.result || {}) });
    req.onerror = () => reject(req.error);
  });
}

export async function saveSettings(partialSettings) {
  const current = await getSettings();
  const updated = {
    ...current,
    ...partialSettings,
    id: "preferences",
  };

  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SETTINGS, "readwrite");
    tx.objectStore(STORES.SETTINGS).put(updated);
    tx.oncomplete = () => resolve(updated);
    tx.onerror = () => reject(tx.error);
  });
}

// ==========================================
// Respaldo y Restauración (JSON versionado)
// ==========================================

export async function exportBackup() {
  const [settings, daily_logs] = await Promise.all([
    getSettings(),
    getAllDailyLogs(),
  ]);

  return {
    app: "ciclo-pwa",
    schemaVersion: DB_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      settings,
      daily_logs,
    },
  };
}

export async function importBackup(backupData, { mode = "replace" } = {}) {
  if (!backupData || backupData.app !== "ciclo-pwa" || !backupData.data) {
    throw new Error("El archivo no es un respaldo válido de ciclo-pwa.");
  }

  const { daily_logs, settings } = backupData.data;

  if (!Array.isArray(daily_logs)) {
    throw new Error("El respaldo no contiene una lista válida de registros diarios.");
  }

  const normalizedLogs = daily_logs.map((item) => normalizeLog(item));
  const db = await openDB();

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORES.LOGS, STORES.SETTINGS], "readwrite");
    const logsStore = tx.objectStore(STORES.LOGS);
    const settingsStore = tx.objectStore(STORES.SETTINGS);

    if (mode === "replace") {
      logsStore.clear();
    }

    for (const record of normalizedLogs) {
      logsStore.put(record);
    }

    if (settings && typeof settings === "object") {
      settingsStore.put({ ...DEFAULT_SETTINGS, ...settings, id: "preferences" });
    }

    tx.oncomplete = () => resolve({ importedCount: normalizedLogs.length });
    tx.onerror = () => reject(tx.error);
  });
}
