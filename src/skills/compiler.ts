// Deterministic Skill Compiler: prunes traces, coalesces sequential field sets into batch_fill macros,
// parameterizes literal inputs into typed {{param}} templates, and enforces consequential confirmation flags.
import type { CompiledSkill, RecordedTrace, SemanticTarget, SkillParameter, StepAction } from './types';

const CONSEQUENTIAL_LABEL_RE =
  /\b(place\s+order|pay(\s+now)?|confirm\s+booking|purchase|checkout\s+submit|complete\s+order|delete\s+account|delete|remove\s+permanently|send\s+money|transfer)\b/i;

export interface CompileOptions {
  id?: string;
  name: string;
  intentTriggers?: string[];
  /** Explicit literal-to-parameter mappings, e.g. { 'jane@example.com': 'email' }. */
  parameterHints?: Record<string, string>;
}

/** Deterministically detects whether a click target requires hard user confirmation. */
export function isConsequentialTarget(target: SemanticTarget | undefined): boolean {
  if (!target) return false;
  const hay = [target.accessibleName, target.labelText, target.nearbyText, target.testId, target.cssFallback]
    .filter(Boolean)
    .join(' ');
  return CONSEQUENTIAL_LABEL_RE.test(hay);
}

function inferParamName(target: SemanticTarget, rawValue: string, hints: Record<string, string>): string | null {
  if (hints[rawValue]) return hints[rawValue];
  const label = `${target.accessibleName ?? ''} ${target.labelText ?? ''} ${target.testId ?? ''}`.toLowerCase();
  if (/email/.test(label) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawValue)) return 'email';
  if (/phone|tel/.test(label)) return 'phone';
  if (/postal|zip/.test(label)) return 'postal_code';
  if (/promo|coupon|discount/.test(label)) return 'promo_code';
  if (/search|query/.test(label)) return 'query';
  if (/full\s*name|name/.test(label)) return 'full_name';
  if (/address/.test(label)) return 'address';
  if (/city/.test(label)) return 'city';
  return null;
}

/** Compiles a recorded execution trace into a reusable, parameterized CompiledSkill. */
export function compileTraceToSkill(trace: RecordedTrace, options: CompileOptions): CompiledSkill {
  const hints = options.parameterHints ?? {};
  const parameters: Record<string, SkillParameter> = {};
  const steps: StepAction[] = [];
  const urlPatterns = new Set<string>();
  if (trace.startUrl) urlPatterns.add(trace.startUrl);

  const registerParam = (name: string, sample: string): string => {
    if (!parameters[name]) {
      parameters[name] = {
        type: 'string',
        required: true,
        defaultValue: sample,
        description: `Parameter for ${name.replaceAll('_', ' ')}`,
      };
    }
    return `{{${name}}}`;
  };

  let pendingBatch: Array<{ target: SemanticTarget; valueTemplate: string }> = [];
  const flushBatch = () => {
    if (!pendingBatch.length) return;
    steps.push({ type: 'batch_fill', fields: pendingBatch });
    pendingBatch = [];
  };

  for (const raw of trace.steps) {
    if (raw.url) urlPatterns.add(raw.url);

    if (raw.tool === 'set' && raw.target && raw.value !== undefined) {
      const strVal = String(raw.value);
      const param = inferParamName(raw.target, strVal, hints);
      const valueTemplate = param ? registerParam(param, strVal) : strVal;
      pendingBatch.push({ target: raw.target, valueTemplate });
      continue;
    }

    if (raw.tool === 'fill_form' && raw.fields?.length) {
      for (const f of raw.fields) {
        const strVal = String(f.value);
        const param = inferParamName(f.target, strVal, hints);
        const valueTemplate = param ? registerParam(param, strVal) : strVal;
        pendingBatch.push({ target: f.target, valueTemplate });
      }
      flushBatch();
      continue;
    }

    flushBatch();

    if (raw.tool === 'navigate' && raw.url) {
      const last = steps[steps.length - 1];
      if (last?.type === 'navigate' && last.urlTemplate === raw.url) continue;
      steps.push({ type: 'navigate', urlTemplate: raw.url });
      continue;
    }

    if (raw.tool === 'click' && raw.target) {
      const requiresConfirm =
        raw.sensitiveCategory === 'submit' ||
        raw.sensitiveCategory === 'pay' ||
        raw.sensitiveCategory === 'delete' ||
        isConsequentialTarget(raw.target);
      steps.push({
        type: 'click',
        target: raw.target,
        ...(requiresConfirm ? { requiresConfirm: true } : {}),
      });
      continue;
    }

    if (raw.tool === 'clear_overlay') {
      steps.push({ type: 'clear_overlay', ...(raw.target ? { target: raw.target } : {}) });
      continue;
    }

    if (raw.tool === 'inspect_media') {
      steps.push({ type: 'inspect_media' });
      continue;
    }

    if (raw.tool === 'read_network_json') {
      steps.push({ type: 'extract_json', schemaId: 'default', source: 'network_tap' });
    }
  }

  flushBatch();

  const slug = options.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return {
    id: options.id ?? `skill-${slug || 'workflow'}-${Date.now()}`,
    name: options.name,
    domain: trace.domain,
    urlPatterns: [...urlPatterns],
    intentTriggers: options.intentTriggers?.length ? options.intentTriggers : [trace.intent],
    parameters,
    steps,
    successCount: 1,
    healCount: 0,
    lastVerifiedAt: Date.now(),
    version: 1,
  };
}
