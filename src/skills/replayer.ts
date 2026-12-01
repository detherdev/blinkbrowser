// Zero-LLM Deterministic Skill Replayer: replays CompiledSkills directly through src/browser-control/index.ts,
// enforces deterministic confirmation gates outside the LLM, and delegates single broken steps to Step-N self-healing.
import { isConsequentialTarget } from './compiler';
import { healSkillStep } from './healer';
import { recordSkillSuccess } from './store';
import type {
  CompiledSkill,
  Lane1StepResolver,
  ReplayOutcome,
  ReplayStepOutcome,
  SemanticTarget,
  StepAction,
} from './types';

export interface ReplayStepResult {
  ok: boolean;
  error?: string;
  data?: unknown;
}

/** Minimal browser-control execution port (wired through src/browser-control/index.ts in production). */
export interface ReplayLayerPort {
  navigate(url: string): Promise<ReplayStepResult>;
  click(target: SemanticTarget): Promise<ReplayStepResult>;
  batchFill(fields: Array<{ target: SemanticTarget; value: string }>): Promise<ReplayStepResult>;
  waitFor(
    condition: 'network_idle' | 'url_match' | 'selector_visible',
    value?: string,
    timeoutMs?: number,
  ): Promise<ReplayStepResult>;
  extractJson(source: 'network_tap' | 'dom', urlPattern?: string): Promise<ReplayStepResult>;
  clearOverlay(target?: SemanticTarget): Promise<ReplayStepResult>;
  inspectMedia(sampleMs?: number): Promise<ReplayStepResult>;
  /** Returns a compact current page outline used ONLY if Step-N self-healing is triggered. */
  snapshotOutline(): Promise<string>;
}

export interface ReplayOptions {
  skill: CompiledSkill;
  params?: Record<string, string | number | boolean>;
  layer: ReplayLayerPort;
  /** Deterministic user confirmation callback for consequential steps (submit/pay/delete). */
  onConfirm?: (step: StepAction, stepIndex: number) => Promise<boolean>;
  /** Optional Lane-1 self-heal resolver woken ONLY when Step N fails resolution. */
  healer?: Lane1StepResolver;
  /** Persist success counts and healed patches to IndexedDB (default true). */
  persist?: boolean;
}

/** Replaces `{{param}}` placeholders using provided params or skill defaults. */
export function renderTemplate(
  template: string,
  params: Record<string, string | number | boolean>,
  skill: CompiledSkill,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    if (params[key] !== undefined) return String(params[key]);
    const def = skill.parameters[key]?.defaultValue;
    return def !== undefined ? String(def) : '';
  });
}

async function dispatchStep(
  step: StepAction,
  params: Record<string, string | number | boolean>,
  skill: CompiledSkill,
  layer: ReplayLayerPort,
): Promise<ReplayStepResult> {
  switch (step.type) {
    case 'navigate':
      return layer.navigate(renderTemplate(step.urlTemplate, params, skill));
    case 'batch_fill':
      return layer.batchFill(
        step.fields.map(f => ({
          target: f.target,
          value: renderTemplate(f.valueTemplate, params, skill),
        })),
      );
    case 'click':
      return layer.click(step.target);
    case 'wait_for':
      return layer.waitFor(step.condition, step.value, step.timeoutMs);
    case 'extract_json':
      return layer.extractJson(step.source, step.urlPattern);
    case 'clear_overlay':
      return layer.clearOverlay(step.target);
    case 'inspect_media':
      return layer.inspectMedia(step.sampleMs);
  }
}

/**
 * Replays a CompiledSkill deterministically at native CDP speed (0 LLM calls).
 * - Enforces hard confirmation gates on consequential clicks before dispatch (fail-closed if declined or no callback).
 * - Pauses only at a broken Step N to run targeted Lane-1 self-healing, persists the patched selector, and resumes at N+1.
 */
export async function replaySkill(options: ReplayOptions): Promise<ReplayOutcome> {
  const started = performance.now();
  const params = options.params ?? {};
  let activeSkill = options.skill;
  let llmCalls = 0;
  const healedSteps: number[] = [];
  const outcomes: ReplayStepOutcome[] = [];

  for (let i = 0; i < activeSkill.steps.length; i++) {
    const stepStart = performance.now();
    let step = activeSkill.steps[i];

    // Hard deterministic policy gate outside the LLM: consequential clicks always require explicit user confirmation.
    const needsConfirm = step.type === 'click' && (step.requiresConfirm || isConsequentialTarget(step.target));
    let confirmedByUser = false;
    if (needsConfirm) {
      const approved = options.onConfirm ? await options.onConfirm(step, i) : false;
      if (!approved) {
        const msg = `Step ${i} (${step.type}) requires explicit user confirmation and was declined.`;
        outcomes.push({
          stepIndex: i,
          type: step.type,
          ok: false,
          elapsedMs: Math.round(performance.now() - stepStart),
          healed: false,
          confirmedByUser: false,
          error: msg,
        });
        return {
          ok: false,
          skillId: activeSkill.id,
          skillVersion: activeSkill.version,
          usedFastPath: llmCalls === 0,
          llmCalls,
          healedSteps,
          elapsedMs: Math.round(performance.now() - started),
          steps: outcomes,
          error: msg,
        };
      }
      confirmedByUser = true;
    }

    let res = await dispatchStep(step, params, activeSkill, options.layer);
    let healed = false;

    // Targeted Step-N self-healing via Lane 1 (do not abort the whole workflow).
    if (!res.ok && options.healer) {
      llmCalls++;
      const outline = await options.layer.snapshotOutline().catch(() => '');
      const healRes = await healSkillStep({
        skill: activeSkill,
        stepIndex: i,
        failedStep: step,
        error: res.error ?? 'step execution failed',
        outline,
        resolver: options.healer,
        persist: options.persist,
      });
      if (healRes.healed && healRes.patchedStep) {
        step = healRes.patchedStep;
        if (healRes.updatedSkill) activeSkill = healRes.updatedSkill;
        res = await dispatchStep(step, params, activeSkill, options.layer);
        if (res.ok) {
          healed = true;
          healedSteps.push(i);
        }
      }
    }

    outcomes.push({
      stepIndex: i,
      type: step.type,
      ok: res.ok,
      elapsedMs: Math.round(performance.now() - stepStart),
      healed,
      ...(needsConfirm ? { confirmedByUser } : {}),
      ...(res.error ? { error: res.error } : {}),
      ...(res.data !== undefined ? { data: res.data } : {}),
    });

    if (!res.ok) {
      return {
        ok: false,
        skillId: activeSkill.id,
        skillVersion: activeSkill.version,
        usedFastPath: llmCalls === 0,
        llmCalls,
        healedSteps,
        elapsedMs: Math.round(performance.now() - started),
        steps: outcomes,
        error: res.error ?? `Step ${i} failed`,
      };
    }
  }

  if (options.persist !== false) {
    const bumped = await recordSkillSuccess(activeSkill.id);
    if (bumped) activeSkill = bumped;
  }

  return {
    ok: true,
    skillId: activeSkill.id,
    skillVersion: activeSkill.version,
    usedFastPath: llmCalls === 0,
    llmCalls,
    healedSteps,
    elapsedMs: Math.round(performance.now() - started),
    steps: outcomes,
  };
}
