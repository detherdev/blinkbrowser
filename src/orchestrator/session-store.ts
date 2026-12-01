// MV3 chrome.storage.session persistence for ExecutionGraph and active domain locks.
import type { ExecutionGraph, SessionStorageAdapter } from './types';

export const GRAPH_PREFIX = 'blink.execGraph.';
export const DOMAIN_LOCKS_KEY = 'blink.domainLocks';

/** Default chrome.storage.session adapter (with graceful in-memory fallback outside Chrome). */
export function createChromeSessionAdapter(): SessionStorageAdapter {
  const mem = new Map<string, unknown>();
  const hasChrome = typeof chrome !== 'undefined' && !!chrome.storage?.session;
  return {
    async get(key) {
      if (!hasChrome) return mem.get(key);
      const data = await chrome.storage.session.get(key);
      return data[key];
    },
    async set(key, value) {
      if (!hasChrome) {
        mem.set(key, structuredClone(value));
        return;
      }
      await chrome.storage.session.set({ [key]: value });
    },
    async remove(key) {
      if (!hasChrome) {
        mem.delete(key);
        return;
      }
      await chrome.storage.session.remove(key);
    },
  };
}

export class SessionGraphStore {
  constructor(private readonly storage: SessionStorageAdapter = createChromeSessionAdapter()) {}

  async saveGraph(graph: ExecutionGraph): Promise<void> {
    const stamped: ExecutionGraph = { ...graph, updatedAt: Date.now() };
    await this.storage.set(`${GRAPH_PREFIX}${graph.runId}`, stamped);
  }

  async loadGraph(runId: string): Promise<ExecutionGraph | null> {
    const raw = await this.storage.get(`${GRAPH_PREFIX}${runId}`);
    return raw && typeof raw === 'object' ? (raw as ExecutionGraph) : null;
  }

  async removeGraph(runId: string): Promise<void> {
    await this.storage.remove(`${GRAPH_PREFIX}${runId}`);
  }

  async saveDomainLocks(locks: Record<string, string>): Promise<void> {
    await this.storage.set(DOMAIN_LOCKS_KEY, locks);
  }

  async loadDomainLocks(): Promise<Record<string, string>> {
    const raw = await this.storage.get(DOMAIN_LOCKS_KEY);
    return raw && typeof raw === 'object' ? { ...(raw as Record<string, string>) } : {};
  }
}
