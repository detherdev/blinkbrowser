// Parallel Worker Board: renders live worker progress strips for First-Winner Candidate Racing
// and sortable comparison rows for Fan-Out Compare runs.
import { useState } from 'react';
import type { ComparisonRow, ExecutionGraph, WorkerStatus } from '@src/orchestrator';

const STATUS_BADGE: Record<WorkerStatus, string> = {
  queued: 'bg-nb-surface text-nb-muted',
  waiting_domain_lock: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  running: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  awaiting_confirm: 'bg-amber-500/20 text-amber-800 dark:text-amber-200',
  won: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold',
  completed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  cancelled_loser: 'bg-nb-surface text-nb-muted line-through',
  failed: 'bg-red-500/15 text-red-700 dark:text-red-300',
};

export interface ParallelBoardProps {
  graph: ExecutionGraph;
  rows?: readonly ComparisonRow[];
  onFocusTab?: (tabId: number) => void;
}

export function ParallelBoard({ graph, rows = [], onFocusTab }: ParallelBoardProps) {
  const [sortAsc, setSortAsc] = useState(true);
  const isRace = graph.mode === 'race_first_winner';

  const sortedRows = [...rows].sort((a, b) => {
    const ap = typeof a.data?.price === 'number' ? a.data.price : Number.POSITIVE_INFINITY;
    const bp = typeof b.data?.price === 'number' ? b.data.price : Number.POSITIVE_INFINITY;
    return sortAsc ? ap - bp : bp - ap;
  });

  return (
    <section
      aria-label={isRace ? 'Candidate race board' : 'Parallel comparison board'}
      className="mx-3 my-2 flex flex-col gap-2 rounded-xl border border-nb-border bg-nb-bg p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-nb-fg">
          {isRace ? 'Candidate Race (First Live Winner)' : 'Parallel Comparison Board'}
        </h3>
        <span className="font-mono text-[11px] text-nb-muted">
          {graph.jobs.length} tabs · max {graph.maxConcurrency}
        </span>
      </div>

      <ul className="flex flex-col gap-1.5">
        {graph.jobs.map(job => (
          <li
            key={job.jobId}
            className="flex items-center justify-between gap-2 rounded-lg border border-nb-border/70 bg-nb-surface/40 px-2.5 py-1.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-medium text-nb-fg">{job.hostname}</span>
                {job.usedFastPath ? (
                  <span className="rounded bg-emerald-500/15 px-1 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                    0-LLM
                  </span>
                ) : null}
                {job.popupsBlocked > 0 ? (
                  <span className="font-mono text-[10px] text-nb-muted">{job.popupsBlocked} pop blocked</span>
                ) : null}
              </div>
              <p className="truncate text-[11px] text-nb-muted">{job.objective}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="font-mono text-[10px] text-nb-muted">{job.elapsedMs}ms</span>
              <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${STATUS_BADGE[job.status]}`}>
                {job.status}
              </span>
              {job.tabId !== undefined && (job.status === 'won' || job.status === 'completed') && onFocusTab ? (
                <button
                  type="button"
                  onClick={() => onFocusTab(job.tabId!)}
                  className="rounded border border-nb-border bg-nb-bg px-1.5 py-0.5 text-[10px] font-medium hover:bg-nb-surface">
                  Focus
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      {!isRace && sortedRows.length > 0 ? (
        <div className="overflow-x-auto pt-1">
          <div className="mb-1 flex items-center justify-between">
            <span className="font-medium text-nb-muted">Extracted Results</span>
            <button type="button" onClick={() => setSortAsc(v => !v)} className="text-[11px] text-nb-link underline">
              Sort price {sortAsc ? '↑' : '↓'}
            </button>
          </div>
          <table className="w-full border-collapse text-left text-[11px]">
            <thead>
              <tr className="border-b border-nb-border text-nb-muted">
                <th className="py-1 pr-2">Site</th>
                <th className="py-1 pr-2">Price</th>
                <th className="py-1 pr-2">Time</th>
                <th className="py-1">Action</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map(row => (
                <tr key={row.jobId} className="border-b border-nb-border/50">
                  <td className="py-1 pr-2 font-medium">{row.hostname}</td>
                  <td className="py-1 pr-2 font-mono">
                    {typeof row.data?.price === 'number' ? `$${row.data.price.toFixed(2)}` : '—'}
                  </td>
                  <td className="py-1 pr-2 font-mono text-nb-muted">{row.elapsedMs}ms</td>
                  <td className="py-1">
                    {row.tabId !== undefined && onFocusTab ? (
                      <button type="button" onClick={() => onFocusTab(row.tabId!)} className="text-nb-link underline">
                        Focus Tab
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
