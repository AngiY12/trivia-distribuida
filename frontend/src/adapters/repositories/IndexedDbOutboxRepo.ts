import type { OutboxItem } from '../../domain/models';
import type { OutboxRepository } from '../../application/ports';

const DB_NAME = 'trivia-smart-client';
const DB_VERSION = 1;
const STORE = 'outbox';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'eventId' });
        store.createIndex('status', 'status', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Cola outbox durable en IndexedDB con estados PENDING | ACK.
 * Si el nodo activo cae, los envíos quedan PENDING y se reintentan
 * tras el failover (exactly-once gracias a eventId idempotente).
 */
export class IndexedDbOutboxRepo implements OutboxRepository {
  private readonly memory = new Map<string, OutboxItem>();

  async enqueue(item: OutboxItem): Promise<void> {
    if (typeof indexedDB === 'undefined') {
      this.memory.set(item.eventId, item);
      return;
    }
    const db = await openDatabase();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(item);
    await transactionDone(tx);
    db.close();
  }

  async all(): Promise<OutboxItem[]> {
    if (typeof indexedDB === 'undefined') {
      return [...this.memory.values()];
    }
    const db = await openDatabase();
    const tx = db.transaction(STORE, 'readonly');
    const items = await requestToPromise(tx.objectStore(STORE).getAll() as IDBRequest<OutboxItem[]>);
    db.close();
    return items;
  }

  async pending(): Promise<OutboxItem[]> {
    const items = await this.all();
    return items.filter((item) => item.status === 'PENDING');
  }

  async markAttempt(
    eventId: string,
    nodeId: string,
    error?: string,
  ): Promise<void> {
    const updatedAt = Date.now();
    if (typeof indexedDB === 'undefined') {
      const item = this.memory.get(eventId);
      if (item) {
        this.memory.set(eventId, {
          ...item,
          attempts: (item.attempts ?? 0) + 1,
          lastAttemptAt: updatedAt,
          lastNodeId: nodeId,
          lastError: error,
        });
      }
      return;
    }
    const db = await openDatabase();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const existing = await requestToPromise(
      store.get(eventId) as IDBRequest<OutboxItem | undefined>,
    );
    if (existing) {
      store.put({
        ...existing,
        attempts: (existing.attempts ?? 0) + 1,
        lastAttemptAt: updatedAt,
        lastNodeId: nodeId,
        lastError: error,
      });
    }
    await transactionDone(tx);
    db.close();
  }

  async markAck(eventId: string): Promise<void> {
    const ackedAt = Date.now();
    if (typeof indexedDB === 'undefined') {
      const item = this.memory.get(eventId);
      if (item) {
        this.memory.set(eventId, {
          ...item,
          status: 'ACK',
          ackedAt,
          lastError: undefined,
        });
      }
      return;
    }
    const db = await openDatabase();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const existing = await requestToPromise(
      store.get(eventId) as IDBRequest<OutboxItem | undefined>,
    );
    if (existing) {
      store.put({
        ...existing,
        status: 'ACK',
        ackedAt,
        lastError: undefined,
      });
    }
    await transactionDone(tx);
    db.close();
  }

  async pruneAcked(keep: number): Promise<void> {
    const limit = Math.max(0, Math.floor(keep));
    if (typeof indexedDB === 'undefined') {
      await this.pruneMemoryAcked(limit);
      return;
    }
    const db = await openDatabase();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const items = await requestToPromise(
      store.getAll() as IDBRequest<OutboxItem[]>,
    );
    const acked = items
      .filter((item) => item.status === 'ACK')
      .sort((a, b) => (b.ackedAt ?? b.createdAt) - (a.ackedAt ?? a.createdAt));
    for (const item of acked.slice(limit)) {
      store.delete(item.eventId);
    }
    await transactionDone(tx);
    db.close();
  }

  async clearAcked(): Promise<void> {
    if (typeof indexedDB === 'undefined') {
      for (const [key, item] of this.memory) {
        if (item.status === 'ACK') this.memory.delete(key);
      }
      return;
    }
    const db = await openDatabase();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const items = await requestToPromise(store.getAll() as IDBRequest<OutboxItem[]>);
    for (const item of items) {
      if (item.status === 'ACK') store.delete(item.eventId);
    }
    await transactionDone(tx);
    db.close();
  }

  async clear(): Promise<void> {
    this.memory.clear();
    if (typeof indexedDB === 'undefined') return;
    const db = await openDatabase();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    await transactionDone(tx);
    db.close();
  }

  private async pruneMemoryAcked(limit: number): Promise<void> {
    const acked = [...this.memory.values()]
      .filter((item) => item.status === 'ACK')
      .sort((a, b) => (b.ackedAt ?? b.createdAt) - (a.ackedAt ?? a.createdAt));
    for (const item of acked.slice(limit)) {
      this.memory.delete(item.eventId);
    }
  }
}
