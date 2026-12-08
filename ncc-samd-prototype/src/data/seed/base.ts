import type { BaseEntity, CollectionName } from '../../types';
import { seedId } from '../../utils/id';
import { addDays, todayISO } from '../../utils/format';

export const TODAY = todayISO();
export const SEED_NOW = new Date().toISOString();

/** Build the shared base fields for a seeded record. */
export function base(collection: CollectionName, n: number, daysAgo = 30): BaseEntity {
  const ts = new Date(`${addDays(TODAY, -daysAgo)}T10:00:00`).toISOString();
  return { id: seedId(collection, n), createdAt: ts, updatedAt: ts, createdBy: 'SYSTEM', updatedBy: 'SYSTEM' };
}

/** Base fields with an explicit creation date and creator (user id). */
export function baseOn(collection: CollectionName, n: number, dateISO: string, by = 'SYSTEM', hh = 10): BaseEntity {
  const ts = new Date(`${dateISO}T${String(hh).padStart(2, '0')}:00:00`).toISOString();
  return { id: seedId(collection, n), createdAt: ts, updatedAt: ts, createdBy: by, updatedBy: by };
}

export function isoAt(dateISO: string, hh = 10, mm = 0): string {
  return new Date(`${dateISO}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`).toISOString();
}

export const rel = (days: number) => addDays(TODAY, days);
