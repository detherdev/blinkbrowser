import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { IDBFactory } from 'fake-indexeddb';
import { closeDb } from '@src/store/db';
import type { ToolRow } from '@src/ui/protocol';
import type { ComparisonRow, ExecutionGraph } from '@src/orchestrator';
import { computeShieldStats, OperatorDeckHud } from '../OperatorDeckHud';
import { ParallelBoard } from '../ParallelBoard';
import { extractTraceSteps, SaveSkillBar } from '../SaveSkillBar';

afterEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

describe('Blink M5 Operator Deck UI', () => {
  const sampleTools: ToolRow[] = [
    {
      toolCallId: 't1',
      tool: 'navigate',
      args: { url: 'https://streams.example/live' },
      status: 'done',
    },
    {
      toolCallId: 't2',
      tool: 'clear_overlay',
      args: {},
      status: 'done',
      result: { data: { neutralized: ['div#trap-1', 'div#trap-2'] } },
    },
    {
      toolCallId: 't3',
      tool: 'click',
      args: { target: { ref: 'e4', role: 'button', name: 'Play' } },
      status: 'done',
      result: {
        receipt: {
          quarantinedPopups: [
            { url: 'https://popads.net/1', reason: 'ad' },
            { url: 'https://popads.net/2', reason: 'ad' },
          ],
        },
      },
    },
    {
      toolCallId: 't4',
      tool: 'inspect_media',
      args: {},
      status: 'done',
      result: { data: { bestVerdict: 'live_playing' } },
    },
  ];

  it('computes live pop-under, overlay, and media telemetry and renders OperatorDeckHud', () => {
    const stats = computeShieldStats(sampleTools);
    expect(stats).toEqual({ popupsBlocked: 2, overlaysCleared: 2, mediaVerdict: 'live_playing' });

    const html = renderToStaticMarkup(
      <OperatorDeckHud
        active={false}
        hasFastModel={true}
        adShieldScope="agent_tabs"
        tools={sampleTools}
        onOpenSettings={() => undefined}
      />,
    );
    expect(html).toContain('LANE 1/2 · HYBRID');
    expect(html).toContain('Shield: Agent Tabs');
    expect(html).toContain('2 pop · 2 ovl');
    expect(html).toContain('media: live_playing');
  });

  it('renders ParallelBoard for both candidate race and multi-store comparison modes', () => {
    const raceGraph: ExecutionGraph = {
      runId: 'race-1',
      mode: 'race_first_winner',
      maxConcurrency: 3,
      winnerJobId: 'm3',
      createdAt: 1,
      updatedAt: 2,
      jobs: [
        {
          jobId: 'm1',
          hostname: 'mirror1.example',
          startUrl: 'https://mirror1.example',
          objective: 'verify live',
          status: 'cancelled_loser',
          elapsedMs: 420,
          usedFastPath: false,
          popupsBlocked: 2,
        },
        {
          jobId: 'm3',
          hostname: 'mirror3.example',
          startUrl: 'https://mirror3.example',
          objective: 'verify live',
          tabId: 55,
          status: 'won',
          elapsedMs: 390,
          usedFastPath: true,
          popupsBlocked: 1,
        },
      ],
    };

    const raceHtml = renderToStaticMarkup(<ParallelBoard graph={raceGraph} onFocusTab={() => undefined} />);
    expect(raceHtml).toContain('Candidate Race');
    expect(raceHtml).toContain('mirror3.example');
    expect(raceHtml).toContain('0-LLM');
    expect(raceHtml).toContain('won');

    const compareGraph: ExecutionGraph = { ...raceGraph, mode: 'fan_out_compare', winnerJobId: undefined };
    const rows: ComparisonRow[] = [
      {
        jobId: 's1',
        hostname: 'store-b.example',
        url: 'https://store-b.example',
        tabId: 12,
        elapsedMs: 210,
        usedFastPath: true,
        popupsBlocked: 0,
        status: 'completed',
        data: { price: 94.5 },
        arrivedAt: 100,
      },
    ];
    const compareHtml = renderToStaticMarkup(
      <ParallelBoard graph={compareGraph} rows={rows} onFocusTab={() => undefined} />,
    );
    expect(compareHtml).toContain('Parallel Comparison Board');
    expect(compareHtml).toContain('$94.50');
    expect(compareHtml).toContain('Focus Tab');
  });

  it('extracts compilable trace steps and renders SaveSkillBar for multi-step runs', () => {
    const steps = extractTraceSteps(sampleTools, 'https://streams.example/live');
    expect(steps.length).toBe(4);
    const html = renderToStaticMarkup(
      <SaveSkillBar runId="r1" intent="Open live stream" startUrl="https://streams.example/live" tools={sampleTools} />,
    );
    expect(html).toContain('Compile &amp; Save Skill: 4 steps');
    expect(html).toContain('Save Skill');
  });
});
