//   Saving experiments in the browser (IndexedDB). Nothing leaves the user's device.
//   One saved run is split over four stores, all sharing the same id:
//   experiments  name, settings summary
//   snapshots    full simulation state (can be restored and continued)
//   statistics   population + gene history (used for graphs and comparison)
//   events       event log (famine, hazards, ...)

import { GENE_KEYS, type EventRecord, type HistoryPoint, type Snapshot } from './engine';
import { RUN_FORMAT, type RunFile } from './validate';

const DB_NAME = 'lab-evolution';
const DB_VERSION = 1;
const STORES = ['experiments', 'snapshots', 'statistics', 'events'] as const;

export interface ExperimentRecord {
  id: number;
  name: string;
  savedAt: string;
  presetId: string;
  seed: number;
  tick: number;
  population: number;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('saving is not available in this browser'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('experiments')) {
        db.createObjectStore('experiments', { keyPath: 'id', autoIncrement: true });
      }
      for (const s of ['snapshots', 'statistics', 'events']) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('could not open the database'));
    req.onblocked = () => reject(new Error('the database is blocked by another tab'));
  });
}

/** run one transaction and close the database afterwards */
function transact<T>(
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction, done: (value: T) => void) => void
): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction([...STORES], mode);
        let result: T;
        let hasResult = false;
        tx.oncomplete = () => {
          db.close();
          if (hasResult) resolve(result);
          else reject(new Error('nothing was returned'));
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('storage error'));
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error ?? new Error('storage was interrupted'));
        };
        work(tx, (v) => {
          result = v;
          hasResult = true;
        });
      })
  );
}

export function saveRun(run: RunFile): Promise<number> {
  return transact<number>('readwrite', (tx, done) => {
    const record: Omit<ExperimentRecord, 'id'> = {
      name: run.name,
      savedAt: run.savedAt,
      presetId: run.presetId,
      seed: run.snapshot.config.seed,
      tick: run.snapshot.tick,
      population: run.snapshot.organisms.length,
    };
    const req = tx.objectStore('experiments').add(record);
    req.onsuccess = () => {
      const id = req.result as number;
      tx.objectStore('snapshots').put({ id, snapshot: run.snapshot });
      tx.objectStore('statistics').put({ id, history: run.history });
      tx.objectStore('events').put({ id, events: run.snapshot.eventLog });
      done(id);
    };
  });
}

export function listRuns(): Promise<ExperimentRecord[]> {
  return transact<ExperimentRecord[]>('readonly', (tx, done) => {
    const req = tx.objectStore('experiments').getAll();
    req.onsuccess = () => {
      const rows = req.result as ExperimentRecord[];
      done(rows.sort((a, b) => b.id - a.id));
    };
  });
}

export function loadRun(id: number): Promise<RunFile> {
  return transact<RunFile>('readonly', (tx, done) => {
    const exp = tx.objectStore('experiments').get(id);
    const snap = tx.objectStore('snapshots').get(id);
    const stats = tx.objectStore('statistics').get(id);
    stats.onsuccess = () => {
      const e = exp.result as ExperimentRecord | undefined;
      const s = snap.result as { snapshot: Snapshot } | undefined;
      const h = stats.result as { history: HistoryPoint[] } | undefined;
      if (!e || !s || !h) {
        tx.abort();
        return;
      }
      done({
        format: RUN_FORMAT,
        version: 1,
        name: e.name,
        savedAt: e.savedAt,
        presetId: e.presetId,
        snapshot: s.snapshot,
        history: h.history,
      });
    };
  });
}

export function deleteRun(id: number): Promise<boolean> {
  return transact<boolean>('readwrite', (tx, done) => {
    for (const s of STORES) tx.objectStore(s).delete(id);
    done(true);
  });
}

export type { EventRecord };

 
export function historyToCSV(history: HistoryPoint[]): string {
  const head = ['tick', 'population', 'prey', 'predators', 'food', 'diversity', ...GENE_KEYS];
  const rows = history.map((p) =>
    [
      p.tick,
      p.pop,
      p.prey,
      p.predators,
      p.food,
      p.diversity.toFixed(5),
      ...GENE_KEYS.map((k) => p.genes[k].toFixed(4)),
    ].join(',')
  );
  return [head.join(','), ...rows].join('\n');
}
