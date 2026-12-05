import { randomUUID } from 'node:crypto';

export interface AtomicReplayStore {
  /**
   * Atomically inserts key with a TTL if it does not already exist.
   * Returns true only for the winning first insert.
   */
  consumeOnce(key: string, ttlSeconds: number): Promise<boolean>;
}

export interface RedisSetNxClient {
  set(
    key: string,
    value: string,
    expiryMode: 'EX',
    expirySeconds: number,
    condition: 'NX',
  ): Promise<'OK' | null | string>;
}

/**
 * Adapter over a Redis-compatible client using SET key value EX ttl NX.
 * The client is injected so the application does not couple this security
 * boundary to a vendor SDK or silently create a second local-only store.
 */
export class RedisCompatibleAtomicReplayStore implements AtomicReplayStore {
  constructor(private readonly client: RedisSetNxClient) {}

  async consumeOnce(key: string, ttlSeconds: number): Promise<boolean> {
    validateArguments(key, ttlSeconds);
    const result = await this.client.set(key, '1', 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }
}

/**
 * Process-local store for local development and isolated tests only.
 * Never use it to satisfy a production/staging deployment.
 */
export class InMemoryAtomicReplayStore implements AtomicReplayStore {
  private readonly expirations = new Map<string, number>();

  constructor(private readonly nowMilliseconds: () => number = Date.now) {}

  async consumeOnce(key: string, ttlSeconds: number): Promise<boolean> {
    validateArguments(key, ttlSeconds);
    const now = this.nowMilliseconds();
    const existingExpiry = this.expirations.get(key);
    if (existingExpiry !== undefined && existingExpiry > now) {
      return false;
    }
    this.expirations.set(key, now + ttlSeconds * 1000);

    // Opportunistic bounded cleanup; expiry correctness does not depend on it.
    if (this.expirations.size > 4096) {
      for (const [storedKey, expiry] of this.expirations) {
        if (expiry <= now) this.expirations.delete(storedKey);
      }
    }
    return true;
  }
}

export class SharedReplayStoreUnavailableError extends Error {
  readonly code = 'SHARED_REPLAY_STORE_REQUIRED';

  constructor() {
    super('A shared atomic replay store is required in production and staging.');
    this.name = 'SharedReplayStoreUnavailableError';
  }
}

let configuredStore: AtomicReplayStore | null = null;
const localDevelopmentStore = new InMemoryAtomicReplayStore();

export function configureAtomicReplayStore(store: AtomicReplayStore): void {
  configuredStore = store;
}

export function clearConfiguredAtomicReplayStore(): void {
  configuredStore = null;
}

export function getAtomicReplayStore(
  nodeEnvironment: string | undefined = process.env.NODE_ENV,
): AtomicReplayStore {
  if (configuredStore) return configuredStore;

  if (nodeEnvironment === 'production' || nodeEnvironment === 'staging') {
    throw new SharedReplayStoreUnavailableError();
  }

  return localDevelopmentStore;
}

function validateArguments(key: string, ttlSeconds: number): void {
  if (typeof key !== 'string' || key.length < 1 || key.length > 512) {
    throw new TypeError('Replay-store key must be a non-empty string of at most 512 characters.');
  }
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 86400) {
    throw new RangeError('Replay-store TTL must be an integer from 1 to 86400 seconds.');
  }
}

/** Generate a high-entropy nonce suitable for X-Nonce. */
export function createServiceNonce(): string {
  return randomUUID();
}
