// Real-Chrome autorun benchmarks verifying Citrus Browser's 5 core pillars end-to-end:
// 1. citrus-speed: fast navigation readiness on beacon-heavy SPA + fast snapshot/click
// 2. citrus-ad-maze: transparent click-trap X-ray, auditable clear_overlay, nested player frame & inspect_media
// 3. citrus-parallel-race: multi-tab first-winner CandidateRacer over ChromeTabPoolHost + loser closure
// 4. citrus-parallel-compare: multi-tab WorkerPool + CompareReducer structured price extraction
// 5. citrus-skill-replay: 0-LLM CDP replay via sessionToReplayPort + deterministic confirmation & payment gates
import { controllerReady } from '@src/extension/layer';
import { createAgentSession } from '@src/extension/agent-session';
import { ChromeTabPoolHost } from '@src/extension/orchestrator-host';
import { CitrusCursor } from '@src/extension/cursor';
import { closeFloatingBar, openFloatingBar } from '@src/extension/floating-bar';
import { runCandidateRace, runParallelCompare } from '@src/extension/parallel-runtime';
import { sessionToReplayPort } from '@src/extension/skill-runtime';
import { SessionGraphStore } from '@src/orchestrator';
import { replaySkill } from '@src/skills';
import type { CompiledSkill } from '@src/skills';
import { FIXTURE_CROSS_ORIGIN, FIXTURE_ORIGIN, FIXTURE_PORT } from '../fixtures-config';
import { defineCheck } from './registry';
import { assert, sleep, withTab } from './helpers';

async function runSpeedBenchmark() {
  return withTab('about:blank', async tab => {
    const controller = await controllerReady;
    const session = createAgentSession(controller);
    try {
      await session.share(tab.tabId);
      const navStart = performance.now();
      const nav = await session.call('navigate', {
        tabId: tab.tabId,
        url: `${FIXTURE_ORIGIN}/slow-beacon-spa.html`,
        readiness: 'fast',
      });
      const navMs = Math.round(performance.now() - navStart);
      assert(nav.ok, `fast navigate failed: ${nav.text}`);
      assert(navMs < 3000, `fast navigate took ${navMs}ms on continuous-beacon SPA (expected < 3000ms)`);

      const snapStart = performance.now();
      const snap = await session.call('snapshot', { tabId: tab.tabId });
      const snapMs = Math.round(performance.now() - snapStart);
      assert(snap.ok, `snapshot failed: ${snap.text}`);
      const btnRef = /\[([a-z]\d+)\][^\n]*Open Live Feed/i.exec(snap.text ?? '')?.[1];
      assert(btnRef, `could not locate Open Live Feed button in snapshot:\n${snap.text}`);

      const clickStart = performance.now();
      const clicked = await session.call('click', { tabId: tab.tabId, target: { ref: btnRef } });
      const clickMs = Math.round(performance.now() - clickStart);
      assert(clicked.ok, `click failed: ${clicked.text}`);

      const read = await session.call('read', { tabId: tab.tabId });
      assert((read.text ?? '').includes('Feed opened cleanly'), `expected Feed opened cleanly, got:\n${read.text}`);
      return { navMs, snapMs, clickMs };
    } finally {
      await controller.closeSession(session);
    }
  });
}

async function runAdMazeBenchmark() {
  return withTab(`${FIXTURE_ORIGIN}/adversarial-stream-maze.html`, async tab => {
    const controller = await controllerReady;
    const session = createAgentSession(controller);
    try {
      await session.share(tab.tabId);
      const start = performance.now();
      const snap = await session.call('snapshot', { tabId: tab.tabId });
      assert(snap.ok, `snapshot failed: ${snap.text}`);

      const playRef = /\[([a-z]\d+)\][^\n]*(?:Start Live Stream|Play Live Game Stream)/i.exec(snap.text ?? '')?.[1];
      assert(playRef, `real player button inside nested iframe missing from snapshot:\n${snap.text}`);

      // Clear any stacked full-viewport transparent traps (#trap-1, #trap-2) if click is obscured.
      let clickRes = await session.call('click', { tabId: tab.tabId, target: { ref: playRef } });
      let clearedOverlays = 0;
      if (!clickRes.ok) {
        const clearRes = await session.call('clear_overlay', { tabId: tab.tabId, target: { ref: playRef } });
        assert(clearRes.ok, `clear_overlay failed: ${clearRes.text}`);
        clearedOverlays = ((clearRes.data as { neutralized?: unknown[] } | undefined)?.neutralized ?? []).length;
        clickRes = await session.call('click', { tabId: tab.tabId, target: { ref: playRef } });
      }
      assert(clickRes.ok, `click on real player button failed after overlay clear: ${clickRes.text}`);

      const media = await session.call('inspect_media', { tabId: tab.tabId, sampleMs: 650 });
      assert(media.ok, `inspect_media failed: ${media.text}`);
      const data = media.data as { bestVerdict?: string; videos?: unknown[] } | undefined;
      assert(
        data?.bestVerdict === 'live_playing' || data?.bestVerdict === 'vod_playing',
        `expected live_playing verdict, got ${String(data?.bestVerdict)} (${media.text})`,
      );
      return {
        elapsedMs: Math.round(performance.now() - start),
        clearedOverlays,
        verdict: data?.bestVerdict,
        videoCount: data?.videos?.length ?? 0,
      };
    } finally {
      await controller.closeSession(session);
    }
  });
}

async function runParallelRaceBenchmark() {
  const controller = await controllerReady;
  const host = new ChromeTabPoolHost();
  const store = new SessionGraphStore();
  const runId = `autorun-race-${Date.now()}`;
  // Three distinct loopback hosts so DomainMutex runs all 3 candidate mirrors truly concurrently!
  const urls = [
    `${FIXTURE_ORIGIN}/stream-mirror-dead.html`,
    `${FIXTURE_CROSS_ORIGIN}/stream-mirror-ad.html`,
    `http://[::1]:${FIXTURE_PORT}/adversarial-stream-maze.html`,
  ];

  const outcome = await runCandidateRace({
    runId,
    urls,
    objective: 'Find live playing NBA stream mirror',
    mode: 'media',
    maxConcurrency: 3,
    host,
    store,
    controller,
    blockedSites: [],
  });

  try {
    assert(outcome.won, `expected candidate race to find a winner; jobs: ${JSON.stringify(outcome.graph.jobs)}`);
    assert(
      outcome.winner?.startUrl.endsWith('/adversarial-stream-maze.html'),
      `expected adversarial-stream-maze.html to win, got ${outcome.winner?.startUrl}`,
    );
    assert(outcome.winner?.tabId !== undefined, 'winner should have an active tabId');
    assert(
      host.activeWorkerTabs().length === 0,
      `expected 0 remaining background worker tabs, found ${host.activeWorkerTabs().length}`,
    );
    return {
      totalElapsedMs: outcome.totalElapsedMs,
      winnerUrl: outcome.winner.startUrl,
      winnerTabId: outcome.winner.tabId,
      jobStatuses: outcome.graph.jobs.map(j => ({ url: j.startUrl, status: j.status, elapsedMs: j.elapsedMs })),
    };
  } finally {
    if (outcome.winner?.tabId !== undefined) {
      await chrome.tabs.remove(outcome.winner.tabId).catch(() => undefined);
    }
    await store.removeGraph(runId).catch(() => undefined);
  }
}

async function runParallelCompareBenchmark() {
  const controller = await controllerReady;
  const host = new ChromeTabPoolHost();
  const store = new SessionGraphStore();
  const runId = `autorun-compare-${Date.now()}`;
  const urls = [
    `${FIXTURE_ORIGIN}/store-a.html`,
    `${FIXTURE_CROSS_ORIGIN}/store-b.html`,
    `http://[::1]:${FIXTURE_PORT}/store-c.html`,
  ];

  const start = performance.now();
  const { graph, rows } = await runParallelCompare({
    runId,
    urls,
    objective: 'Compare keyboard prices across stores',
    maxConcurrency: 3,
    host,
    store,
    controller,
    blockedSites: [],
  });

  try {
    assert(rows.length === 3, `expected 3 comparison rows, got ${rows.length}`);
    const completed = rows.filter(r => r.status === 'completed');
    assert(completed.length === 3, `expected all 3 stores to complete, got ${completed.length}`);
    return {
      totalElapsedMs: Math.round(performance.now() - start),
      rowCount: rows.length,
      rows: rows.map(r => ({
        url: r.url,
        title: r.data?.title,
        price: r.data?.price,
        elapsedMs: r.elapsedMs,
      })),
    };
  } finally {
    for (const job of graph.jobs) {
      if (job.tabId !== undefined) await host.closeTab(job.tabId).catch(() => undefined);
    }
    await store.removeGraph(runId).catch(() => undefined);
  }
}

async function runSkillReplayBenchmark() {
  return withTab(`${FIXTURE_ORIGIN}/checkout-form.html`, async tab => {
    const controller = await controllerReady;
    const session = createAgentSession(controller);
    try {
      await session.share(tab.tabId);
      const skill: CompiledSkill = {
        id: 'autorun-checkout-skill',
        name: 'Express Checkout Fill',
        domain: 'localhost',
        urlPatterns: ['*://localhost*/checkout-form.html'],
        intentTriggers: ['fill express checkout'],
        parameters: {
          fullName: { type: 'string', required: true, defaultValue: 'Ada Lovelace', description: 'Recipient name' },
          email: { type: 'string', required: true, defaultValue: 'ada@example.com', description: 'Email' },
          city: { type: 'string', required: true, defaultValue: 'San Francisco', description: 'City' },
          postal: { type: 'string', required: true, defaultValue: '94107', description: 'Postal code' },
        },
        steps: [
          {
            type: 'batch_fill',
            fields: [
              {
                target: { role: 'textbox', accessibleName: 'Full name', cssFallback: '#full-name' },
                valueTemplate: '{{fullName}}',
              },
              {
                target: { role: 'textbox', accessibleName: 'Email', cssFallback: '#email' },
                valueTemplate: '{{email}}',
              },
              {
                target: { role: 'textbox', accessibleName: 'City', cssFallback: '#city' },
                valueTemplate: '{{city}}',
              },
              {
                target: { role: 'textbox', accessibleName: 'Postal code', cssFallback: '#postal' },
                valueTemplate: '{{postal}}',
              },
            ],
          },
          {
            type: 'click',
            target: { role: 'button', accessibleName: 'Continue to payment', cssFallback: '#continue-payment' },
            requiresConfirm: true,
          },
        ],
        successCount: 0,
        healCount: 0,
        lastVerifiedAt: Date.now(),
        version: 1,
      };

      const port = sessionToReplayPort(session, tab.tabId);

      // 1. Fail-closed confirmation gate: declining onConfirm blocks the consequential click before Chrome dispatch.
      const declined = await replaySkill({
        skill,
        layer: port,
        persist: false,
        onConfirm: async () => false,
      });
      assert(!declined.ok, 'expected replay to fail closed when consequential confirmation is declined');

      // 2. Approving confirmation fills all 4 checkout inputs in 0 LLM calls, and browser-control's hard
      //    payment-vocabulary boundary (Invariant 11) STILL halts at "Continue to payment" (USER_STEP).
      let confirmPrompts = 0;
      const checkoutRes = await replaySkill({
        skill,
        layer: port,
        persist: false,
        onConfirm: async () => {
          confirmPrompts++;
          return true;
        },
      });
      assert(confirmPrompts === 1, `expected 1 confirmation prompt, got ${confirmPrompts}`);
      assert(checkoutRes.steps[0]?.ok === true, `expected 0-LLM batch_fill step 0 to succeed: ${checkoutRes.error}`);
      assert(
        !checkoutRes.ok && /USER_STEP/i.test(checkoutRes.error ?? ''),
        `expected Invariant 11 USER_STEP payment handover on "Continue to payment", got: ${checkoutRes.error}`,
      );

      // 3. Full end-to-end 0-LLM skill replay (navigate + click) completes cleanly with 0 LLM calls.
      const feedSkill: CompiledSkill = {
        id: 'autorun-feed-skill',
        name: 'Open Live Feed',
        domain: 'localhost',
        urlPatterns: ['*://localhost*/slow-beacon-spa.html'],
        intentTriggers: ['open live feed'],
        parameters: {},
        steps: [
          { type: 'navigate', urlTemplate: `${FIXTURE_ORIGIN}/slow-beacon-spa.html` },
          {
            type: 'click',
            target: { role: 'button', accessibleName: 'Open Live Feed', cssFallback: '#continue-btn' },
          },
        ],
        successCount: 0,
        healCount: 0,
        lastVerifiedAt: Date.now(),
        version: 1,
      };
      const feedRes = await replaySkill({ skill: feedSkill, layer: port, persist: false });
      assert(feedRes.ok, `expected full 0-LLM feed skill to succeed: ${feedRes.error}`);
      assert(feedRes.usedFastPath && feedRes.llmCalls === 0, `expected 0 LLM calls, got ${feedRes.llmCalls}`);

      const read = await session.call('read', { tabId: tab.tabId });
      assert((read.text ?? '').includes('Feed opened cleanly'), `expected Feed opened cleanly, got:\n${read.text}`);
      return {
        checkoutFillMs: checkoutRes.steps[0].elapsedMs,
        paymentBoundaryHeld: true,
        fullReplayMs: feedRes.elapsedMs,
        llmCalls: feedRes.llmCalls,
        confirmPrompts,
      };
    } finally {
      await controller.closeSession(session);
    }
  });
}

defineCheck({
  name: 'citrus-speed',
  title: 'Citrus Speed (Beacon-Heavy SPA)',
  description: 'Verifies fast navigation readiness, snapshot, and click latency on a continuous-beacon SPA.',
  run: runSpeedBenchmark,
});

defineCheck({
  name: 'citrus-ad-maze',
  title: 'Citrus Ad-Maze Turing Test',
  description: 'Verifies overlay X-ray, auditable clear_overlay, nested player click, and live_playing media verdict.',
  run: runAdMazeBenchmark,
});

defineCheck({
  name: 'citrus-parallel-race',
  title: 'Citrus Parallel Candidate Race',
  description: 'Races 3 stream mirror tabs concurrently, promotes live winner, and closes losers.',
  run: runParallelRaceBenchmark,
});

defineCheck({
  name: 'citrus-parallel-compare',
  title: 'Citrus Parallel Compare',
  description: 'Fans out across 3 store pages concurrently and reduces structured comparison rows.',
  run: runParallelCompareBenchmark,
});

defineCheck({
  name: 'citrus-skill-replay',
  title: 'Citrus 0-LLM Skill Replay & Policy Gate',
  description: 'Verifies 0-LLM CDP form replay and fail-closed consequential confirmation gate in real Chrome.',
  run: runSkillReplayBenchmark,
});

defineCheck({
  name: 'citrus-benchmarks',
  title: 'Citrus Full Benchmark Suite',
  description: 'Runs all 5 real-Chrome Citrus benchmarks (speed, ad-maze, parallel race, compare, 0-LLM skill replay).',
  async run() {
    const speed = await runSpeedBenchmark();
    const adMaze = await runAdMazeBenchmark();
    const parallelRace = await runParallelRaceBenchmark();
    const parallelCompare = await runParallelCompareBenchmark();
    const skillReplay = await runSkillReplayBenchmark();
    return { speed, adMaze, parallelRace, parallelCompare, skillReplay };
  },
});

defineCheck({
  name: 'citrus-overlay-cursor',
  title: 'Citrus Floating Command Bar & Visual Cursor',
  description:
    'Mounts the on-page floating command bar and fast Citrus cursor, verifies closed Shadow DOM isolation from browser-control snapshots, and captures a visual screenshot.',
  async run() {
    return withTab(`${FIXTURE_ORIGIN}/slow-beacon-spa.html`, async tab => {
      const controller = await controllerReady;
      const session = createAgentSession(controller);
      const cursor = new CitrusCursor();
      try {
        await session.share(tab.tabId);
        await openFloatingBar(tab.tabId);
        await sleep(300);
        cursor.move(tab.tabId, 160, 210, 'Click', true);
        await chrome.scripting.executeScript({
          target: { tabId: tab.tabId },
          func: () => {
            const api = (globalThis as unknown as { __citrusFloatingBar?: { previewAnswer?: (m: string) => void } })
              .__citrusFloatingBar;
            api?.previewAnswer?.(
              [
                'Based on **2026 testing**, the top distance drivers are:',
                '1. **Callaway Quantum Max — #1 overall** (255.2 avg. yds). Best all-around distance head.',
                '2. **TaylorMade Qi4D LS — #2** (253.6 avg. yds). Low-spin tour profile.',
                '**Key buying tip**',
                '- Get fitted for shaft flex and loft ([Fitting Guide](https://example.com/fit)).',
              ].join('\n'),
            );
          },
        });
        await sleep(250);

        // Verify both overlays exist on documentElement with aria-hidden="true"
        const [domCheck] = await chrome.scripting.executeScript({
          target: { tabId: tab.tabId },
          func: () => ({
            hasBar: Boolean(document.querySelector('[data-citrus-floating-bar][aria-hidden="true"]')),
            hasCursor: Boolean(document.querySelector('[data-citrus-cursor][aria-hidden="true"]')),
          }),
        });
        assert(domCheck?.result?.hasBar, 'floating command bar should be mounted with aria-hidden="true"');
        assert(domCheck?.result?.hasCursor, 'Citrus visual cursor should be mounted with aria-hidden="true"');

        // Verify browser-control snapshot stays 100% blind to both closed Shadow DOM overlays
        const snap = await session.call('snapshot', { tabId: tab.tabId });
        assert(snap.ok, `snapshot failed: ${snap.text}`);
        assert(
          !(snap.text ?? '').includes('Ask Citrus') &&
            !(snap.text ?? '').includes('Citrus Command Bar') &&
            !(snap.text ?? '').includes('Callaway Quantum Max'),
          `floating bar leaked into browser-control snapshot:\n${snap.text}`,
        );

        await chrome.tabs.update(tab.tabId, { active: true });
        await sleep(200);
        const activeTabInfo = await chrome.tabs.get(tab.tabId);
        const image = await chrome.tabs.captureVisibleTab(activeTabInfo.windowId, { format: 'png' });

        await closeFloatingBar(tab.tabId);
        cursor.clear(tab.tabId);
        return { isolatedFromSnapshot: true, image };
      } finally {
        await closeFloatingBar(tab.tabId).catch(() => undefined);
        cursor.clear(tab.tabId);
        await controller.closeSession(session);
      }
    });
  },
});
