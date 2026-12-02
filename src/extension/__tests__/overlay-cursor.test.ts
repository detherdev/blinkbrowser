import { afterEach, describe, expect, it, vi } from 'vitest';
import { CitrusCursor, type CursorPayload } from '../cursor';

describe('CitrusCursor', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('dispatches non-blocking move, status, and off payloads via chrome.scripting.executeScript', async () => {
    const calls: Array<{ tabId: number; payload: CursorPayload }> = [];
    const executeScript = vi.fn(async (req: { target: { tabId: number }; args: [CursorPayload] }) => {
      calls.push({ tabId: req.target.tabId, payload: req.args[0] });
      return [];
    });
    vi.stubGlobal('chrome', { scripting: { executeScript } });

    const cursor = new CitrusCursor();
    cursor.explore(42, 'Exploring…');
    cursor.move(42, 320, 180, 'Click', true);
    cursor.status(42, 'Navigating…');
    cursor.clearTabs([42, 99]);

    // Flush microtasks
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(calls).toEqual([
      { tabId: 42, payload: { kind: 'explore', label: 'Exploring…' } },
      { tabId: 42, payload: { kind: 'move', x: 320, y: 180, label: 'Click', click: true } },
      { tabId: 42, payload: { kind: 'status', label: 'Navigating…' } },
      { tabId: 42, payload: { kind: 'off' } },
      { tabId: 99, payload: { kind: 'off' } },
    ]);
  });
});
