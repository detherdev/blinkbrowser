import { describe, expect, it } from 'vitest';
import { extractFirstPrice, pickRealPlayRef } from '../parallel-runtime';
import { matchCompiledSkill } from '../skill-runtime';
import type { CompiledSkill } from '@src/skills';
import { INITIAL, reduce } from '@src/side-panel/state';
import type { ExecutionGraph } from '@src/orchestrator';

const SAMPLE_SKILL: CompiledSkill = {
  id: 'skill-checkout-1',
  name: 'Express Checkout',
  domain: 'shop.example.com',
  urlPatterns: ['https://shop.example.com/*'],
  intentTriggers: ['fill shipping checkout form'],
  parameters: {
    city: { type: 'string', required: false, defaultValue: 'Seattle', description: 'City' },
  },
  steps: [{ type: 'inspect_media', sampleMs: 500 }],
  successCount: 3,
  healCount: 0,
  lastVerifiedAt: 1,
  version: 1,
};

describe('Citrus live runtime bridges', () => {
  it('matches explicit /skill invocations with parameters and exact intent triggers', () => {
    const explicit = matchCompiledSkill([SAMPLE_SKILL], '/skill:express-checkout city="San Francisco" zip=94107');
    expect(explicit?.skill.id).toBe('skill-checkout-1');
    expect(explicit?.params).toEqual({ city: 'San Francisco', zip: '94107' });

    const byName = matchCompiledSkill([SAMPLE_SKILL], 'express checkout');
    expect(byName?.skill.id).toBe('skill-checkout-1');

    const byTrigger = matchCompiledSkill([SAMPLE_SKILL], 'Fill shipping checkout form!');
    expect(byTrigger?.skill.id).toBe('skill-checkout-1');

    const unrelated = matchCompiledSkill([SAMPLE_SKILL], 'Find me an NBA live stream');
    expect(unrelated).toBeNull();
  });

  it('picks real player buttons and skips ad/download decoy links', () => {
    const outline = [
      '  [a1] link «▶ PLAY HD NOW (AD)»',
      '  [a2] link «DOWNLOAD PLAYER»',
      '  [f1e3] button «▶ Start Live Stream»',
    ].join('\n');
    expect(pickRealPlayRef(outline)).toBe('f1e3');
  });

  it('extracts currency prices cleanly from page text or JSON payloads', () => {
    expect(extractFirstPrice('Special offer: $1,249.95 in stock')).toBe(1249.95);
    expect(extractFirstPrice('{"price":"$89"}')).toBe(89);
    expect(extractFirstPrice('No pricing listed here')).toBeUndefined();
  });

  it('updates PanelState executionGraph on execution_graph events and clears on new bound conversation', () => {
    const graph: ExecutionGraph = {
      runId: 'conv-1',
      mode: 'race_first_winner',
      maxConcurrency: 3,
      jobs: [
        {
          jobId: 'race-1',
          hostname: 'mirror1.example',
          startUrl: 'https://mirror1.example/live',
          objective: 'Find live stream',
          status: 'won',
          tabId: 42,
          elapsedMs: 620,
          usedFastPath: true,
          popupsBlocked: 2,
        },
      ],
      winnerJobId: 'race-1',
      createdAt: 100,
      updatedAt: 720,
    };

    const withGraph = reduce(INITIAL, {
      type: 'execution_graph',
      seq: 1,
      conversationId: 'conv-1',
      graph,
      rows: [],
    });
    expect(withGraph.executionGraph?.graph.winnerJobId).toBe('race-1');

    const cleared = reduce(withGraph, {
      type: 'bound',
      seq: 2,
      conversationId: 'conv-2',
    });
    expect(cleared.executionGraph).toBeNull();
  });
});
