import { classifyTurn } from './classifier';
import type { LaneDecision, TurnSignals } from './types';

export interface RoutableModel {
  profile: { vision: boolean };
}

export function selectModelForTurn<T extends RoutableModel>(
  deepModel: T,
  fastModel: T | undefined,
  signals: Omit<TurnSignals, 'hasFastModel' | 'fastSupportsVision'>,
): { model: T; decision: LaneDecision } {
  const decision = classifyTurn({
    ...signals,
    hasFastModel: Boolean(fastModel),
    fastSupportsVision: Boolean(fastModel?.profile.vision),
  });
  return {
    model: decision.lane === 'lane1' && fastModel ? fastModel : deepModel,
    decision,
  };
}
