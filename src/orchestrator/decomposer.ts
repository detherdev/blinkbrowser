// Deterministic orchestration mode classifier (Lane 0) deciding between linear, fan_out_compare, and race_first_winner.
import type { OrchestrationMode } from './types';

const RACE_PATTERNS = [
  /\b(find|get|open|play)\b.*\b(working|live)\b.*\b(stream|feed|mirror|broadcast|link)\b/i,
  /\b(nba|nfl|mlb|nhl|ufc|soccer|game|match)\b.*\b(stream|live)\b/i,
  /\brace\b.*\b(mirrors?|links?|candidates?|tabs?)\b/i,
  /\bfirst\s+(working|available|live)\b/i,
];

const COMPARE_PATTERNS = [
  /\b(compare|cheapest|best\s+price|lowest\s+price|price\s+check)\b/i,
  /\bacross\s+(\d+|multiple|several|all|these)\s+(stores?|sites?|retailers?|tabs?|airlines?|hotels?)\b/i,
  /\bcheck\s+(prices?|availability|inventory)\s+(on|at|across)\b/i,
];

export interface DecompositionResult {
  mode: OrchestrationMode;
  reason: string;
}

/** Classifies a user prompt (and optional explicit candidate URLs) into linear, fan_out_compare, or race_first_winner. */
export function classifyOrchestrationIntent(
  prompt: string,
  candidateUrls: readonly string[] = [],
): DecompositionResult {
  const text = prompt.trim();
  if (RACE_PATTERNS.some(re => re.test(text))) {
    return { mode: 'race_first_winner', reason: 'matched first-winner live stream / mirror racing intent' };
  }
  if (COMPARE_PATTERNS.some(re => re.test(text))) {
    return { mode: 'fan_out_compare', reason: 'matched multi-site comparison intent' };
  }
  if (candidateUrls.length >= 2) {
    return { mode: 'fan_out_compare', reason: `${candidateUrls.length} candidate URLs supplied` };
  }
  return { mode: 'linear', reason: 'single-tab linear workflow' };
}
