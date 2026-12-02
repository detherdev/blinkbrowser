// Live Parallel Orchestration Runtime: executes CandidateRacer and WorkerPool + CompareReducer
// over real Chrome tabs via ChromeTabPoolHost + src/browser-control Sessions, streaming ExecutionGraph updates.
import type { Controller, Session } from '@src/browser-control';
import { isBlockedSite } from '@src/browser-control';
import { CandidateRacer, CompareReducer, WorkerPool } from '@src/orchestrator';
import type {
  ComparisonRow,
  ExecutionGraph,
  SessionGraphStore,
  TabPoolHost,
  WorkerExecutionContext,
  WorkerExecutionOutput,
  WorkerInput,
} from '@src/orchestrator';
import { createAgentSession } from './agent-session';

interface MediaVerdictPayload {
  bestVerdict?: string;
  videos?: unknown[];
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

/** Extracts the first currency price (e.g. $299.99) from captured JSON or page markdown text. */
export function extractFirstPrice(text: string): number | undefined {
  const m = /\$\s*(\d{1,5}(?:,\d{3})*(?:\.\d{1,2})?)/.exec(text);
  if (!m) return undefined;
  const n = Number(m[1].replaceAll(',', ''));
  return Number.isFinite(n) ? n : undefined;
}

/** Picks the best real play control ref from a snapshot outline, skipping ad/download decoys. */
export function pickRealPlayRef(outline: string): string | undefined {
  const lines = outline.split('\n');
  const isDecoy = (line: string) => /\b(ad|ads|download|sponsor|install|promo)\b/i.test(line);
  const isPlayControl = (line: string) =>
    /(?:start live stream|play live|start stream|unmute|\bplay\b|\bwatch\b)/i.test(line);
  const candidate =
    lines.find(l => /\bbutton\b/i.test(l) && isPlayControl(l) && !isDecoy(l)) ??
    lines.find(l => isPlayControl(l) && !isDecoy(l));
  return candidate ? /\[([a-z][a-z0-9]+)\]/i.exec(candidate)?.[1] : undefined;
}

/** Waits briefly for a freshly opened worker tab to reach interactive/complete before inspecting. */
async function waitForTabReady(tabId: number, signal: AbortSignal, budgetMs = 6_000): Promise<void> {
  const current = await chrome.tabs.get(tabId).catch(() => null);
  if (current?.status === 'complete') return;
  await new Promise<void>(resolve => {
    const done = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const onUpdated = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (id === tabId && info.status === 'complete') done();
    };
    const timer = setTimeout(done, budgetMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    signal.addEventListener('abort', done, { once: true });
  });
}

async function openWorkerSession(
  controller: Controller,
  tabId: number,
  blockedSites: readonly string[],
): Promise<Session> {
  const session = createAgentSession(controller, {
    urlPolicy: { allow: [], deny: [], blocked: [...blockedSites] },
  });
  await session.share(tabId);
  return session;
}

export interface LiveRaceParams {
  runId: string;
  urls: readonly string[];
  objective: string;
  mode?: 'media' | 'page';
  maxConcurrency?: number;
  host: TabPoolHost;
  store: SessionGraphStore;
  controller: Controller;
  blockedSites: readonly string[];
  signal?: AbortSignal;
  onGraphUpdate?: (graph: ExecutionGraph, rows: ComparisonRow[]) => void;
}

export async function runCandidateRace(params: LiveRaceParams) {
  const allowedUrls = params.urls.filter(u => /^https?:\/\//i.test(u) && !isBlockedSite(u, params.blockedSites));
  const candidates: WorkerInput[] = allowedUrls.map((url, idx) => ({
    jobId: `race-${idx + 1}`,
    startUrl: url,
    objective: params.objective,
  }));

  const racer = new CandidateRacer(params.host, { store: params.store });
  const mode = params.mode ?? 'media';

  return racer.race({
    runId: params.runId,
    candidates,
    maxConcurrency: params.maxConcurrency ?? 3,
    signal: params.signal,
    onUpdate: graph => params.onGraphUpdate?.(graph, []),
    evaluate: async (ctx: WorkerExecutionContext): Promise<WorkerExecutionOutput> => {
      await waitForTabReady(ctx.tabId, ctx.signal, 5_000);
      if (ctx.signal.aborted) return { result: { won: false, reason: 'aborted' } };

      const session = await openWorkerSession(params.controller, ctx.tabId, params.blockedSites);
      let popupsBlocked = 0;
      try {
        if (mode === 'media') {
          let mediaRes = await session.call(
            'inspect_media',
            { tabId: ctx.tabId, sampleMs: 550 },
            { signal: ctx.signal },
          );
          let data = mediaRes.data as MediaVerdictPayload | undefined;

          // If not playing yet, neutralize transparent traps blocking the real player button and click it once.
          if (data?.bestVerdict !== 'live_playing' && data?.bestVerdict !== 'vod_playing' && !ctx.signal.aborted) {
            const snap = await session.call('snapshot', { tabId: ctx.tabId }, { signal: ctx.signal });
            const playRef = pickRealPlayRef(snap.text ?? '');
            if (playRef) {
              await session
                .call('clear_overlay', { tabId: ctx.tabId, target: { ref: playRef } }, { signal: ctx.signal })
                .catch(() => undefined);
              let clickRes = await session.call(
                'click',
                { tabId: ctx.tabId, target: { ref: playRef } },
                { signal: ctx.signal },
              );
              const quarantined = (clickRes.receipt as { quarantinedPopups?: unknown[] } | undefined)
                ?.quarantinedPopups;
              if (Array.isArray(quarantined)) popupsBlocked += quarantined.length;

              if (!clickRes.ok) {
                await session
                  .call('clear_overlay', { tabId: ctx.tabId, target: { ref: playRef } }, { signal: ctx.signal })
                  .catch(() => undefined);
                clickRes = await session.call(
                  'click',
                  { tabId: ctx.tabId, target: { ref: playRef } },
                  { signal: ctx.signal },
                );
                const q2 = (clickRes.receipt as { quarantinedPopups?: unknown[] } | undefined)?.quarantinedPopups;
                if (Array.isArray(q2)) popupsBlocked += q2.length;
              }
              mediaRes = await session.call(
                'inspect_media',
                { tabId: ctx.tabId, sampleMs: 650 },
                { signal: ctx.signal },
              );
              data = mediaRes.data as MediaVerdictPayload | undefined;
            }
          }

          const verdict = data?.bestVerdict ?? 'none';
          const playing = verdict === 'live_playing' || verdict === 'vod_playing';
          return {
            usedFastPath: true,
            popupsBlocked,
            result: {
              won: playing,
              url: ctx.job.startUrl,
              tabId: ctx.tabId,
              verdict,
              videos: data?.videos ?? [],
            },
          };
        }

        // Page availability race mode
        const readRes = await session.call('read', { tabId: ctx.tabId }, { signal: ctx.signal });
        const text = (readRes.text ?? '').trim();
        const looksDead = /\b(404|not found|offline|unavailable|error 5\d\d)\b/i.test(text.slice(0, 400));
        const healthy = readRes.ok && text.length > 40 && !looksDead;
        return {
          usedFastPath: true,
          result: {
            won: healthy,
            url: ctx.job.startUrl,
            tabId: ctx.tabId,
            excerpt: text.slice(0, 600),
          },
        };
      } finally {
        await params.controller.closeSession(session).catch(() => undefined);
      }
    },
    isWinner: output => output.result?.won === true,
  });
}

export interface LiveCompareParams {
  runId: string;
  urls: readonly string[];
  objective: string;
  maxConcurrency?: number;
  host: TabPoolHost;
  store: SessionGraphStore;
  controller: Controller;
  blockedSites: readonly string[];
  signal?: AbortSignal;
  onGraphUpdate?: (graph: ExecutionGraph, rows: ComparisonRow[]) => void;
}

export async function runParallelCompare(params: LiveCompareParams): Promise<{
  graph: ExecutionGraph;
  rows: ComparisonRow[];
}> {
  const allowedUrls = params.urls.filter(u => /^https?:\/\//i.test(u) && !isBlockedSite(u, params.blockedSites));
  const inputs: WorkerInput[] = allowedUrls.map((url, idx) => ({
    jobId: `cmp-${idx + 1}`,
    startUrl: url,
    objective: params.objective,
  }));

  const pool = new WorkerPool(params.host, { store: params.store });
  const reducer = new CompareReducer();

  const graph = await pool.run({
    runId: params.runId,
    mode: 'fan_out_compare',
    inputs,
    maxConcurrency: params.maxConcurrency ?? 3,
    signal: params.signal,
    keepTabsOnComplete: true,
    onUpdate: (g, job) => {
      if (job.status === 'completed' || job.status === 'failed') {
        reducer.ingest(job);
      }
      params.onGraphUpdate?.(g, reducer.rows());
    },
    execute: async (ctx): Promise<WorkerExecutionOutput> => {
      await waitForTabReady(ctx.tabId, ctx.signal, 6_000);
      if (ctx.signal.aborted) throw new Error('aborted');

      const session = await openWorkerSession(params.controller, ctx.tabId, params.blockedSites);
      try {
        const [tab, netRes, readRes] = await Promise.all([
          chrome.tabs.get(ctx.tabId).catch(() => null),
          session
            .call('read_network_json', { tabId: ctx.tabId, includeBodies: true }, { signal: ctx.signal })
            .catch(() => null),
          session.call('read', { tabId: ctx.tabId }, { signal: ctx.signal }),
        ]);
        const text = readRes.text ?? '';
        const netText = netRes?.ok ? (netRes.text ?? '') : '';
        const price = extractFirstPrice(netText) ?? extractFirstPrice(text);
        if (!readRes.ok) throw new Error(readRes.text || 'read failed');
        return {
          usedFastPath: true,
          result: {
            title: tab?.title ?? safeHostname(ctx.job.startUrl),
            url: ctx.job.startUrl,
            ...(price !== undefined ? { price } : {}),
            excerpt: text.slice(0, 800),
          },
        };
      } finally {
        await params.controller.closeSession(session).catch(() => undefined);
      }
    },
  });

  return { graph, rows: reducer.rows() };
}
