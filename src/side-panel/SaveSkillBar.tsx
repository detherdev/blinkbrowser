// One-click "Compile & Save Skill" banner shown after a successful multi-step agentic run.
// Compiles the completed tool trace into a reusable 0-LLM CompiledSkill in IndexedDB.
import { useState } from 'react';
import { compileTraceToSkill, saveSkill } from '@src/skills';
import type { CompiledSkill, RecordedTraceStep } from '@src/skills';
import type { ToolRow } from '@src/ui/protocol';

export interface SaveSkillBarProps {
  runId: string;
  intent: string;
  startUrl: string;
  tools: readonly ToolRow[];
  onSaved?: (skill: CompiledSkill) => void;
}

const COMPILABLE_TOOLS = new Set<RecordedTraceStep['tool']>([
  'navigate',
  'click',
  'set',
  'fill_form',
  'clear_overlay',
  'inspect_media',
  'read_network_json',
]);

export function extractTraceSteps(tools: readonly ToolRow[], defaultUrl: string): RecordedTraceStep[] {
  const out: RecordedTraceStep[] = [];
  for (const row of tools) {
    if (row.status !== 'done') continue;
    if (!COMPILABLE_TOOLS.has(row.tool as RecordedTraceStep['tool'])) continue;
    const args = (row.args && typeof row.args === 'object' ? row.args : {}) as Record<string, unknown>;
    const targetObj = args.target as { ref?: string; role?: string; name?: string } | undefined;
    out.push({
      at: Date.now(),
      url: typeof args.url === 'string' ? args.url : defaultUrl,
      tool: row.tool as RecordedTraceStep['tool'],
      ...(targetObj
        ? {
            target: {
              role: targetObj.role,
              accessibleName: targetObj.name,
              cssFallback: targetObj.ref ? `[data-ref="${targetObj.ref}"]` : 'button',
            },
          }
        : {}),
      ...(typeof args.value === 'string' || typeof args.value === 'boolean' ? { value: args.value } : {}),
      ok: true,
      effectVerdict: 'changed',
    });
  }
  return out;
}

export function SaveSkillBar({ runId, intent, startUrl, tools, onSaved }: SaveSkillBarProps) {
  const [savedSkill, setSavedSkill] = useState<CompiledSkill | null>(null);
  const [saving, setSaving] = useState(false);

  const steps = extractTraceSteps(tools, startUrl);
  if (steps.length < 2) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const domain = (() => {
        try {
          return new URL(startUrl).hostname.toLowerCase().replace(/^www\./, '');
        } catch {
          return 'web';
        }
      })();
      const name =
        intent
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 32) || 'saved-workflow';
      const compiled = compileTraceToSkill(
        {
          runId,
          intent,
          startUrl,
          domain,
          steps,
          startedAt: Date.now(),
          finishedAt: Date.now(),
        },
        { name },
      );
      const stored = await saveSkill(compiled);
      setSavedSkill(stored);
      onSaved?.(stored);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-3 mb-1.5 flex items-center justify-between gap-2 rounded-xl border border-nb-accent/30 bg-nb-accent/5 px-3 py-2 text-xs">
      {savedSkill ? (
        <span className="font-medium text-emerald-700 dark:text-emerald-300">
          Saved skill /{savedSkill.name} ({savedSkill.steps.length} steps · 0-LLM fast replay)
        </span>
      ) : (
        <>
          <span className="truncate text-nb-fg">Compile &amp; Save Skill: {steps.length} steps → ~1s 0-LLM replay</span>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="shrink-0 rounded-lg bg-nb-accent px-2.5 py-1 text-[11px] font-medium text-white hover:bg-nb-accent-strong disabled:opacity-50">
            {saving ? 'Saving…' : 'Save Skill'}
          </button>
        </>
      )}
    </div>
  );
}
