// Bounded parallel Tab-Group Worker Pool with MV3 session persistence and same-domain collision mutex.
import { DomainMutex, domainKeyOf } from './domain-mutex';
import { SessionGraphStore } from './session-store';
import { DEFAULT_MAX_CONCURRENCY, HARD_MAX_CONCURRENCY } from './types';
import type { ExecutionGraph, OrchestrationMode, TabPoolHost, WorkerJob, WorkerStatus } from './types';

export interface WorkerInput {
  jobId: string;
  startUrl: string;
  objective: string;
  skillId?: string;
}

export interface WorkerExecutionContext {
  job: WorkerJob;
  tabId: number;
  signal: AbortSignal;
}

export interface WorkerExecutionOutput {
  result?: Record<string, unknown>;
  usedFastPath?: boolean;
  popupsBlocked?: number;
}

export interface PoolRunOptions {
  runId: string;
  mode: OrchestrationMode;
  inputs: readonly WorkerInput[];
  maxConcurrency?: number;
  signal?: AbortSignal;
  /** Keep worker tabs open on completion (false closes finished tabs automatically unless promoted). */
  keepTabsOnComplete?: boolean;
  onUpdate?: (graph: ExecutionGraph, changedJob: WorkerJob) => void;
  execute: (ctx: WorkerExecutionContext) => Promise<WorkerExecutionOutput>;
}

export class WorkerPool {
  readonly mutex: DomainMutex;
  readonly store: SessionGraphStore;

  constructor(
    private readonly host: TabPoolHost,
    options: { store?: SessionGraphStore; mutex?: DomainMutex } = {},
  ) {
    this.store = options.store ?? new SessionGraphStore();
    this.mutex = options.mutex ?? new DomainMutex(this.store);
  }

  async run(options: PoolRunOptions): Promise<ExecutionGraph> {
    const maxConcurrency = Math.max(
      1,
      Math.min(HARD_MAX_CONCURRENCY, options.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY),
    );
    const now = Date.now();
    const graph: ExecutionGraph = {
      runId: options.runId,
      mode: options.mode,
      maxConcurrency,
      jobs: options.inputs.map(item => ({
        jobId: item.jobId,
        hostname: domainKeyOf(item.startUrl),
        startUrl: item.startUrl,
        objective: item.objective,
        ...(item.skillId ? { skillId: item.skillId } : {}),
        status: 'queued',
        elapsedMs: 0,
        usedFastPath: false,
        popupsBlocked: 0,
      })),
      createdAt: now,
      updatedAt: now,
    };

    const persistAndEmit = async (job: WorkerJob) => {
      graph.updatedAt = Date.now();
      await this.store.saveGraph(graph);
      options.onUpdate?.(structuredClone(graph), { ...job });
    };

    const refreshGroupBadge = async () => {
      if (graph.tabGroupId === undefined || !this.host.updateGroupTitle) return;
      const active = graph.jobs.filter(j => j.status === 'running' || j.status === 'waiting_domain_lock').length;
      const done = graph.jobs.filter(j => j.status === 'completed' || j.status === 'won').length;
      const label = active > 0 ? `Citrus · ${active} running` : `Citrus · ${done}/${graph.jobs.length} done`;
      await this.host.updateGroupTitle(graph.tabGroupId, label, true).catch(() => undefined);
    };

    await this.store.saveGraph(graph);

    let nextIndex = 0;
    let groupInit: Promise<number | undefined> | null = null;

    const runOne = async (job: WorkerJob): Promise<void> => {
      if (options.signal?.aborted) {
        job.status = 'cancelled_loser';
        await persistAndEmit(job);
        return;
      }

      const started = performance.now();
      if (this.mutex.isLocked(job.hostname)) {
        job.status = 'waiting_domain_lock';
        await persistAndEmit(job);
      }

      let tabId: number | undefined;
      try {
        await this.mutex.withLock(
          job.hostname,
          job.jobId,
          async () => {
            if (options.signal?.aborted) {
              job.status = 'cancelled_loser';
              await persistAndEmit(job);
              return;
            }
            // Serialize only the first tab open so all subsequent tabs join the same Tab Group cleanly.
            if (graph.tabGroupId === undefined && groupInit) {
              graph.tabGroupId = await groupInit;
            }
            const openPromise = this.host.openWorkerTab(job.startUrl, graph.tabGroupId);
            if (!groupInit) {
              groupInit = openPromise.then(r => r.groupId).catch(() => undefined);
            }
            const opened = await openPromise;
            tabId = opened.tabId;
            job.tabId = tabId;
            if (graph.tabGroupId === undefined && opened.groupId !== undefined) {
              graph.tabGroupId = opened.groupId;
            }
            job.status = 'running';
            await persistAndEmit(job);
            await refreshGroupBadge();

            const out = await options.execute({
              job,
              tabId,
              signal: options.signal ?? new AbortController().signal,
            });
            job.elapsedMs = Math.round(performance.now() - started);
            job.usedFastPath = Boolean(out.usedFastPath);
            job.popupsBlocked = out.popupsBlocked ?? 0;
            job.result = out.result;
            const statusAfter = job.status as WorkerStatus;
            if (statusAfter !== 'won') {
              if (options.signal?.aborted) {
                job.status = 'cancelled_loser';
              } else if (job.status === 'running') {
                job.status = 'completed';
              }
            }
            await persistAndEmit(job);
          },
          options.signal,
        );
      } catch (error) {
        job.elapsedMs = Math.round(performance.now() - started);
        const statusOnErr = job.status as WorkerStatus;
        if (statusOnErr !== 'won') {
          if (options.signal?.aborted) {
            job.status = 'cancelled_loser';
          } else {
            job.status = 'failed';
            job.error = error instanceof Error ? error.message : String(error);
          }
        }
        await persistAndEmit(job);
      } finally {
        const shouldClose =
          tabId !== undefined &&
          (job.status === 'cancelled_loser' ||
            job.status === 'failed' ||
            (!options.keepTabsOnComplete && job.status !== 'won'));
        if (shouldClose && tabId !== undefined) {
          await this.host.closeTab(tabId).catch(() => undefined);
        }
        await refreshGroupBadge();
      }
    };

    const workerLoop = async () => {
      while (nextIndex < graph.jobs.length) {
        const job = graph.jobs[nextIndex++];
        await runOne(job);
      }
    };

    const lanes = Math.min(maxConcurrency, graph.jobs.length);
    await Promise.all(Array.from({ length: lanes }, () => workerLoop()));
    return graph;
  }
}
