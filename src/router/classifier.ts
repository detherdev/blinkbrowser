import type { LaneDecision, TurnSignals } from './types';

/** Routine continuation tools that a sub-second Lane-1 model handles reliably once Lane 2 has planned. */
const FAST_CONTINUATION_TOOLS = new Set([
  'snapshot',
  'find',
  'click',
  'scroll',
  'hover',
  'set',
  'type',
  'fill_form',
  'navigate',
  'wait',
  'press',
  'tabs',
  'inspect_media',
  'clear_overlay',
]);

/**
 * Classifies an agent turn into Lane 1 (sub-second fast execution) or Lane 2 (frontier deep reasoning).
 * Lane 0 (0-LLM deterministic skill replay / shield) is invoked upstream before the LLM turn.
 */
export function classifyTurn(signals: TurnSignals): LaneDecision {
  if (!signals.hasFastModel) {
    return { lane: 'lane2', reason: 'no fast model configured' };
  }
  if (signals.isSalvage) {
    return { lane: 'lane2', reason: 'salvage synthesis uses deep model' };
  }
  if (signals.consecutiveErrors >= 1) {
    return { lane: 'lane2', reason: 'escalated to deep model after error' };
  }
  if (signals.lastEffect === 'none' || signals.lastEffect === 'unattributable') {
    return { lane: 'lane2', reason: 'escalated to deep model after ineffective action' };
  }
  if (signals.hasImages && !signals.fastSupportsVision) {
    return { lane: 'lane2', reason: 'fast model lacks vision support' };
  }
  if (signals.turn <= 1) {
    return { lane: 'lane2', reason: 'initial planning turn uses deep model' };
  }
  if (signals.lastToolName && FAST_CONTINUATION_TOOLS.has(signals.lastToolName)) {
    return {
      lane: 'lane1',
      reason: `routine continuation after ${signals.lastToolName}`,
      preferredEffort: 'none',
    };
  }
  return { lane: 'lane2', reason: 'default deep reasoning' };
}
