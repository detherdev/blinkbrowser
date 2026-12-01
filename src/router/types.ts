// Blink Multi-Lane Router: deterministic complexity classification across Lane 0, Lane 1, and Lane 2.

export type ExecutionLane = 'lane0' | 'lane1' | 'lane2';

export interface TurnSignals {
  /** 1-based turn number in the current run. */
  turn: number;
  /** Consecutive tool errors observed by loop guards. */
  consecutiveErrors: number;
  /** Most recent tool executed in the previous turn. */
  lastToolName?: string;
  /** Effect verdict of the most recent page action. */
  lastEffect?: 'changed' | 'none' | 'unattributable';
  /** Whether the outgoing turn contains images (screenshots or user image attachments). */
  hasImages: boolean;
  /** Estimated input tokens for this turn. */
  contextTokens: number;
  /** True when the loop is running its final salvage turn (done-only). */
  isSalvage?: boolean;
  /** True when a distinct Lane-1 fast model is configured and usable. */
  hasFastModel: boolean;
  /** True when the configured fast model supports vision inputs. */
  fastSupportsVision: boolean;
}

export interface LaneDecision {
  lane: ExecutionLane;
  reason: string;
  /** Optional lower reasoning effort for Lane-1 turns to minimize latency. */
  preferredEffort?: 'none' | 'low';
}
