// Blink Procedural Skill Engine contracts (Trace -> Compile -> 0-LLM Replay -> Step-N Self-Heal).

export interface SemanticTarget {
  role?: string;
  accessibleName?: string;
  labelText?: string;
  testId?: string;
  nearbyText?: string;
  cssFallback: string;
  frameUrlPattern?: string;
}

export type StepAction =
  | { type: 'navigate'; urlTemplate: string }
  | { type: 'batch_fill'; fields: Array<{ target: SemanticTarget; valueTemplate: string }> }
  | { type: 'click'; target: SemanticTarget; requiresConfirm?: boolean }
  | {
      type: 'wait_for';
      condition: 'network_idle' | 'url_match' | 'selector_visible';
      value?: string;
      timeoutMs?: number;
    }
  | { type: 'extract_json'; schemaId: string; source: 'network_tap' | 'dom'; urlPattern?: string }
  | { type: 'clear_overlay'; target?: SemanticTarget }
  | { type: 'inspect_media'; sampleMs?: number };

export interface SkillParameter {
  type: 'string' | 'number' | 'boolean';
  required: boolean;
  defaultValue?: string | number | boolean;
  description: string;
}

export interface CompiledSkill {
  id: string;
  name: string;
  domain: string;
  urlPatterns: string[];
  intentTriggers: string[];
  parameters: Record<string, SkillParameter>;
  steps: StepAction[];
  successCount: number;
  healCount: number;
  lastVerifiedAt: number;
  version: number;
}

export interface RecordedTraceStep {
  at: number;
  url: string;
  tool: 'navigate' | 'click' | 'set' | 'fill_form' | 'wait' | 'clear_overlay' | 'inspect_media' | 'read_network_json';
  target?: SemanticTarget;
  value?: string | boolean;
  fields?: Array<{ target: SemanticTarget; value: string | boolean }>;
  ok: boolean;
  effectVerdict?: 'changed' | 'none' | 'unattributable';
  quarantinedPopupCount?: number;
  sensitiveCategory?: 'submit' | 'pay' | 'delete' | 'grant' | 'upload' | 'script';
}

export interface RecordedTrace {
  runId: string;
  intent: string;
  startUrl: string;
  domain: string;
  steps: RecordedTraceStep[];
  startedAt: number;
  finishedAt?: number;
}

export interface StepHealRequest {
  skillId: string;
  skillName: string;
  stepIndex: number;
  failedStep: StepAction;
  error: string;
  /** Compact current page outline (from snapshot) sent to Lane 1 for single-step repair. */
  outline: string;
}

export interface StepHealResult {
  healed: boolean;
  patchedStep?: StepAction;
  reason?: string;
}

export type Lane1StepResolver = (request: StepHealRequest) => Promise<StepHealResult>;

export interface ReplayStepOutcome {
  stepIndex: number;
  type: StepAction['type'];
  ok: boolean;
  elapsedMs: number;
  healed: boolean;
  confirmedByUser?: boolean;
  error?: string;
  data?: unknown;
}

export interface ReplayOutcome {
  ok: boolean;
  skillId: string;
  skillVersion: number;
  usedFastPath: boolean;
  llmCalls: number;
  healedSteps: number[];
  elapsedMs: number;
  steps: ReplayStepOutcome[];
  error?: string;
}
