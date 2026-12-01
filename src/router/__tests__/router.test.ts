import { describe, expect, it } from 'vitest';
import { classifyTurn, selectModelForTurn } from '../index';

describe('Blink Multi-Lane Router', () => {
  const deep = { id: 'deep', profile: { vision: true } };
  const fastVision = { id: 'fast-vision', profile: { vision: true } };
  const fastTextOnly = { id: 'fast-text', profile: { vision: false } };

  it('always selects Lane 2 when no fast model is configured', () => {
    const res = selectModelForTurn(deep, undefined, {
      turn: 3,
      consecutiveErrors: 0,
      lastToolName: 'click',
      lastEffect: 'changed',
      hasImages: false,
      contextTokens: 2000,
    });
    expect(res.model).toBe(deep);
    expect(res.decision.lane).toBe('lane2');
  });

  it('uses Lane 2 for turn 1 initial planning', () => {
    const decision = classifyTurn({
      turn: 1,
      consecutiveErrors: 0,
      hasImages: false,
      contextTokens: 1500,
      hasFastModel: true,
      fastSupportsVision: true,
    });
    expect(decision.lane).toBe('lane2');
  });

  it('routes clean routine continuation turns to Lane 1 with low-latency effort', () => {
    const res = selectModelForTurn(deep, fastVision, {
      turn: 2,
      consecutiveErrors: 0,
      lastToolName: 'click',
      lastEffect: 'changed',
      hasImages: false,
      contextTokens: 3200,
    });
    expect(res.model).toBe(fastVision);
    expect(res.decision.lane).toBe('lane1');
    expect(res.decision.preferredEffort).toBe('none');
  });

  it('escalates back to Lane 2 after any tool error or ineffective action', () => {
    const afterError = selectModelForTurn(deep, fastVision, {
      turn: 3,
      consecutiveErrors: 1,
      lastToolName: 'click',
      lastEffect: 'changed',
      hasImages: false,
      contextTokens: 3500,
    });
    expect(afterError.model).toBe(deep);
    expect(afterError.decision.lane).toBe('lane2');

    const afterNoEffect = selectModelForTurn(deep, fastVision, {
      turn: 4,
      consecutiveErrors: 0,
      lastToolName: 'click',
      lastEffect: 'none',
      hasImages: false,
      contextTokens: 3500,
    });
    expect(afterNoEffect.model).toBe(deep);
    expect(afterNoEffect.decision.lane).toBe('lane2');
  });

  it('escalates to Lane 2 when images are present and the fast model lacks vision', () => {
    const res = selectModelForTurn(deep, fastTextOnly, {
      turn: 3,
      consecutiveErrors: 0,
      lastToolName: 'snapshot',
      hasImages: true,
      contextTokens: 4000,
    });
    expect(res.model).toBe(deep);
    expect(res.decision.lane).toBe('lane2');
  });

  it('always uses Lane 2 for salvage synthesis', () => {
    const res = selectModelForTurn(deep, fastVision, {
      turn: 5,
      consecutiveErrors: 0,
      lastToolName: 'click',
      lastEffect: 'changed',
      hasImages: false,
      contextTokens: 4000,
      isSalvage: true,
    });
    expect(res.model).toBe(deep);
    expect(res.decision.lane).toBe('lane2');
  });
});
