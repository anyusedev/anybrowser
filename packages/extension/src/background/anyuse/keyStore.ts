import { base64url } from './greeting.ts';

const DATABASE = 'anybrowser-anyuse';
const VERSION = 1;
const KEYS = 'keys';
const DEVICE_KEY = 'device';
const ALGORITHM = 'Ed25519';

export interface DeviceKey {
  publicKey: string;
  sign(text: string): Promise<string>;
}

export interface DeviceKeys {
  create(): Promise<DeviceKey>;
  load(): Promise<DeviceKey | undefined>;
  remove(): Promise<void>;
}

async function deviceKey({ privateKey, publicKey }: CryptoKeyPair): Promise<DeviceKey> {
  return {
    publicKey: base64url(new Uint8Array(await crypto.subtle.exportKey('raw', publicKey))),
    sign: async (text) => base64url(new Uint8Array(await crypto.subtle.sign(ALGORITHM, privateKey, new TextEncoder().encode(text)))),
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore(KEYS);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withKeys<T>(mode: IDBTransactionMode, use: (keys: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(KEYS, mode);
      const request = use(transaction.objectStore(KEYS));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export const deviceKeys: DeviceKeys = {
  async create() {
    const pair = (await crypto.subtle.generateKey(ALGORITHM, false, ['sign', 'verify'])) as CryptoKeyPair;
    await withKeys('readwrite', (keys) => keys.put(pair, DEVICE_KEY));
    return deviceKey(pair);
  },
  async load() {
    const pair = await withKeys<CryptoKeyPair | undefined>('readonly', (keys) => keys.get(DEVICE_KEY));
    return pair && deviceKey(pair);
  },
  async remove() {
    await withKeys('readwrite', (keys) => keys.delete(DEVICE_KEY));
  },
};
