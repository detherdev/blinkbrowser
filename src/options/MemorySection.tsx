// Modified for Citrus Browser (derived from Nanobrowser v0.3.0, Apache-2.0).
// Settings → Memory: Custom Instructions, Domain-Scoped Operator Memory (Site Quirks, Taste Rules, Non-PCI Defaults),
// and the Compiled Skills Library (0-LLM fast replay playbooks).
import { useEffect, useRef, useState } from 'react';
import { DEFAULT_SETTINGS, settingsStorage } from '@src/store/settings';
import { CUSTOM_INSTRUCTIONS_MAX } from '@src/store/types';
import { addSiteQuirk, addTasteRule, EMPTY_OPERATOR_MEMORY, getOperatorMemory, saveOperatorMemory } from '@src/memory';
import type { OperatorMemory, TasteCategory } from '@src/memory';
import { deleteSkill, listSkills } from '@src/skills';
import type { CompiledSkill } from '@src/skills';
import { Button, Input, Notice, Select } from '@src/ui/components';
import { useStorage } from '@src/ui/hooks';
import { t } from '@src/ui/i18n';
import { SettingsCard } from './SettingsCard';

function CustomInstructions() {
  const settings = useStorage(settingsStorage, DEFAULT_SETTINGS);
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const value = draft ?? settings.customInstructions;
  const save = (text: string) => {
    clearTimeout(timer.current);
    void settingsStorage.set(s => ({ ...s, customInstructions: text })).then(() => setSaved(true));
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <SettingsCard
      title={t('agent.instructions')}
      description={t('agent.instructionsHint')}
      className="flex flex-col gap-2">
      <textarea
        aria-label={t('agent.instructions')}
        value={value}
        rows={5}
        maxLength={CUSTOM_INSTRUCTIONS_MAX}
        className="rounded-lg border border-nb-border bg-nb-bg px-3 py-2 text-[15px] leading-relaxed focus:border-nb-accent focus:outline-none focus:ring-2 focus:ring-nb-accent/25"
        onChange={e => {
          const text = e.target.value;
          setDraft(text);
          setSaved(false);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => save(text), 600);
        }}
        onBlur={() => draft !== null && draft !== settings.customInstructions && save(draft)}
      />
      <p className="text-sm text-nb-muted">
        {t('agent.instructionsCount', {
          count: value.length.toLocaleString(),
          max: CUSTOM_INSTRUCTIONS_MAX.toLocaleString(),
        })}
        {saved && draft !== null && draft === settings.customInstructions ? ` · ${t('agent.instructionsSaved')}` : ''}
      </p>
    </SettingsCard>
  );
}

function OperatorMemoryEditor() {
  const [memory, setMemory] = useState<OperatorMemory>(EMPTY_OPERATOR_MEMORY);
  const [error, setError] = useState<string | null>(null);
  const [quirkDomain, setQuirkDomain] = useState('');
  const [quirkNote, setQuirkNote] = useState('');
  const [ruleCategory, setRuleCategory] = useState<TasteCategory>('general');
  const [rulePriority, setRulePriority] = useState<'hard' | 'soft'>('soft');
  const [ruleText, setRuleText] = useState('');

  useEffect(() => {
    void getOperatorMemory()
      .then(setMemory)
      .catch(() => undefined);
  }, []);

  const handleAddQuirk = async () => {
    setError(null);
    if (!quirkDomain.trim() || !quirkNote.trim()) return;
    try {
      const next = await addSiteQuirk(quirkDomain, quirkNote);
      setMemory(next);
      setQuirkDomain('');
      setQuirkNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddRule = async () => {
    setError(null);
    if (!ruleText.trim()) return;
    try {
      const next = await addTasteRule({
        id: `rule-${Date.now()}`,
        category: ruleCategory,
        priority: rulePriority,
        rule: ruleText.trim(),
      });
      setMemory(next);
      setRuleText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteRule = async (id: string) => {
    const next: OperatorMemory = { ...memory, tasteRules: memory.tasteRules.filter(r => r.id !== id) };
    setMemory(await saveOperatorMemory(next));
  };

  const handleDeleteQuirk = async (host: string, note: string) => {
    const nextQuirks = { ...memory.siteQuirks };
    const kept = (nextQuirks[host] ?? []).filter(q => q.note !== note);
    if (kept.length) nextQuirks[host] = kept;
    else delete nextQuirks[host];
    setMemory(await saveOperatorMemory({ ...memory, siteQuirks: nextQuirks }));
  };

  return (
    <SettingsCard
      title="Operator Memory (Domain-Scoped · Non-PCI)"
      description="Injected selectively by matching domain and task category. Payment card numbers, CVVs, and passwords are blocked deterministically."
      className="flex flex-col gap-5">
      {error ? <Notice tone="error">{error}</Notice> : null}

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Per-Host Site Quirks</h3>
        <div className="flex flex-wrap gap-2">
          <Input
            aria-label="Quirk domain"
            placeholder="domain (e.g. streams.example)"
            className="w-48"
            value={quirkDomain}
            onChange={e => setQuirkDomain(e.target.value)}
          />
          <Input
            aria-label="Quirk note"
            placeholder="Operational quirk note"
            className="min-w-0 flex-1"
            value={quirkNote}
            onChange={e => setQuirkNote(e.target.value)}
          />
          <Button onClick={() => void handleAddQuirk()}>Add Quirk</Button>
        </div>
        {Object.entries(memory.siteQuirks).length > 0 ? (
          <ul className="flex flex-col gap-1.5 text-sm">
            {Object.entries(memory.siteQuirks).flatMap(([host, list]) =>
              list.map(q => (
                <li
                  key={`${host}:${q.note}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-nb-border px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate">
                    <strong className="font-mono text-xs">{host}</strong> · {q.note}
                  </span>
                  <Button variant="ghost" onClick={() => void handleDeleteQuirk(host, q.note)}>
                    Remove
                  </Button>
                </li>
              )),
            )}
          </ul>
        ) : (
          <p className="text-xs text-nb-muted">No site quirks saved yet.</p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Taste &amp; Decision Rules</h3>
        <div className="flex flex-wrap gap-2">
          <Select
            aria-label="Rule category"
            value={ruleCategory}
            onChange={e => setRuleCategory(e.target.value as TasteCategory)}>
            <option value="general">general</option>
            <option value="shopping">shopping</option>
            <option value="media">media</option>
            <option value="travel">travel</option>
            <option value="food">food</option>
            <option value="research">research</option>
          </Select>
          <Select
            aria-label="Rule priority"
            value={rulePriority}
            onChange={e => setRulePriority(e.target.value as 'hard' | 'soft')}>
            <option value="soft">soft</option>
            <option value="hard">hard</option>
          </Select>
          <Input
            aria-label="Taste rule"
            placeholder="e.g. Prefer 1080p feeds; avoid basic economy"
            className="min-w-0 flex-1"
            value={ruleText}
            onChange={e => setRuleText(e.target.value)}
          />
          <Button onClick={() => void handleAddRule()}>Add Rule</Button>
        </div>
        {memory.tasteRules.length > 0 ? (
          <ul className="flex flex-col gap-1.5 text-sm">
            {memory.tasteRules.map(rule => (
              <li
                key={rule.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-nb-border px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate">
                  <span className="mr-1.5 rounded bg-nb-surface px-1.5 py-0.5 font-mono text-xs">
                    {rule.category}/{rule.priority}
                  </span>
                  {rule.rule}
                </span>
                <Button variant="ghost" onClick={() => void handleDeleteRule(rule.id)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-nb-muted">No taste rules saved yet.</p>
        )}
      </div>
    </SettingsCard>
  );
}

function CompiledSkillsLibrary() {
  const [skills, setSkills] = useState<CompiledSkill[]>([]);

  useEffect(() => {
    void listSkills()
      .then(setSkills)
      .catch(() => undefined);
  }, []);

  const handleDelete = async (id: string) => {
    await deleteSkill(id);
    setSkills(prev => prev.filter(s => s.id !== id));
  };

  return (
    <SettingsCard
      title="Compiled Skills Library (0-LLM Fast Replay)"
      description="Saved deterministic playbooks replay locally in milliseconds and self-heal broken steps via Lane 1."
      className="flex flex-col gap-3">
      {skills.length > 0 ? (
        <ul className="flex flex-col gap-2 text-sm">
          {skills.map(skill => (
            <li
              key={skill.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-nb-border px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono font-medium">/{skill.name}</p>
                <p className="truncate text-xs text-nb-muted">
                  {skill.domain} · {skill.steps.length} steps · v{skill.version} · {skill.successCount} runs ·{' '}
                  {skill.healCount} heals
                </p>
              </div>
              <Button variant="danger" onClick={() => void handleDelete(skill.id)}>
                Delete
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-nb-muted">
          No compiled skills yet. Complete a multi-step run and click &ldquo;Save Skill&rdquo; in the side panel.
        </p>
      )}
    </SettingsCard>
  );
}

export function MemorySection() {
  return (
    <div className="flex flex-col gap-6">
      <h2 className="sr-only">{t('settings.nav.memory')}</h2>
      <CustomInstructions />
      <OperatorMemoryEditor />
      <CompiledSkillsLibrary />
    </div>
  );
}
