// Same-Domain Collision Mutex keyed by normalized eTLD+1 / hostname.
// Distinct domains execute concurrently; multiple jobs on the same domain serialize FIFO so cookies/carts never collide.
import type { SessionGraphStore } from './session-store';

/** Extracts normalized eTLD+1 site key from a URL or bare hostname. */
export function domainKeyOf(urlOrHost: string): string {
  let host = urlOrHost.trim().toLowerCase();
  try {
    if (host.includes('://')) host = new URL(host).hostname.toLowerCase();
  } catch {
    // Fall back to raw host text.
  }
  host = host.replace(/^www\./, '').replace(/\.$/, '');
  if (!host) return 'unknown';
  // IPv4 / localhost stay as-is (distinguished by hostname).
  if (host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith('[')) return host;
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join('.');
  if (/^(co|com|org|net|gov|edu|ac)\.[a-z]{2}$/.test(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

interface Waiter {
  jobId: string;
  resolve: () => void;
  reject: (error: Error) => void;
  cleanup?: () => void;
}

export class DomainMutex {
  #holders = new Map<string, string>();
  #queues = new Map<string, Waiter[]>();

  constructor(private readonly store?: SessionGraphStore) {}

  /** True when another job currently holds the lock for this domain. */
  isLocked(urlOrHost: string): boolean {
    return this.#holders.has(domainKeyOf(urlOrHost));
  }

  holderOf(urlOrHost: string): string | undefined {
    return this.#holders.get(domainKeyOf(urlOrHost));
  }

  snapshot(): Record<string, string> {
    return Object.fromEntries(this.#holders.entries());
  }

  /** Acquires the domain lock (waiting FIFO if another job holds the same domain) and returns a release function. */
  async acquire(urlOrHost: string, jobId: string, signal?: AbortSignal): Promise<() => Promise<void>> {
    const key = domainKeyOf(urlOrHost);
    if (signal?.aborted) throw new Error(`Aborted while waiting for domain lock on ${key}`);

    if (this.#holders.has(key)) {
      await new Promise<void>((resolve, reject) => {
        const queue = this.#queues.get(key) ?? [];
        const waiter: Waiter = { jobId, resolve, reject };
        if (signal) {
          const onAbort = () => {
            const idx = queue.indexOf(waiter);
            if (idx !== -1) queue.splice(idx, 1);
            if (queue.length === 0) this.#queues.delete(key);
            reject(new Error(`Aborted while waiting for domain lock on ${key}`));
          };
          signal.addEventListener('abort', onAbort, { once: true });
          waiter.cleanup = () => signal.removeEventListener('abort', onAbort);
        }
        queue.push(waiter);
        this.#queues.set(key, queue);
      });
    }

    this.#holders.set(key, jobId);
    await this.store?.saveDomainLocks(this.snapshot()).catch(() => undefined);

    let released = false;
    return async () => {
      if (released) return;
      released = true;
      if (this.#holders.get(key) === jobId) {
        this.#holders.delete(key);
      }
      const queue = this.#queues.get(key);
      const next = queue?.shift();
      if (queue && queue.length === 0) this.#queues.delete(key);
      if (next) {
        next.cleanup?.();
        // Hand off directly so no racing caller sneaks in ahead of the FIFO waiter.
        this.#holders.set(key, next.jobId);
        await this.store?.saveDomainLocks(this.snapshot()).catch(() => undefined);
        next.resolve();
      } else {
        await this.store?.saveDomainLocks(this.snapshot()).catch(() => undefined);
      }
    };
  }

  /** Runs `fn` exclusively under the domain lock, always releasing on completion or error. */
  async withLock<T>(urlOrHost: string, jobId: string, fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const release = await this.acquire(urlOrHost, jobId, signal);
    try {
      return await fn();
    } finally {
      await release();
    }
  }
}
