// First-Winner Candidate Racer: races 3-4 candidate URLs (e.g. live stream mirrors or availability links)
// concurrently inside a collapsed Tab Group, immediately promotes the first verified winner, and closes all losers.
import { WorkerPool } from './pool';
import type { WorkerExecutionContext, WorkerExecutionOutput, WorkerInput } from './pool';
import type { ExecutionGraph, TabPoolHost, WorkerJob } from './types';
import type { SessionGraphStore } from './session-store';
import type { DomainMutex } from './domain-mutex';

export interface RaceOptions {
  runId: string;
  candidates: readonly WorkerInput[];
  maxConcurrency?: number;
  signal?: AbortSignal;
  /** Evaluates one candidate tab and returns its structured result (e.g. inspect_media output). */
  evaluate: (ctx: WorkerExecutionContext) => Promise<WorkerExecutionOutput>;
  /** Deterministic winning predicate (e.g. `result.verdict === 'live_playing'`). */
  isWinner: (output: WorkerExecutionOutput, job: WorkerJob) => boolean;
  onUpdate?: (graph: ExecutionGraph, changedJob: WorkerJob) => void;
}

export interface RaceOutcome {
  won: boolean;
  winner?: WorkerJob;
  graph: ExecutionGraph;
  totalElapsedMs: number;
}

export class CandidateRacer {
  readonly pool: WorkerPool;

  constructor(
    private readonly host: TabPoolHost,
    options: { store?: SessionGraphStore; mutex?: DomainMutex } = {},
  ) {
    this.pool = new WorkerPool(host, options);
  }

  async race(options: RaceOptions): Promise<RaceOutcome> {
    const start = performance.now();
    const raceController = new AbortController();
    const externalSignal = options.signal;
    const onExternalAbort = () => raceController.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    let winnerJob: WorkerJob | undefined;
    const openLoserTabs = new Set<number>();

    try {
      const graph = await this.pool.run({
        runId: options.runId,
        mode: 'race_first_winner',
        inputs: options.candidates,
        maxConcurrency: options.maxConcurrency,
        signal: raceController.signal,
        keepTabsOnComplete: false,
        onUpdate: (g, job) => {
          if (winnerJob) g.winnerJobId = winnerJob.jobId;
          options.onUpdate?.(g, job);
        },
        execute: async ctx => {
          openLoserTabs.add(ctx.tabId);
          const output = await options.evaluate(ctx);
          if (!winnerJob && !raceController.signal.aborted && options.isWinner(output, ctx.job)) {
            winnerJob = ctx.job;
            ctx.job.status = 'won';
            openLoserTabs.delete(ctx.tabId);
            // Abort all other workers immediately and promote the winning tab to the user!
            raceController.abort();
            await this.host.promoteTab(ctx.tabId).catch(() => undefined);
          }
          return output;
        },
      });

      if (winnerJob) {
        graph.winnerJobId = winnerJob.jobId;
        const storedWinner = graph.jobs.find(j => j.jobId === winnerJob!.jobId);
        if (storedWinner) {
          storedWinner.status = 'won';
          winnerJob = storedWinner;
        }
        await this.pool.store.saveGraph(graph);
      }

      // Guarantee every non-winning tab is closed even if a tab raced right before abort settled.
      await Promise.all(
        [...openLoserTabs]
          .filter(id => id !== winnerJob?.tabId)
          .map(id => this.host.closeTab(id).catch(() => undefined)),
      );

      return {
        won: Boolean(winnerJob),
        winner: winnerJob,
        graph,
        totalElapsedMs: Math.round(performance.now() - start),
      };
    } finally {
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }
}
