// Citrus Operator Deck HUD: compact top telemetry bar showing execution lane, Ad-Shield status,
// blocked pop-under / cleared overlay counters, and live elapsed run timer.
import { useEffect, useState } from 'react';
import type { ToolRow } from '@src/ui/protocol';
import type { AdShieldScope } from '@src/shield';

export interface ShieldTelemetry {
  popupsBlocked: number;
  overlaysCleared: number;
  mediaVerdict?: string;
}

/** Extracts live pop-under quarantine, overlay neutralization, and media verdicts from tool rows. */
export function computeShieldStats(tools: readonly ToolRow[]): ShieldTelemetry {
  let popupsBlocked = 0;
  let overlaysCleared = 0;
  let mediaVerdict: string | undefined;

  for (const row of tools) {
    const res = row.result as
      | {
          receipt?: {
            mechanism?: string;
            quarantinedPopups?: Array<{ url: string; reason: string }>;
          };
          data?: {
            neutralized?: string[];
            bestVerdict?: string;
          };
        }
      | undefined;
    if (!res) continue;
    if (Array.isArray(res.receipt?.quarantinedPopups)) {
      popupsBlocked += res.receipt.quarantinedPopups.length;
    }
    if (row.tool === 'clear_overlay' && Array.isArray(res.data?.neutralized)) {
      overlaysCleared += res.data.neutralized.length;
    }
    if (row.tool === 'inspect_media' && typeof res.data?.bestVerdict === 'string') {
      mediaVerdict = res.data.bestVerdict;
    }
  }
  return { popupsBlocked, overlaysCleared, mediaVerdict };
}

function formatMs(ms: number): string {
  return ms < 1_000 ? `${ms}ms` : `${(ms / 1_000).toFixed(1)}s`;
}

export interface OperatorDeckHudProps {
  active: boolean;
  hasFastModel: boolean;
  adShieldScope: AdShieldScope;
  tools: readonly ToolRow[];
  runStartedAt?: number;
  onOpenSettings: (section: string) => void;
}

export function OperatorDeckHud({
  active,
  hasFastModel,
  adShieldScope,
  tools,
  runStartedAt,
  onOpenSettings,
}: OperatorDeckHudProps) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const stats = computeShieldStats(tools);

  useEffect(() => {
    if (!active || !runStartedAt) {
      setElapsedMs(0);
      return;
    }
    const tick = () => setElapsedMs(Math.max(0, Date.now() - runStartedAt));
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [active, runStartedAt]);

  const shieldLabel =
    adShieldScope === 'agent_tabs'
      ? 'Shield: Agent Tabs'
      : adShieldScope === 'global'
        ? 'Shield: Global'
        : 'Shield: Off';

  const usedZeroLlm = tools.some(r => r.tool === 'skill_replay');
  const laneLabel = usedZeroLlm ? 'LANE 0 · 0-LLM' : hasFastModel ? 'LANE 1/2 · HYBRID' : 'LANE 2 · DEEP';

  return (
    <div
      aria-label="Operator status bar"
      className="flex flex-wrap items-center justify-between gap-1.5 border-b border-nb-border bg-nb-surface/60 px-3 py-1.5 text-[11px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-md border border-nb-border bg-nb-bg px-1.5 py-0.5 font-mono font-medium text-nb-fg">
          {laneLabel}
        </span>
        <button
          type="button"
          onClick={() => onOpenSettings('general')}
          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-medium transition-colors ${
            adShieldScope === 'off'
              ? 'border-nb-border bg-nb-bg text-nb-muted'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}>
          <span>{shieldLabel}</span>
          {stats.popupsBlocked > 0 || stats.overlaysCleared > 0 ? (
            <span className="font-mono">
              · {stats.popupsBlocked} pop · {stats.overlaysCleared} ovl
            </span>
          ) : null}
        </button>
        {stats.mediaVerdict && stats.mediaVerdict !== 'none' ? (
          <span
            className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-mono font-medium ${
              stats.mediaVerdict === 'live_playing' || stats.mediaVerdict === 'vod_playing'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}>
            media: {stats.mediaVerdict}
          </span>
        ) : null}
      </div>
      {active && runStartedAt ? (
        <span className="font-mono text-nb-muted" aria-live="off">
          {formatMs(elapsedMs)}
        </span>
      ) : null}
    </div>
  );
}
