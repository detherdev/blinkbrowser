// Blink Parallel Fan-Out & Candidate Racing Orchestrator contracts.
// All durable active execution state is persisted into chrome.storage.session (zero MV3 module-level reliance).

export const DEFAULT_MAX_CONCURRENCY = 3;
export const HARD_MAX_CONCURRENCY = 4;

export type OrchestrationMode = 'linear' | 'fan_out_compare' | 'race_first_winner';

export type WorkerStatus =
  | 'queued'
  | 'waiting_domain_lock'
  | 'running'
  | 'awaiting_confirm'
  | 'won'
  | 'completed'
  | 'cancelled_loser'
  | 'failed';

export interface WorkerJob {
  jobId: string;
  /** Normalized eTLD+1 / hostname used for same-domain collision mutexing. */
  hostname: string;
  startUrl: string;
  objective: string;
  skillId?: string;
  tabId?: number;
  status: WorkerStatus;
  elapsedMs: number;
  usedFastPath: boolean;
  popupsBlocked: number;
  result?: Record<string, unknown>;
  error?: string;
}

export interface ExecutionGraph {
  runId: string;
  mode: OrchestrationMode;
  tabGroupId?: number;
  maxConcurrency: number;
  winnerJobId?: string;
  jobs: WorkerJob[];
  createdAt: number;
  updatedAt: number;
}

export interface SessionStorageAdapter {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

/** Host adapter decoupling orchestration from Chrome tab/tabGroup APIs for deterministic testing. */
export interface TabPoolHost {
  /** Opens a background worker tab (and places it into the run's collapsed Tab Group when supported). */
  openWorkerTab(url: string, groupId?: number): Promise<{ tabId: number; groupId?: number }>;
  /** Updates the collapsed Tab Group title/badge (e.g. "Blink · 3 running"). */
  updateGroupTitle?(groupId: number, title: string, collapsed?: boolean): Promise<void>;
  /** Focuses and promotes a winning tab (ungrouping or expanding as needed) for the user. */
  promoteTab(tabId: number): Promise<void>;
  /** Closes a worker tab on cancellation, loss, or teardown. */
  closeTab(tabId: number): Promise<void>;
}
