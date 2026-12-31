import { LOG_CLEARED_METHOD, type AuditEntry, type AuditWriter } from './audit.ts';

const DATABASE = 'agent-browser-bridge-audit';
const VERSION = 1;
const CALLS = 'calls';

export interface AuditPage {
  entries: AuditEntry[];
  more: boolean;
}

const settled = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const committed = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });

export class AuditStore implements AuditWriter {
  private database?: Promise<IDBDatabase>;

  async put(entry: AuditEntry): Promise<void> {
    await this.change((calls) => calls.put(entry));
  }

  async deleteBefore(time: number): Promise<void> {
    await this.change((calls) => calls.delete(IDBKeyRange.upperBound([time])));
  }

  async clear(at = Date.now()): Promise<void> {
    const marker: AuditEntry = { id: crypto.randomUUID(), at, method: LOG_CLEARED_METHOD, agent: null, outcome: 'succeeded', tabs: [] };
    await this.change((calls) => {
      calls.clear();
      calls.put(marker);
    });
  }

  async all(): Promise<AuditEntry[]> {
    const database = await this.open();
    return settled<AuditEntry[]>(database.transaction(CALLS).objectStore(CALLS).getAll());
  }

  async newest(limit: number, matches: (entry: AuditEntry) => boolean): Promise<AuditPage> {
    const database = await this.open();
    const entries: AuditEntry[] = [];
    const request = database.transaction(CALLS).objectStore(CALLS).openCursor(null, 'prev');
    return new Promise((resolve, reject) => {
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return resolve({ entries, more: false });
        const entry = cursor.value as AuditEntry;
        if (matches(entry)) {
          if (entries.length === limit) return resolve({ entries, more: true });
          entries.push(entry);
        }
        cursor.continue();
      };
    });
  }

  private async change(apply: (calls: IDBObjectStore) => void): Promise<void> {
    const transaction = (await this.open()).transaction(CALLS, 'readwrite');
    apply(transaction.objectStore(CALLS));
    await committed(transaction);
  }

  private open(): Promise<IDBDatabase> {
    this.database ??= this.connect().catch((error: unknown) => {
      this.database = undefined;
      throw error;
    });
    return this.database;
  }

  private async connect(): Promise<IDBDatabase> {
    if (!globalThis.indexedDB) throw new Error('This browser has no IndexedDB.');
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore(CALLS, { keyPath: ['at', 'id'] });
    const database = await settled(request);
    const forget = () => (this.database = undefined);
    database.onclose = forget;
    database.onversionchange = () => {
      database.close();
      forget();
    };
    return database;
  }
}
