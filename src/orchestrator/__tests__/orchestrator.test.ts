import { describe, expect, it } from 'vitest';
import {
  CandidateRacer,
  classifyOrchestrationIntent,
  CompareReducer,
  DomainMutex,
  domainKeyOf,
  SessionGraphStore,
  WorkerPool,
} from '../index';
import type { SessionStorageAdapter, TabPoolHost } from '../index';

function memoryStorage(): SessionStorageAdapter {
  const map = new Map<string, unknown>();
  return {
    async get(key) {
      return map.get(key);
    },
    async set(key, value) {
      map.set(key, structuredClone(value));
    },
    async remove(key) {
      map.delete(key);
    },
  };
}

function fakeTabHost() {
  let nextTabId = 100;
  const openTabs = new Set<number>();
  const promoted: number[] = [];
  const closed: number[] = [];
  const titles: string[] = [];

  const host: TabPoolHost = {
    async openWorkerTab(_url, groupId) {
      const tabId = nextTabId++;
      openTabs.add(tabId);
      return { tabId, groupId: groupId ?? 777 };
    },
    async updateGroupTitle(_groupId, title) {
      titles.push(title);
    },
    async promoteTab(tabId) {
      promoted.push(tabId);
    },
    async closeTab(tabId) {
      openTabs.delete(tabId);
      closed.push(tabId);
    },
  };

  return { host, openTabs, promoted, closed, titles };
}

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('Blink M3 Parallel Fan-Out & First-Winner Candidate Racing', () => {
  it('runs distinct domains concurrently while strictly serializing same-domain jobs FIFO', async () => {
    const store = new SessionGraphStore(memoryStorage());
    const mutex = new DomainMutex(store);
    const events: string[] = [];

    expect(domainKeyOf('https://shop.amazon.com/item/1')).toBe('amazon.com');
    expect(domainKeyOf('https://www.amazon.com/cart')).toBe('amazon.com');
    expect(domainKeyOf('https://store-b.co.uk/product')).toBe('store-b.co.uk');

    await Promise.all([
      mutex.withLock('https://shop.amazon.com/a', 'job-a1', async () => {
        events.push('start:a1');
        await delay(35);
        events.push('end:a1');
      }),
      mutex.withLock('https://www.amazon.com/b', 'job-a2', async () => {
        events.push('start:a2');
        await delay(10);
        events.push('end:a2');
      }),
      mutex.withLock('https://bestbuy.com/c', 'job-b1', async () => {
        events.push('start:b1');
        await delay(10);
        events.push('end:b1');
      }),
    ]);

    // Cross-domain job-b1 starts and finishes while job-a1 holds amazon.com.
    expect(events.indexOf('start:b1')).toBeLessThan(events.indexOf('end:a1'));
    // Same-domain job-a2 strictly waits until job-a1 finishes.
    expect(events.indexOf('end:a1')).toBeLessThan(events.indexOf('start:a2'));
    expect(await store.loadDomainLocks()).toEqual({});
  });

  it('persists ExecutionGraph to session storage and streams comparison rows in arrival order', async () => {
    const storage = memoryStorage();
    const store = new SessionGraphStore(storage);
    const { host, closed } = fakeTabHost();
    const pool = new WorkerPool(host, { store });
    const reducer = new CompareReducer();
    const arrivalOrder: string[] = [];
    reducer.onRow((_rows, latest) => arrivalOrder.push(latest.jobId));

    const graph = await pool.run({
      runId: 'compare-1',
      mode: 'fan_out_compare',
      maxConcurrency: 3,
      keepTabsOnComplete: true,
      inputs: [
        { jobId: 'store-a', startUrl: 'https://store-a.example/kb', objective: 'get price' },
        { jobId: 'store-b', startUrl: 'https://store-b.example/kb', objective: 'get price' },
        { jobId: 'store-c', startUrl: 'https://store-c.example/kb', objective: 'get price' },
      ],
      onUpdate: (_g, job) => {
        reducer.ingest(job);
      },
      execute: async ({ job }) => {
        if (job.jobId === 'store-a') {
          await delay(45);
          return { result: { price: 119.99 }, usedFastPath: true };
        }
        if (job.jobId === 'store-b') {
          await delay(10);
          return { result: { price: 94.5 }, usedFastPath: true };
        }
        await delay(25);
        return { result: { price: 108.0 }, usedFastPath: false };
      },
    });

    // Fastest store streamed into UI before slower stores finished.
    expect(arrivalOrder[0]).toBe('store-b');
    expect(arrivalOrder).toHaveLength(3);
    expect(reducer.sortedByNumeric('price').map(r => r.jobId)).toEqual(['store-b', 'store-c', 'store-a']);

    // Graph persisted cleanly to session storage for MV3 restart recovery.
    const reloaded = await new SessionGraphStore(storage).loadGraph('compare-1');
    expect(reloaded?.runId).toBe('compare-1');
    expect(reloaded?.tabGroupId).toBe(777);
    expect(reloaded?.jobs.every(j => j.status === 'completed')).toBe(true);
    expect(graph.jobs).toHaveLength(3);
    expect(closed).toHaveLength(0);
  });

  it('races 3 stream mirrors concurrently, promotes the live winner immediately, and closes all losers', async () => {
    const store = new SessionGraphStore(memoryStorage());
    const { host, promoted, closed, openTabs } = fakeTabHost();
    const racer = new CandidateRacer(host, { store });

    const outcome = await racer.race({
      runId: 'nba-race-1',
      maxConcurrency: 3,
      candidates: [
        { jobId: 'mirror-dead', startUrl: 'https://mirror1.example/stream', objective: 'verify live' },
        { jobId: 'mirror-ad', startUrl: 'https://mirror2.example/stream', objective: 'verify live' },
        { jobId: 'mirror-live', startUrl: 'https://mirror3.example/stream', objective: 'verify live' },
      ],
      evaluate: async ({ job, signal }) => {
        if (job.jobId === 'mirror-dead') {
          // Slow dead mirror — should be aborted as soon as mirror-live wins.
          await new Promise<void>(resolve => {
            const t = setTimeout(resolve, 120);
            signal.addEventListener('abort', () => {
              clearTimeout(t);
              resolve();
            });
          });
          return { result: { verdict: 'dead_or_decoy' }, popupsBlocked: 2 };
        }
        if (job.jobId === 'mirror-ad') {
          await delay(10);
          return { result: { verdict: 'ad_playing' }, popupsBlocked: 3 };
        }
        await delay(25);
        return { result: { verdict: 'live_playing' }, usedFastPath: true, popupsBlocked: 1 };
      },
      isWinner: out => out.result?.verdict === 'live_playing',
    });

    expect(outcome.won).toBe(true);
    expect(outcome.winner?.jobId).toBe('mirror-live');
    expect(outcome.graph.winnerJobId).toBe('mirror-live');
    expect(promoted).toEqual([outcome.winner!.tabId]);
    // Both non-winning tabs were closed; only the winning tab remains open.
    expect(closed.length).toBeGreaterThanOrEqual(2);
    expect(openTabs.has(outcome.winner!.tabId!)).toBe(true);
    expect(openTabs.size).toBe(1);
  });

  it('classifies orchestration intents into race_first_winner, fan_out_compare, and linear', () => {
    expect(classifyOrchestrationIntent('Find a working live NBA stream for Lakers vs Celtics').mode).toBe(
      'race_first_winner',
    );
    expect(classifyOrchestrationIntent('Compare prices for Sony WH-1000XM5 across 3 stores').mode).toBe(
      'fan_out_compare',
    );
    expect(classifyOrchestrationIntent('Fill out this shipping form').mode).toBe('linear');
  });
});
