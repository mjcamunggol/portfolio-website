import type { KVNamespaceLike } from '../../functions/_lib/env.ts';

/** In-memory KV for function tests (T-TEST-04). Records each put's TTL. */
export class MemoryKV implements KVNamespaceLike {
  readonly store = new Map<string, string>();
  readonly ttls = new Map<string, number | undefined>();
  failGet = false;
  failPut = false;

  get(key: string): Promise<string | null> {
    if (this.failGet) return Promise.reject(new Error('KV get failed'));
    return Promise.resolve(this.store.get(key) ?? null);
  }

  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
    if (this.failPut) return Promise.reject(new Error('KV put failed'));
    this.store.set(key, value);
    this.ttls.set(key, options?.expirationTtl);
    return Promise.resolve();
  }
}
