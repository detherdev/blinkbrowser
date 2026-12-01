// Streaming Compare Reducer: emits structured comparison rows as each worker tab finishes
// without blocking UI rendering on the slowest site.
import type { WorkerJob } from './types';

export interface ComparisonRow {
  jobId: string;
  hostname: string;
  url: string;
  tabId?: number;
  elapsedMs: number;
  usedFastPath: boolean;
  popupsBlocked: number;
  status: 'completed' | 'failed';
  data?: Record<string, unknown>;
  error?: string;
  arrivedAt: number;
}

export class CompareReducer {
  #rows = new Map<string, ComparisonRow>();
  #listeners = new Set<(rows: ComparisonRow[], latest: ComparisonRow) => void>();

  onRow(listener: (rows: ComparisonRow[], latest: ComparisonRow) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Ingests a finished worker job and notifies subscribers immediately. */
  ingest(job: WorkerJob): ComparisonRow | null {
    if (job.status !== 'completed' && job.status !== 'failed') return null;
    if (this.#rows.has(job.jobId)) return this.#rows.get(job.jobId)!;
    const row: ComparisonRow = {
      jobId: job.jobId,
      hostname: job.hostname,
      url: job.startUrl,
      tabId: job.tabId,
      elapsedMs: job.elapsedMs,
      usedFastPath: job.usedFastPath,
      popupsBlocked: job.popupsBlocked,
      status: job.status,
      ...(job.result ? { data: job.result } : {}),
      ...(job.error ? { error: job.error } : {}),
      arrivedAt: Date.now(),
    };
    this.#rows.set(job.jobId, row);
    const snapshot = this.rows();
    for (const listener of this.#listeners) listener(snapshot, row);
    return row;
  }

  /** Rows in arrival order (fastest completed workers first). */
  rows(): ComparisonRow[] {
    return [...this.#rows.values()];
  }

  /** Returns rows sorted ascending by a numeric field inside `data` (e.g. `price`). */
  sortedByNumeric(field: string): ComparisonRow[] {
    return this.rows().sort((a, b) => {
      const av = typeof a.data?.[field] === 'number' ? (a.data[field] as number) : Number.POSITIVE_INFINITY;
      const bv = typeof b.data?.[field] === 'number' ? (b.data[field] as number) : Number.POSITIVE_INFINITY;
      return av - bv;
    });
  }
}
