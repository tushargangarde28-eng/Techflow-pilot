import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import type { OrderItemInput, OrderType } from '@/types/pos';

export type DraftSyncStatus = 'pending' | 'syncing' | 'conflict' | 'failed';

export interface LocalDraftOrder {
  local_id: string;
  business_id: string;
  order_type: OrderType;
  table_id: string | null;
  table_name: string | null;
  items: OrderItemInput[];
  notes: string | null;
  idempotency_key: string;
  sync_status: DraftSyncStatus;
  error_message: string | null;
  created_at: string;
}

const DB_NAME = 'hno_pos_cache';
const IDB_NAME = 'hno_pos_web_cache';
const IDB_VERSION = 1;

let sqliteDbPromise: Promise<SQLiteDBConnection> | null = null;

async function getSqliteDb(): Promise<SQLiteDBConnection> {
  if (!sqliteDbPromise) {
    sqliteDbPromise = (async () => {
      const sqlite = new SQLiteConnection(CapacitorSQLite);
      const db = await sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false);
      await db.open();
      await db.execute(`
        CREATE TABLE IF NOT EXISTS kv_cache (
          cache_key TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS draft_orders (
          local_id TEXT PRIMARY KEY NOT NULL,
          business_id TEXT NOT NULL,
          order_type TEXT NOT NULL,
          table_id TEXT,
          table_name TEXT,
          items_json TEXT NOT NULL,
          notes TEXT,
          idempotency_key TEXT NOT NULL,
          sync_status TEXT NOT NULL,
          error_message TEXT,
          created_at TEXT NOT NULL
        );
      `);
      return db;
    })();
  }
  return sqliteDbPromise;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv_cache')) {
        db.createObjectStore('kv_cache', { keyPath: 'cache_key' });
      }
      if (!db.objectStoreNames.contains('draft_orders')) {
        db.createObjectStore('draft_orders', { keyPath: 'local_id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function writeCacheValue<T>(key: string, value: T): Promise<void> {
  const payload = JSON.stringify(value);
  const now = new Date().toISOString();

  if (Capacitor.isNativePlatform()) {
    const db = await getSqliteDb();
    await db.run(
      `INSERT INTO kv_cache (cache_key, payload, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(cache_key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
      [key, payload, now]
    );
    return;
  }

  const db = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('kv_cache', 'readwrite');
    tx.objectStore('kv_cache').put({ cache_key: key, payload, updated_at: now });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function readCacheValue<T>(key: string): Promise<{ data: T; updatedAt: string } | null> {
  if (Capacitor.isNativePlatform()) {
    const db = await getSqliteDb();
    const res = await db.query('SELECT payload, updated_at FROM kv_cache WHERE cache_key = ?', [key]);
    const row = res.values?.[0] as { payload: string; updated_at: string } | undefined;
    if (!row) return null;
    return { data: JSON.parse(row.payload) as T, updatedAt: row.updated_at };
  }

  const db = await openIdb();
  const row = await new Promise<{ payload: string; updated_at: string } | undefined>((resolve, reject) => {
    const tx = db.transaction('kv_cache', 'readonly');
    const req = tx.objectStore('kv_cache').get(key);
    req.onsuccess = () => resolve(req.result as { payload: string; updated_at: string } | undefined);
    req.onerror = () => reject(req.error);
  });
  if (!row) return null;
  return { data: JSON.parse(row.payload) as T, updatedAt: row.updated_at };
}

export async function saveLocalDraftOrder(draft: LocalDraftOrder): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const db = await getSqliteDb();
    await db.run(
      `INSERT INTO draft_orders (
        local_id, business_id, order_type, table_id, table_name, items_json,
        notes, idempotency_key, sync_status, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(local_id) DO UPDATE SET
        sync_status = excluded.sync_status,
        error_message = excluded.error_message`,
      [
        draft.local_id,
        draft.business_id,
        draft.order_type,
        draft.table_id,
        draft.table_name,
        JSON.stringify(draft.items),
        draft.notes,
        draft.idempotency_key,
        draft.sync_status,
        draft.error_message,
        draft.created_at,
      ]
    );
    return;
  }

  const db = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('draft_orders', 'readwrite');
    tx.objectStore('draft_orders').put(draft);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listLocalDraftOrders(businessId: string): Promise<LocalDraftOrder[]> {
  if (Capacitor.isNativePlatform()) {
    const db = await getSqliteDb();
    const res = await db.query(
      'SELECT * FROM draft_orders WHERE business_id = ? ORDER BY created_at ASC',
      [businessId]
    );
    return (res.values ?? []).map((r) => ({
      local_id: r.local_id,
      business_id: r.business_id,
      order_type: r.order_type as OrderType,
      table_id: r.table_id ?? null,
      table_name: r.table_name ?? null,
      items: JSON.parse(r.items_json) as OrderItemInput[],
      notes: r.notes ?? null,
      idempotency_key: r.idempotency_key,
      sync_status: r.sync_status as DraftSyncStatus,
      error_message: r.error_message ?? null,
      created_at: r.created_at,
    }));
  }

  const db = await openIdb();
  const all = await new Promise<LocalDraftOrder[]>((resolve, reject) => {
    const tx = db.transaction('draft_orders', 'readonly');
    const req = tx.objectStore('draft_orders').getAll();
    req.onsuccess = () => resolve((req.result ?? []) as LocalDraftOrder[]);
    req.onerror = () => reject(req.error);
  });
  return all
    .filter((d) => d.business_id === businessId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function removeLocalDraftOrder(localId: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const db = await getSqliteDb();
    await db.run('DELETE FROM draft_orders WHERE local_id = ?', [localId]);
    return;
  }

  const db = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('draft_orders', 'readwrite');
    tx.objectStore('draft_orders').delete(localId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
