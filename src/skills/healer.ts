// Single-Step Lane-1 Self-Healer: when Step N of a CompiledSkill breaks due to DOM drift,
// sends ONLY the current compact outline + Step N's SemanticTarget to Lane 1, patches Step N,
// and persists the updated skill (version + 1) to IndexedDB so future runs return to 0 LLM calls.
import { patchSkillStep } from './store';
import type { CompiledSkill, Lane1StepResolver, StepAction, StepHealResult } from './types';

export interface HealAttemptInput {
  skill: CompiledSkill;
  stepIndex: number;
  failedStep: StepAction;
  error: string;
  outline: string;
  resolver: Lane1StepResolver;
  /** Persist patched step back into IndexedDB (default true). */
  persist?: boolean;
}

export interface HealAttemptOutcome extends StepHealResult {
  updatedSkill?: CompiledSkill;
}

export async function healSkillStep(input: HealAttemptInput): Promise<HealAttemptOutcome> {
  const result = await input.resolver({
    skillId: input.skill.id,
    skillName: input.skill.name,
    stepIndex: input.stepIndex,
    failedStep: input.failedStep,
    error: input.error,
    outline: input.outline,
  });

  if (!result.healed || !result.patchedStep) {
    return { healed: false, reason: result.reason ?? 'Lane-1 resolver could not repair broken step' };
  }

  // Never allow a self-heal patch to strip a hard confirmation flag from a consequential step.
  let safeStep: StepAction = result.patchedStep;
  if (
    input.failedStep.type === 'click' &&
    input.failedStep.requiresConfirm &&
    safeStep.type === 'click' &&
    !safeStep.requiresConfirm
  ) {
    safeStep = { ...safeStep, requiresConfirm: true };
  }

  let updatedSkill: CompiledSkill | undefined;
  if (input.persist !== false) {
    updatedSkill = (await patchSkillStep(input.skill.id, input.stepIndex, safeStep)) ?? undefined;
  }

  return {
    healed: true,
    patchedStep: safeStep,
    reason: result.reason,
    updatedSkill,
  };
}
