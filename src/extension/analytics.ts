// Modified for Blink Browser (derived from Nanobrowser v0.3.0, Apache-2.0).
// Telemetry stripped: all analytics functions are local no-ops that never send network requests.
import { ANALYTICS_KEYS, DEFAULT_SETTINGS } from '@src/store';
import type { ModelRef, PermissionMode, RunModel, RunRecord } from '@src/store';
import type { ReasoningEffort } from '@src/llm/catalogue';
import type { PanelCommand, PanelEventBody } from '@src/ui/protocol';
import type { Feature } from './analytics-payload';
import type { LoopEnd } from '@src/agent/loop';

export function restartAnalytics(): void {}

export async function analyticsReady(): Promise<boolean> {
  await chrome.storage.local.remove(ANALYTICS_KEYS).catch(() => undefined);
  return true;
}

export async function recordInstall(_now?: Date): Promise<void> {}

export async function deleteKeepingChoices(remove: () => Promise<void>): Promise<void> {
  await remove();
  await chrome.storage.local.remove(ANALYTICS_KEYS).catch(() => undefined);
  await chrome.storage.local
    .set({ 'nb.settings': { ...DEFAULT_SETTINGS, analyticsPing: false, analyticsStats: false } })
    .catch(() => undefined);
}

export async function count(_key: string, _n?: number, _mode?: 'add' | 'set', _now?: Date): Promise<void> {}
export function countFeature(_feature: Feature): void {}
export function observe(_body: PanelEventBody): void {}
export function observeCommand(_command: PanelCommand): void {}
export async function runModel(_ref: ModelRef): Promise<RunModel | undefined> {
  return undefined;
}
export async function runStarted(
  _model: RunModel,
  _effort: ReasoningEffort,
  _mode: PermissionMode,
  _vision: boolean,
  _concurrent: boolean,
): Promise<void> {}
export function runEnded(_record: RunRecord, _end: Pick<LoopEnd, 'cause' | 'providerError'>): void {}
export function noteActivity(_kind: 'panel' | 'run'): void {}
export async function sendDue(_kind: 'panel' | 'run', _now?: Date): Promise<void> {}
export function listenForSwitches(): void {}
