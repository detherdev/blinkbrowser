// IndexedDB persistence for CompiledSkill playbooks via src/store/db.ts.
import { db } from '@src/store/db';
import type { CompiledSkill, StepAction } from './types';

function normalizeDomain(input: string): string {
  const raw = input.trim().toLowerCase();
  try {
    if (raw.includes('://')) return new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    // Keep bare domain.
  }
  return raw.replace(/^www\./, '').replace(/\/.*$/, '');
}

export async function saveSkill(skill: CompiledSkill): Promise<CompiledSkill> {
  const normalized: CompiledSkill = {
    ...skill,
    domain: normalizeDomain(skill.domain),
    lastVerifiedAt: skill.lastVerifiedAt || Date.now(),
  };
  const database = await db();
  await database.put('compiled_skills', normalized);
  return normalized;
}

export async function getSkill(id: string): Promise<CompiledSkill | null> {
  const database = await db();
  return ((await database.get('compiled_skills', id)) as CompiledSkill | undefined) ?? null;
}

export async function listSkills(): Promise<CompiledSkill[]> {
  const database = await db();
  const all = (await database.getAll('compiled_skills')) as CompiledSkill[];
  return all.sort((a, b) => b.lastVerifiedAt - a.lastVerifiedAt);
}

export async function findSkillsByDomain(domainOrUrl: string): Promise<CompiledSkill[]> {
  const domain = normalizeDomain(domainOrUrl);
  const database = await db();
  const matched = (await database.getAllFromIndex('compiled_skills', 'domain', domain)) as CompiledSkill[];
  return matched.sort((a, b) => b.successCount - a.successCount);
}

export async function deleteSkill(id: string): Promise<void> {
  const database = await db();
  await database.delete('compiled_skills', id);
}

/** Increments successCount and updates lastVerifiedAt after a verified 0-LLM replay. */
export async function recordSkillSuccess(id: string): Promise<CompiledSkill | null> {
  const existing = await getSkill(id);
  if (!existing) return null;
  return saveSkill({
    ...existing,
    successCount: existing.successCount + 1,
    lastVerifiedAt: Date.now(),
  });
}

/**
 * Persists a single-step self-heal patch back into IndexedDB, incrementing both `version` and `healCount`
 * so the subsequent replay returns immediately to 0 LLM calls.
 */
export async function patchSkillStep(
  id: string,
  stepIndex: number,
  patchedStep: StepAction,
): Promise<CompiledSkill | null> {
  const existing = await getSkill(id);
  if (!existing || stepIndex < 0 || stepIndex >= existing.steps.length) return null;
  const nextSteps = [...existing.steps];
  nextSteps[stepIndex] = patchedStep;
  return saveSkill({
    ...existing,
    steps: nextSteps,
    version: existing.version + 1,
    healCount: existing.healCount + 1,
    lastVerifiedAt: Date.now(),
  });
}

/** Matches a user intent (and optional current URL) against saved skills using trigger tokens and domain score. */
export async function matchSkillByIntent(intent: string, currentUrl?: string): Promise<CompiledSkill | null> {
  const skills = await listSkills();
  if (!skills.length) return null;
  const lowerIntent = intent.trim().toLowerCase();
  const activeDomain = currentUrl ? normalizeDomain(currentUrl) : '';

  let best: { skill: CompiledSkill; score: number } | null = null;
  for (const skill of skills) {
    let score = 0;
    if (lowerIntent.startsWith(`/${skill.name.toLowerCase()}`)) score += 100;
    for (const trigger of skill.intentTriggers) {
      const t = trigger.trim().toLowerCase();
      if (t && lowerIntent.includes(t)) score += 30;
    }
    if (activeDomain && (activeDomain === skill.domain || activeDomain.endsWith(`.${skill.domain}`))) {
      score += 20;
    }
    if (score >= 30 && (!best || score > best.score)) {
      best = { skill, score };
    }
  }
  return best?.skill ?? null;
}
