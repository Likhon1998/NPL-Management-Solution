/**
 * Centralized LocalStorage "database" for the frontend-only prototype.
 * Every collection is persisted under a versioned LocalStorage key..
 *
 * Guarantees
 *  - seed once: only collections whose key is absent are seeded, so a refresh never duplicates records;
 *  - every change is persisted immediately and survives a refresh;
 *  - corrupted / hand-edited LocalStorage is detected at start-up and repaired (see initializeDatabase);
 *  - import is validated first and applied atomically (rolled back if a write fails).
 */
import type { BaseEntity, CollectionMap, CollectionName, Loan } from '../types';
import { COLLECTION_NAMES } from '../data/collections';
import { buildSeedData } from '../data/seed';
import { runIntegrityChecks, type IntegrityReport } from './integrity';
import { clearWorkflowTrail } from './workflowTrail';
import { todayISO } from '../utils/format';
import { assignSubProduct } from '../utils/subProduct';

/** Key namespace version (kept so existing keys stay recognisable). */
export const DB_VERSION = 1;
/** Data-shape version. Bump when seed/record structure changes – older local data is migrated by a clean re-seed. */
export const SCHEMA_VERSION = 27;
export const STORAGE_PREFIX = `ncc_lrs_v${DB_VERSION}_`;
const META_KEY = `${STORAGE_PREFIX}meta`;
const REPORT_KEY = `${STORAGE_PREFIX}startup_report`;
export const SESSION_KEY = `${STORAGE_PREFIX}current_session`;
export const UI_PREFS_KEY = `${STORAGE_PREFIX}ui_prefs`;
/** Key that stores the date (YYYY-MM-DD) of the last DPD / balance sync. */
export const DPD_SYNC_KEY = `${STORAGE_PREFIX}dpd_synced_on`;

export const storageKey = (c: CollectionName) => `${STORAGE_PREFIX}${c}`;

/** Collections whose loss would break relationships – a corrupt one triggers a full clean re-seed. */
const CORE_COLLECTIONS: ReadonlySet<CollectionName> = new Set<CollectionName>([
  'regions', 'branches', 'roles', 'users', 'rms', 'customers', 'loans',
]);

const cache = new Map<CollectionName, unknown[]>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version += 1;
  listeners.forEach((l) => l());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getVersion(): number {
  return version;
}

function readRaw(c: CollectionName): unknown[] {
  try {
    const raw = localStorage.getItem(storageKey(c));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Return every record in a collection (stable reference until it changes). */
export function getAll<K extends CollectionName>(collection: K): CollectionMap[K][] {
  if (!cache.has(collection)) cache.set(collection, readRaw(collection));
  return cache.get(collection) as CollectionMap[K][];
}

let lastWriteError: string | null = null;
export const getLastWriteError = () => lastWriteError;

export function setAll<K extends CollectionName>(collection: K, items: CollectionMap[K][]): void {
  cache.set(collection, items);
  try {
    localStorage.setItem(storageKey(collection), JSON.stringify(items));
    lastWriteError = null;
  } catch (err) {
    lastWriteError = `LocalStorage write failed for "${collection}" (storage may be full): ${err instanceof Error ? err.message : String(err)}`;
    console.error(lastWriteError);
  }
  emit();
}

/** getItem – fetch one record by ID */
export function getItem<K extends CollectionName>(collection: K, id: string): CollectionMap[K] | undefined {
  return getAll(collection).find((r) => r.id === id);
}

/** setItem – insert or replace (upsert) a full record */
export function setItem<K extends CollectionName>(collection: K, item: CollectionMap[K]): CollectionMap[K] {
  const all = getAll(collection);
  const idx = all.findIndex((r) => r.id === item.id);
  // New records go first so every table shows the latest entry on page 1.
  const next = idx >= 0 ? all.map((r, i) => (i === idx ? item : r)) : [item, ...all];
  setAll(collection, next);
  return item;
}

/** updateItem – shallow-merge a patch into an existing record */
export function updateItem<K extends CollectionName>(
  collection: K,
  id: string,
  patch: Partial<CollectionMap[K]>,
): CollectionMap[K] | undefined {
  const existing = getItem(collection, id);
  if (!existing) return undefined;
  const updated = { ...existing, ...patch, id: existing.id, updatedAt: new Date().toISOString() } as CollectionMap[K];
  return setItem(collection, updated);
}

/** deleteItem – remove a record by ID */
export function deleteItem<K extends CollectionName>(collection: K, id: string): boolean {
  const all = getAll(collection);
  if (!all.some((r) => r.id === id)) return false;
  setAll(
    collection,
    all.filter((r) => r.id !== id),
  );
  return true;
}

/** Append many records in a single write. */
export function appendMany<K extends CollectionName>(collection: K, items: CollectionMap[K][]): void {
  if (!items.length) return;
  setAll(collection, [...getAll(collection), ...items]);
}

/* ------------------------------------------------------------------ */
/* Validation, start-up recovery                                        */
/* ------------------------------------------------------------------ */

/** A stored collection is valid when it is a JSON array of objects that each carry a unique string id. */
function validateRecords(data: unknown): string | null {
  if (!Array.isArray(data)) return 'not an array';
  const seen = new Set<string>();
  for (let i = 0; i < data.length; i++) {
    const r = data[i];
    if (!r || typeof r !== 'object' || Array.isArray(r)) return `record #${i + 1} is not an object`;
    const id = (r as { id?: unknown }).id;
    if (typeof id !== 'string' || !id) return `record #${i + 1} has no id`;
    if (seen.has(id)) return `duplicate id ${id}`;
    seen.add(id);
  }
  return null;
}

/** Returns null when the raw string is a healthy collection, otherwise a human readable reason. */
function inspectRaw(raw: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return 'invalid JSON';
  }
  return validateRecords(parsed);
}

export interface StartupReport {
  at: string;
  action: 'fresh-seed' | 'ok' | 'schema-migrated' | 'repaired' | 'reset';
  details: string[];
  seeded: CollectionName[];
}

function readMeta(): { version?: number; schemaVersion?: number; seededAt?: string } | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return null;
    const m = JSON.parse(raw);
    return m && typeof m === 'object' ? m : null;
  } catch {
    return null;
  }
}

/** Current-prefix keys plus known legacy prefixes (e.g. ncc_demo_v1_ before the rename). */
const LEGACY_PREFIXES = ['ncc_demo_v1_', 'ncc_demo_v2_', 'ncc_samd_v1_', 'ncc_samd_v2_', 'ncc_lrs_v1_', 'ncc_lrs_v2_'] as const;

function keysWithPrefix(prefix: string): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(prefix)) keys.push(k);
  }
  return keys;
}

function sampleKeys(): string[] {
  return keysWithPrefix(STORAGE_PREFIX);
}

/** Drop old LocalStorage namespaces that no longer match STORAGE_PREFIX (frees quota after renames). */
function wipeLegacyNamespaces() {
  const keep = new Set([UI_PREFS_KEY, 'lrs.bank']);
  for (const prefix of LEGACY_PREFIXES) {
    if (prefix === STORAGE_PREFIX) continue;
    for (const k of keysWithPrefix(prefix)) {
      if (!keep.has(k)) localStorage.removeItem(k);
    }
  }
}

/** Remove every sample-data key (user interface preferences are kept). */
function wipeSampleKeys() {
  sampleKeys()
    .filter((k) => k !== UI_PREFS_KEY)
    .forEach((k) => localStorage.removeItem(k));
  cache.clear();
}

function isQuotaError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === 'QuotaExceededError' || err.code === 22
    : /quota/i.test(String(err));
}

let lastReport: StartupReport | null = null;

/** The most recent start-up event worth showing (seed, migration, repair or reset); falls back to this session's check. */
export function getStartupReport(): StartupReport | null {
  try {
    const raw = localStorage.getItem(REPORT_KEY);
    if (raw) return JSON.parse(raw) as StartupReport;
  } catch {
    /* fall through */
  }
  return lastReport;
}

/** Fill missing CBS sub-product names on stored loans without changing the schema version. */
function backfillLoanSubProducts() {
  const raw = localStorage.getItem(storageKey('loans'));
  if (!raw) return;
  try {
    const loans = JSON.parse(raw) as Loan[];
    if (!Array.isArray(loans)) return;
    let changed = false;
    const next = loans.map((loan) => {
      if (!loan || typeof loan !== 'object' || String(loan.subProduct ?? '').trim()) return loan;
      changed = true;
      return {
        ...loan,
        subProduct: assignSubProduct(String(loan.product ?? ''), String(loan.accountNo || loan.id || '')),
        subProductSource: loan.subProductSource ?? 'CBS catalogue',
      };
    });
    if (!changed) return;
    localStorage.setItem(storageKey('loans'), JSON.stringify(next));
    cache.delete('loans');
  } catch {
    /* leave damaged loan data for the existing health check */
  }
}

function seedMissing(): CollectionName[] {
  const missing = COLLECTION_NAMES.filter((c) => localStorage.getItem(storageKey(c)) === null);
  if (!missing.length) return [];
  const seed = buildSeedData();
  for (const c of missing) {
    const data = (seed[c] ?? []) as BaseEntity[];
    try {
      localStorage.setItem(storageKey(c), JSON.stringify(data));
    } catch (err) {
      lastWriteError = `Seeding "${c}" failed (storage may be full).`;
      console.error('Seed failed for', c, err);
    }
  }
  // freshly seeded loans are already calculated as of today
  if (missing.includes('loans')) localStorage.setItem(DPD_SYNC_KEY, todayISO());
  return missing;
}

/**
 * initializeDatabase – seeds ONLY collections that do not already exist in LocalStorage, after checking health:
 *  1. data written by an older schema is discarded and re-seeded (migration);
 *  2. a corrupted core collection (invalid JSON / wrong shape / duplicate ids) triggers a clean full reset;
 *  3. a corrupted non-core collection (logs, reminders, …) is removed and re-seeded on its own.
 * The outcome is stored as a start-up report that the Data Management screen shows.
 */
export function initializeDatabase(): StartupReport {
  // Always drop renamed/legacy namespaces first so quota is not wasted on dead keys.
  wipeLegacyNamespaces();

  const details: string[] = [];
  let action: StartupReport['action'] = 'ok';
  const hadData = COLLECTION_NAMES.some((c) => localStorage.getItem(storageKey(c)) !== null);
  const meta = readMeta();

  if (hadData && meta?.schemaVersion !== SCHEMA_VERSION) {
    details.push(
      meta ? `Stored data schema ${meta.schemaVersion ? `v${meta.schemaVersion}` : 'v1 (legacy)'} is older than v${SCHEMA_VERSION}; re-seeded with the current sample database.` : 'Stored data had no valid metadata; re-seeded with a clean sample database.',
    );
    wipeSampleKeys();
    action = 'schema-migrated';
  } else {
    const corrupt: { c: CollectionName; why: string }[] = [];
    for (const c of COLLECTION_NAMES) {
      const raw = localStorage.getItem(storageKey(c));
      if (raw === null) continue;
      const why = inspectRaw(raw);
      if (why) corrupt.push({ c, why });
    }
    if (corrupt.length) {
      corrupt.forEach(({ c, why }) => details.push(`Collection "${c}" was corrupted (${why}).`));
      if (corrupt.some(({ c }) => CORE_COLLECTIONS.has(c))) {
        details.push('A core collection was damaged, so the whole sample database was reset to keep relationships consistent.');
        wipeSampleKeys();
        action = 'reset';
      } else {
        corrupt.forEach(({ c }) => localStorage.removeItem(storageKey(c)));
        details.push('Damaged collections were removed and re-seeded; all other data was preserved.');
        action = 'repaired';
      }
    } else if (!hadData) {
      action = 'fresh-seed';
    }
  }

  cache.clear();
  let seeded = seedMissing();
  backfillLoanSubProducts();
  if (!hadData && action === 'ok') action = 'fresh-seed';
  const keepSeededAt = action === 'ok' || action === 'repaired' ? meta?.seededAt : undefined;

  const writeMeta = () => {
    localStorage.setItem(META_KEY, JSON.stringify({ version: DB_VERSION, schemaVersion: SCHEMA_VERSION, seededAt: keepSeededAt ?? new Date().toISOString() }));
  };

  try {
    writeMeta();
  } catch (err) {
    if (isQuotaError(err)) {
      // Storage still full (partial seed under old + new keys) — wipe everything we own and re-seed once.
      details.push('Browser LocalStorage was full; cleared legacy and current sample data, then re-seeded.');
      wipeLegacyNamespaces();
      wipeSampleKeys();
      cache.clear();
      seeded = seedMissing();
      backfillLoanSubProducts();
      action = 'reset';
      writeMeta();
    } else {
      throw err;
    }
  }

  lastReport = { at: new Date().toISOString(), action, details, seeded };
  // keep the previous "interesting" report visible; overwrite only when something happened
  if (action !== 'ok' || !localStorage.getItem(REPORT_KEY)) {
    try {
      localStorage.setItem(REPORT_KEY, JSON.stringify(lastReport));
    } catch {
      /* ignore */
    }
  }
  cache.clear();
  emit();
  return lastReport;
}

/** resetSampleData – wipe every sample-data key and re-seed fresh fictional data. */
export function resetSampleData(): void {
  wipeSampleKeys();
  const seeded = seedMissing();
  backfillLoanSubProducts();
  localStorage.setItem(META_KEY, JSON.stringify({ version: DB_VERSION, schemaVersion: SCHEMA_VERSION, seededAt: new Date().toISOString() }));
  lastReport = { at: new Date().toISOString(), action: 'reset', details: ['data was reset to the original fictional seed.'], seeded };
  try {
    localStorage.setItem(REPORT_KEY, JSON.stringify(lastReport));
  } catch {
    /* ignore */
  }
  cache.clear();
  emit();
}

/* ------------------------------------------------------------------ */
/* Export / import                                                      */
/* ------------------------------------------------------------------ */

export interface ExportPayload {
  app: string;
  version: number;
  schemaVersion: number;
  exportedAt: string;
  disclaimer: string;
  collections: Partial<Record<CollectionName, unknown[]>>;
}

/** exportAllData – serialize the complete sample database. */
export function exportAllData(): ExportPayload {
  const collections: ExportPayload['collections'] = {};
  COLLECTION_NAMES.forEach((c) => {
    collections[c] = getAll(c);
  });
  return {
    app: 'NCC Bank Loan Recovery Prototype',
    version: DB_VERSION,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    disclaimer: 'Fictional sample data only. Not real banking data.',
    collections,
  };
}

/**
 * importAllData – replace the database with a previously exported payload.
 * The whole file is validated before anything is written; if a write fails midway every collection is rolled back.
 */
export function importAllData(payload: unknown): { imported: number; reseeded: CollectionName[]; integrity: IntegrityReport } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid file: not a JSON object.');
  const p = payload as Partial<ExportPayload>;
  if (!p.collections || typeof p.collections !== 'object' || Array.isArray(p.collections)) throw new Error('Invalid file: "collections" is missing.');
  if (p.version !== DB_VERSION) throw new Error(`Unsupported data version ${String(p.version)}. Expected ${DB_VERSION}.`);
  if (p.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`This backup uses data schema ${String(p.schemaVersion ?? 'v1 (legacy)')}; the current schema is ${SCHEMA_VERSION}. Export a fresh backup from this version of the app.`);
  }

  const incoming = p.collections as Record<string, unknown>;
  const accepted = new Map<CollectionName, unknown[]>();
  for (const c of COLLECTION_NAMES) {
    const data = incoming[c];
    if (data === undefined) {
      if (CORE_COLLECTIONS.has(c)) throw new Error(`Invalid backup: required collection "${c}" is missing.`);
      continue;
    }
    const why = validateRecords(data);
    if (why) throw new Error(`Invalid backup: collection "${c}" is ${why}.`);
    accepted.set(c, data as unknown[]);
  }

  // Check relationships on the incoming data before touching storage.
  const integrity = runIntegrityChecks(<T,>(c: CollectionName) => (accepted.get(c) ?? getAll(c)) as T[]);

  // Apply atomically with rollback.
  const snapshot = new Map<string, string | null>();
  COLLECTION_NAMES.forEach((c) => snapshot.set(storageKey(c), localStorage.getItem(storageKey(c))));
  try {
    for (const [c, data] of accepted) localStorage.setItem(storageKey(c), JSON.stringify(data));
    // collections missing from the file are re-seeded rather than left inconsistent
    for (const c of COLLECTION_NAMES) if (!accepted.has(c)) localStorage.removeItem(storageKey(c));
  } catch (err) {
    snapshot.forEach((v, k) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)));
    cache.clear();
    emit();
    throw new Error(`Import failed and was rolled back (${err instanceof Error ? err.message : 'storage error'}).`);
  }
  clearWorkflowTrail();
  cache.clear();
  const reseeded = seedMissing();
  backfillLoanSubProducts();
  cache.clear();
  emit();
  return { imported: accepted.size, reseeded, integrity };
}

/** Run the relationship integrity checker against the live database. */
export function checkDatabaseIntegrity(): IntegrityReport {
  return runIntegrityChecks(<T,>(c: CollectionName) => getAll(c) as unknown as T[]);
}

/** Keep multiple browser tabs in sync. */
export function bindCrossTabSync() {
  window.addEventListener('storage', (e) => {
    if (!e.key || !e.key.startsWith(STORAGE_PREFIX)) return;
    cache.clear();
    emit();
  });
}

