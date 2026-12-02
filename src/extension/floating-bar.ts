// On-Page Floating Citrus Command Bar ("Overlay Mode"):
// Liquid-glass bottom dock with inline live status, Google AI Mode glass answer card, click-outside collapse,
// minimize-to-icon orb with hover-to-expand, full viewport drag, and no auto-opening on page navigation.
// Hosted inside a closed Shadow DOM (data-citrus-overlay, aria-hidden="true") and hidden during model screenshots.
import { OVERLAY_PORT_NAME } from '@src/ui/protocol';

const OVERLAY_TABS_KEY = 'citrus.overlayTabs';
const OVERLAY_MINIMIZED_KEY = 'citrus.overlayMinimized';

/** Reads the set of tab IDs currently displaying the floating command bar from chrome.storage.session. */
export async function getOverlayTabs(): Promise<number[]> {
  if (!globalThis.chrome?.storage?.session) return [];
  const data = await chrome.storage.session.get(OVERLAY_TABS_KEY).catch(() => ({}));
  const raw = (data as Record<string, unknown>)[OVERLAY_TABS_KEY];
  return Array.isArray(raw) ? raw.filter((n): n is number => typeof n === 'number') : [];
}

async function setOverlayTab(tabId: number, open: boolean): Promise<void> {
  if (!globalThis.chrome?.storage?.session) return;
  const current = new Set(await getOverlayTabs());
  if (open) current.add(tabId);
  else current.delete(tabId);
  await chrome.storage.session.set({ [OVERLAY_TABS_KEY]: [...current] }).catch(() => undefined);
}

async function getMinimizedTabs(): Promise<number[]> {
  if (!globalThis.chrome?.storage?.session) return [];
  const data = await chrome.storage.session.get(OVERLAY_MINIMIZED_KEY).catch(() => ({}));
  const raw = (data as Record<string, unknown>)[OVERLAY_MINIMIZED_KEY];
  return Array.isArray(raw) ? raw.filter((n): n is number => typeof n === 'number') : [];
}

async function setMinimizedTab(tabId: number, minimized: boolean): Promise<void> {
  if (!globalThis.chrome?.storage?.session) return;
  const current = new Set(await getMinimizedTabs());
  if (minimized) current.add(tabId);
  else current.delete(tabId);
  await chrome.storage.session.set({ [OVERLAY_MINIMIZED_KEY]: [...current] }).catch(() => undefined);
}

/**
 * Self-contained floating command bar UI injected into the tab's isolated world via chrome.scripting.executeScript.
 * Must NOT reference any module-level closures outside its own body.
 */
export function mountFloatingBar(
  action: 'open' | 'toggle' | 'close',
  portName: string,
  initialMinimized = false,
  autoFocus = true,
): boolean {
  const KEY = '__citrusFloatingBar';
  type BarApi = {
    host: HTMLElement;
    shell: HTMLElement;
    destroy: () => void;
    focus: () => void;
    previewAnswer?: (markdown: string) => void;
    setMinimized?: (minimized: boolean) => void;
  };
  const g = globalThis as unknown as Record<string, BarApi | undefined>;
  const existing = g[KEY];

  if (action === 'close') {
    existing?.destroy();
    return false;
  }
  if (existing && existing.host.isConnected) {
    if (action === 'toggle') {
      existing.destroy();
      return false;
    }
    if (autoFocus) existing.focus();
    return true;
  }

  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.setAttribute('data-citrus-overlay', '');
  host.setAttribute('data-citrus-floating-bar', '');
  host.style.cssText =
    'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;display:block;contain:layout style';
  const root = host.attachShadow({ mode: 'closed' });

  const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  root.innerHTML = `<style>
    :host { all: initial; }
    * { box-sizing: border-box; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    .shell {
      position: fixed;
      bottom: 22px;
      left: 50%;
      transform: translateX(-50%);
      width: min(620px, calc(100vw - 28px));
      pointer-events: none;
      display: flex;
      flex-direction: column-reverse;
      align-items: center;
      gap: 10px;
      transition: opacity 120ms ease, width 220ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .shell.open-below {
      flex-direction: column;
    }
    .shell.orb {
      width: 50px;
    }
    .glass {
      pointer-events: auto;
      color: ${dark ? '#F8F5F1' : '#181512'};
      background: ${
        dark
          ? 'linear-gradient(140deg, rgba(26, 23, 20, 0.56), rgba(16, 14, 12, 0.44))'
          : 'linear-gradient(140deg, rgba(255, 255, 255, 0.56), rgba(255, 250, 244, 0.44))'
      };
      backdrop-filter: blur(32px) saturate(210%);
      -webkit-backdrop-filter: blur(32px) saturate(210%);
      border: 1px solid ${dark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.78)'};
      box-shadow:
        0 18px 48px rgba(15, 18, 28, ${dark ? '0.52' : '0.16'}),
        0 2px 10px rgba(15, 18, 28, ${dark ? '0.32' : '0.07'}),
        inset 0 1px 0 ${dark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.92)'};
      transition: box-shadow 160ms ease, border-color 160ms ease, width 220ms cubic-bezier(0.22, 1, 0.36, 1), padding 220ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .bar {
      width: 100%;
      min-height: 48px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 10px 7px 12px;
      border-radius: 999px;
      cursor: grab;
      user-select: none;
      overflow: hidden;
    }
    .bar.dragging { cursor: grabbing; }
    .bar:focus-within {
      border-color: ${dark ? 'rgba(255, 168, 64, 0.58)' : 'rgba(255, 148, 26, 0.58)'};
      box-shadow:
        0 20px 52px rgba(255, 148, 26, ${dark ? '0.2' : '0.16'}),
        0 3px 12px rgba(15, 18, 28, ${dark ? '0.38' : '0.08'}),
        inset 0 1px 0 ${dark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.95)'};
    }
    .shell.orb .bar {
      width: 50px;
      height: 50px;
      min-height: 50px;
      padding: 0;
      gap: 0;
      justify-content: center;
      border-radius: 999px;
    }
    .shell.orb .bar.working {
      border-color: rgba(255, 148, 26, 0.72);
      box-shadow:
        0 0 0 3px rgba(255, 148, 26, 0.18),
        0 14px 36px rgba(255, 148, 26, 0.28),
        inset 0 1px 0 ${dark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.95)'};
    }
    .shell.orb .grip-dots,
    .shell.orb .input-slot,
    .shell.orb .send-btn,
    .shell.orb .icon-btn {
      display: none !important;
    }
    .drag-grip {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
      color: ${dark ? 'rgba(246,243,239,0.42)' : 'rgba(28,25,23,0.34)'};
    }
    .drag-grip:hover {
      color: ${dark ? 'rgba(246,243,239,0.78)' : 'rgba(28,25,23,0.62)'};
    }
    .brand {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      flex-shrink: 0;
    }
    .input-slot {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
    }
    input.prompt {
      width: 100%;
      min-width: 0;
      border: 0;
      outline: none;
      background: transparent;
      color: inherit;
      font-size: 14.5px;
      line-height: 1.4;
      padding: 5px 4px;
      cursor: text;
      user-select: text;
    }
    input.prompt::placeholder { color: ${dark ? 'rgba(235,228,220,0.62)' : 'rgba(42,37,33,0.58)'}; }
    input.prompt.hidden { display: none; }
    .inline-status {
      display: none;
      align-items: center;
      gap: 9px;
      min-width: 0;
      flex: 1;
      padding: 4px 4px;
      font-size: 13.5px;
      font-weight: 500;
      color: ${dark ? '#F5F0EA' : '#26211D'};
    }
    .inline-status.on { display: flex; }
    .inline-status-text {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .icon-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      border-radius: 999px;
      border: 0;
      background: transparent;
      color: ${dark ? 'rgba(235,228,220,0.74)' : 'rgba(42,37,33,0.68)'};
      cursor: pointer;
      flex-shrink: 0;
      transition: background 120ms ease, color 120ms ease;
    }
    .icon-btn:hover {
      background: ${dark ? 'rgba(255,255,255,0.12)' : 'rgba(28,25,23,0.08)'};
      color: inherit;
    }
    .icon-btn.active {
      color: #FF941A;
      background: ${dark ? 'rgba(255,148,26,0.16)' : 'rgba(255,148,26,0.12)'};
    }
    .send-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border-radius: 999px;
      border: 0;
      flex-shrink: 0;
      background: #FF941A;
      color: #fff;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(255,148,26,0.38);
      transition: background 120ms ease, transform 120ms ease;
    }
    .send-btn:hover { background: #E07200; }
    .send-btn:active { transform: scale(0.95); }
    .send-btn.stop { background: #DC2626; box-shadow: 0 2px 8px rgba(220,38,38,0.38); }
    .send-btn.muted {
      background: ${dark ? 'rgba(255,255,255,0.12)' : 'rgba(28,25,23,0.08)'};
      color: ${dark ? 'rgba(255,255,255,0.48)' : 'rgba(28,25,23,0.42)'};
      box-shadow: none;
    }
    .drawer {
      width: 100%;
      display: none;
      flex-direction: column;
      border-radius: 24px;
      overflow: hidden;
      max-height: min(56vh, 520px);
      animation: cb-rise 160ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .drawer.open { display: flex; }
    @keyframes cb-rise {
      from { opacity: 0; transform: translateY(6px) scale(0.99); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .drawer-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 11px 14px 9px 16px;
      border-bottom: 1px solid ${dark ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.48)'};
      cursor: grab;
      user-select: none;
    }
    .drawer-head.dragging { cursor: grabbing; }
    .ai-badge {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 12.5px;
      font-weight: 650;
      letter-spacing: -0.01em;
      color: ${dark ? '#FFFFFF' : '#141210'};
    }
    .head-actions {
      display: flex;
      align-items: center;
      gap: 3px;
    }
    .head-pill {
      border: 1px solid ${dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.65)'};
      background: ${dark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.45)'};
      color: ${dark ? '#EAE3DB' : '#292524'};
      border-radius: 999px;
      padding: 3.5px 10px;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background 120ms ease, color 120ms ease;
    }
    .head-pill:hover {
      background: ${dark ? 'rgba(255,148,26,0.22)' : 'rgba(255,148,26,0.16)'};
      color: ${dark ? '#FFBA49' : '#B45309'};
    }
    .drawer-body {
      padding: 14px 18px 16px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
      font-size: 14px;
      line-height: 1.6;
      scrollbar-width: thin;
      scrollbar-color: ${dark ? 'rgba(255,255,255,0.22) transparent' : 'rgba(28,25,23,0.18) transparent'};
    }
    .dots { display: inline-flex; gap: 3.5px; align-items: center; flex-shrink: 0; }
    .dot {
      width: 5px; height: 5px; border-radius: 999px; background: #FF941A;
      animation: cb-dot 1.2s ease-in-out infinite;
    }
    .dot:nth-child(2) { animation-delay: 0.16s; }
    .dot:nth-child(3) { animation-delay: 0.32s; }
    @keyframes cb-dot { 0%,80%,100%{opacity:0.28;transform:translateY(0)} 40%{opacity:1;transform:translateY(-2px)} }

    /* Google AI Mode–style editorial answer layout on translucent liquid glass */
    .ai-answer {
      display: flex;
      flex-direction: column;
      gap: 10px;
      word-break: break-word;
    }
    .ai-answer p {
      margin: 0;
      font-size: 14px;
      line-height: 1.62;
      color: ${dark ? 'rgba(248,245,241,0.95)' : 'rgba(20,18,16,0.94)'};
    }
    .ai-answer p.lead {
      font-size: 14.5px;
      line-height: 1.6;
      color: ${dark ? '#FFFFFF' : '#12100E'};
    }
    .ai-heading {
      margin: 6px 0 0;
      padding-top: 10px;
      border-top: 1px solid ${dark ? 'rgba(255,255,255,0.1)' : 'rgba(28,25,23,0.1)'};
      font-size: 14.5px;
      font-weight: 650;
      letter-spacing: -0.015em;
      color: ${dark ? '#FFFFFF' : '#12100E'};
      display: flex;
      align-items: center;
      gap: 7px;
    }
    .ai-heading:first-child {
      margin-top: 0;
      padding-top: 0;
      border-top: 0;
    }
    .ai-heading::before {
      content: '';
      width: 3px;
      height: 14px;
      border-radius: 999px;
      background: #FF941A;
      flex-shrink: 0;
    }
    .ai-ranked {
      list-style: none;
      margin: 2px 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ai-rank-card {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 10px 12px;
      border-radius: 15px;
      background: ${dark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.36)'};
      border: 1px solid ${dark ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.62)'};
    }
    .ai-rank-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border-radius: 999px;
      flex-shrink: 0;
      margin-top: 1px;
      font-size: 11.5px;
      font-weight: 700;
      background: ${dark ? 'rgba(255,148,26,0.24)' : 'rgba(255,148,26,0.16)'};
      color: ${dark ? '#FFBA49' : '#B45309'};
    }
    .ai-rank-body {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .ai-rank-title {
      font-size: 14px;
      font-weight: 650;
      line-height: 1.4;
      color: ${dark ? '#FFFFFF' : '#12100E'};
    }
    .ai-rank-desc {
      font-size: 13.5px;
      line-height: 1.55;
      color: ${dark ? 'rgba(242,237,231,0.88)' : 'rgba(34,30,27,0.88)'};
    }
    .ai-bullets {
      list-style: none;
      margin: 2px 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .ai-bullets li {
      position: relative;
      padding-left: 15px;
      font-size: 13.8px;
      line-height: 1.58;
      color: ${dark ? 'rgba(246,243,239,0.94)' : 'rgba(24,21,18,0.92)'};
    }
    .ai-bullets li::before {
      content: '';
      position: absolute;
      left: 2px;
      top: 9px;
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: #FF941A;
    }
    .ai-answer strong {
      font-weight: 650;
      color: ${dark ? '#FFFFFF' : '#12100E'};
    }
    .ai-answer em { font-style: italic; }
    .ai-answer code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      padding: 1px 6px;
      border-radius: 6px;
      background: ${dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.52)'};
    }
    .ai-answer pre {
      margin: 2px 0;
      padding: 10px 12px;
      border-radius: 12px;
      overflow-x: auto;
      background: ${dark ? 'rgba(0,0,0,0.34)' : 'rgba(255,255,255,0.44)'};
      border: 1px solid ${dark ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.62)'};
      font-size: 12px;
      line-height: 1.5;
    }
    .ai-answer pre code { background: transparent; padding: 0; }
    .ai-answer blockquote {
      margin: 2px 0;
      padding: 8px 12px;
      border-left: 3px solid #FF941A;
      border-radius: 0 12px 12px 0;
      background: ${dark ? 'rgba(255,148,26,0.1)' : 'rgba(255,148,26,0.09)'};
      font-size: 13.5px;
    }
    .ai-link {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 0 7px;
      margin: 0 1px;
      border-radius: 999px;
      background: ${dark ? 'rgba(255,148,26,0.2)' : 'rgba(255,148,26,0.15)'};
      color: ${dark ? '#FFBA49' : '#B45309'};
      font-size: 12px;
      font-weight: 500;
      text-decoration: none;
      vertical-align: baseline;
    }
    .ai-link:hover { text-decoration: underline; }
    .ai-table-wrap {
      overflow-x: auto;
      border-radius: 12px;
      border: 1px solid ${dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.62)'};
      background: ${dark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.32)'};
    }
    .ai-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
      line-height: 1.45;
    }
    .ai-table th, .ai-table td {
      text-align: left;
      padding: 7px 10px;
      border-bottom: 1px solid ${dark ? 'rgba(255,255,255,0.08)' : 'rgba(28,25,23,0.08)'};
    }
    .ai-table th {
      font-weight: 600;
      background: ${dark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.35)'};
    }
    .ai-table tr:last-child td { border-bottom: 0; }
    .card {
      border: 1.5px solid #FF941A;
      border-radius: 16px;
      padding: 11px 13px;
      background: ${dark ? 'rgba(255,148,26,0.14)' : 'rgba(255,244,230,0.72)'};
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .card-title { font-weight: 600; font-size: 13px; }
    .card-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .btn {
      border-radius: 999px;
      padding: 5px 12px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      border: 1px solid ${dark ? 'rgba(255,255,255,0.18)' : 'rgba(28,25,23,0.15)'};
      background: ${dark ? 'rgba(38,34,30,0.78)' : 'rgba(255,255,255,0.78)'};
      color: inherit;
    }
    .btn.primary { background: #FF941A; border-color: #FF941A; color: #fff; }
    .err { color: ${dark ? '#FCA5A5' : '#B91C1C'}; font-size: 13px; line-height: 1.5; }
  </style>
  <div class="shell" data-citrus-overlay="" role="dialog" aria-label="Citrus Command Bar">
    <div class="bar glass">
      <div class="drag-grip" title="Drag Citrus bar anywhere">
        <svg class="grip-dots" width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">
          <circle cx="2.5" cy="2.5" r="1.2"/><circle cx="7.5" cy="2.5" r="1.2"/>
          <circle cx="2.5" cy="7" r="1.2"/><circle cx="7.5" cy="7" r="1.2"/>
          <circle cx="2.5" cy="11.5" r="1.2"/><circle cx="7.5" cy="11.5" r="1.2"/>
        </svg>
        <div class="brand">
          <svg width="21" height="21" viewBox="0 0 512 512" fill="none">
            <g fill="#FF941A">
              <path d="M 245.47 210.84 L 172.57 94.17 Q 159.85 73.82 181.68 63.88 A 206.00 206.00 0 0 1 380.40 91.80 Q 398.64 107.38 380.81 123.44 L 278.57 215.49 Q 259.25 232.89 245.47 210.84 Z"/>
              <path d="M 202.94 241.00 L 80.57 241.00 Q 58.57 241.00 61.45 219.20 A 198.00 198.00 0 0 1 121.70 110.51 Q 138.66 96.52 150.32 115.17 L 215.16 218.95 Q 228.94 241.00 202.94 241.00 Z"/>
              <path d="M 241.00 297.00 L 241.00 435.45 Q 241.00 459.45 217.22 456.28 A 204.00 204.00 0 0 1 55.72 294.78 Q 52.55 271.00 76.55 271.00 L 215.00 271.00 Q 241.00 271.00 241.00 297.00 Z"/>
              <path d="M 291.49 302.76 L 385.01 375.83 Q 402.34 389.37 386.65 404.78 A 198.00 198.00 0 0 1 292.80 450.55 Q 271.00 453.43 271.00 431.43 L 271.00 312.75 Q 271.00 286.75 291.49 302.76 Z"/>
            </g>
          </svg>
        </div>
      </div>
      <div class="input-slot">
        <input class="prompt" type="text" placeholder="Ask Citrus anything about this page…" autocomplete="off" />
        <div class="inline-status" aria-live="polite">
          <span class="dots"><span class="dot"></span><span class="dot"></span><span class="dot"></span></span>
          <span class="inline-status-text"></span>
        </div>
      </div>
      <button class="send-btn muted" type="button" aria-label="Send" title="Send (Enter)">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>
      </button>
      <button class="icon-btn min-btn" type="button" aria-label="Minimize to icon" title="Minimize to icon (hover to expand)">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 12h12"/></svg>
      </button>
      <button class="icon-btn expand" type="button" aria-label="Open side panel" title="Expand to side panel">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>
      </button>
      <button class="icon-btn close" type="button" aria-label="Close" title="Close (Esc)">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </div>
    <div class="drawer glass"></div>
  </div>`;

  document.documentElement.appendChild(host);
  const shell = root.querySelector('.shell') as HTMLElement;
  const bar = root.querySelector('.bar') as HTMLElement;
  const input = root.querySelector('input.prompt') as HTMLInputElement;
  const inlineStatus = root.querySelector('.inline-status') as HTMLElement;
  const inlineStatusText = root.querySelector('.inline-status-text') as HTMLElement;
  const sendBtn = root.querySelector('.send-btn') as HTMLButtonElement;
  const minBtn = root.querySelector('.min-btn') as HTMLButtonElement;
  const expandBtn = root.querySelector('.expand') as HTMLButtonElement;
  const closeBtn = root.querySelector('.close') as HTMLButtonElement;
  const drawer = root.querySelector('.drawer') as HTMLElement;

  let conversationId: string | null = null;
  let mode: 'ask' | 'auto' = 'auto';
  let status: string = 'idle';
  let startedAt = 0;
  let lastToolLabel = '';
  let answerText = '';
  let errorText = '';
  let answerDismissed = false;
  let minimized = initialMinimized;
  let hovered = false;
  let hoverLeaveTimer: ReturnType<typeof setTimeout> | null = null;
  let prompts: Array<{ id: string; kind: string; data: Record<string, unknown> }> = [];
  let timerId: ReturnType<typeof setInterval> | null = null;

  const isRunning = () => status === 'running' || status === 'awaiting_user';
  const hasDrawerContent = () => (!answerDismissed && Boolean(answerText)) || Boolean(errorText) || prompts.length > 0;

  const syncOrbState = () => {
    const inputFocused = root.activeElement === input;
    const hasDraft = input.value.trim().length > 0;
    const collapsedToOrb = minimized && !hovered && !inputFocused && !hasDraft && !hasDrawerContent();
    shell.classList.toggle('orb', collapsedToOrb);
    bar.classList.toggle('working', isRunning());
    minBtn.classList.toggle('active', minimized);
    minBtn.setAttribute('aria-label', minimized ? 'Keep bar expanded' : 'Minimize to icon');
    minBtn.title = minimized ? 'Keep bar expanded' : 'Minimize to icon (hover to expand)';
  };

  // Hover-to-expand when minimized into the compact Citrus icon orb.
  shell.addEventListener('pointerenter', () => {
    if (hoverLeaveTimer) {
      clearTimeout(hoverLeaveTimer);
      hoverLeaveTimer = null;
    }
    if (!hovered) {
      hovered = true;
      syncOrbState();
    }
  });
  shell.addEventListener('pointerleave', () => {
    if (hoverLeaveTimer) clearTimeout(hoverLeaveTimer);
    hoverLeaveTimer = setTimeout(() => {
      hovered = false;
      syncOrbState();
    }, 360);
  });
  input.addEventListener('focus', () => syncOrbState());
  input.addEventListener('blur', () => {
    setTimeout(() => syncOrbState(), 120);
  });

  // Draggable from anywhere on the bar (except input text and buttons) or the answer card header.
  let drag: { mx: number; my: number; left: number; barTop: number; barHeight: number; handle: HTMLElement } | null =
    null;

  const beginDrag = (handle: HTMLElement, e: PointerEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && target.closest('input, button, a')) return;
    const shellRect = shell.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    shell.style.transform = 'none';
    shell.style.left = `${shellRect.left}px`;
    if (shell.classList.contains('open-below')) {
      shell.style.top = `${barRect.top}px`;
      shell.style.bottom = 'auto';
    } else {
      shell.style.bottom = `${Math.max(10, window.innerHeight - barRect.bottom)}px`;
      shell.style.top = 'auto';
    }
    drag = {
      mx: e.clientX,
      my: e.clientY,
      left: shellRect.left,
      barTop: barRect.top,
      barHeight: barRect.height,
      handle,
    };
    handle.classList.add('dragging');
    handle.setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: PointerEvent) => {
    if (!drag) return;
    const width = shell.offsetWidth || 50;
    const nextLeft = Math.max(10, Math.min(window.innerWidth - width - 10, drag.left + (e.clientX - drag.mx)));
    const nextBarTop = Math.max(
      12,
      Math.min(window.innerHeight - drag.barHeight - 12, drag.barTop + (e.clientY - drag.my)),
    );
    shell.style.left = `${nextLeft}px`;
    const inTopHalf = nextBarTop + drag.barHeight / 2 < window.innerHeight * 0.45;
    shell.classList.toggle('open-below', inTopHalf);
    if (inTopHalf) {
      shell.style.top = `${nextBarTop}px`;
      shell.style.bottom = 'auto';
    } else {
      shell.style.bottom = `${Math.max(12, window.innerHeight - (nextBarTop + drag.barHeight))}px`;
      shell.style.top = 'auto';
    }
  };

  const endDrag = () => {
    if (!drag) return;
    drag.handle.classList.remove('dragging');
    drag = null;
  };

  bar.addEventListener('pointerdown', e => beginDrag(bar, e));
  bar.addEventListener('pointermove', moveDrag);
  bar.addEventListener('pointerup', endDrag);
  bar.addEventListener('pointercancel', endDrag);

  // Clicking outside the floating bar collapses any open answer card cleanly (unless an approval prompt is active).
  const onDocPointerDown = (e: PointerEvent) => {
    if (e.target === host) return;
    if (prompts.length > 0) return;
    let changed = false;
    if (!answerDismissed && (answerText || errorText)) {
      answerText = '';
      errorText = '';
      answerDismissed = true;
      changed = true;
    }
    if (root.activeElement === input) input.blur();
    if (hovered) {
      hovered = false;
      changed = true;
    }
    if (changed) render();
    else syncOrbState();
  };
  document.addEventListener('pointerdown', onDocPointerDown, true);

  // Safe DOM Markdown renderer styled after Google AI Mode (zero innerHTML on model text).
  const appendInline = (el: HTMLElement, text: string) => {
    const tokenRe = /(\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
    let last = 0;
    for (const match of text.matchAll(tokenRe)) {
      const idx = match.index ?? 0;
      if (idx > last) el.appendChild(document.createTextNode(text.slice(last, idx)));
      const tok = match[0];
      if (tok.startsWith('[') && tok.includes('](')) {
        const split = tok.indexOf('](');
        const label = tok.slice(1, split);
        const href = tok.slice(split + 2, -1);
        if (/^https?:\/\//i.test(href)) {
          const a = document.createElement('a');
          a.className = 'ai-link';
          a.href = href;
          a.target = '_blank';
          a.rel = 'noreferrer';
          a.textContent = `${label} ↗`;
          el.appendChild(a);
        } else {
          el.appendChild(document.createTextNode(label));
        }
      } else if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
        const strong = document.createElement('strong');
        strong.textContent = tok.slice(2, -2);
        el.appendChild(strong);
      } else if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
        const code = document.createElement('code');
        code.textContent = tok.slice(1, -1);
        el.appendChild(code);
      } else if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
        const em = document.createElement('em');
        em.textContent = tok.slice(1, -1);
        el.appendChild(em);
      } else {
        el.appendChild(document.createTextNode(tok));
      }
      last = idx + tok.length;
    }
    if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
  };

  const renderAiOverview = (text: string): HTMLElement => {
    const container = document.createElement('div');
    container.className = 'ai-answer';
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    let i = 0;
    let firstPara = true;

    while (i < lines.length) {
      const raw = lines[i];
      const line = raw.trim();
      if (!line) {
        i++;
        continue;
      }

      if (line.startsWith('```')) {
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        i++;
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = codeLines.join('\n');
        pre.appendChild(code);
        container.appendChild(pre);
        firstPara = false;
        continue;
      }

      if (line.startsWith('|') && i + 1 < lines.length && /^\|?[\s:-]+\|/.test(lines[i + 1].trim())) {
        const parseRow = (r: string) =>
          r
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map(c => c.trim());
        const headers = parseRow(line);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          rows.push(parseRow(lines[i]));
          i++;
        }
        const wrap = document.createElement('div');
        wrap.className = 'ai-table-wrap';
        const table = document.createElement('table');
        table.className = 'ai-table';
        const thead = document.createElement('thead');
        const htr = document.createElement('tr');
        for (const h of headers) {
          const th = document.createElement('th');
          appendInline(th, h);
          htr.appendChild(th);
        }
        thead.appendChild(htr);
        table.appendChild(thead);
        const tbody = document.createElement('tbody');
        for (const row of rows) {
          const tr = document.createElement('tr');
          for (const cell of row) {
            const td = document.createElement('td');
            appendInline(td, cell);
            tr.appendChild(td);
          }
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        wrap.appendChild(table);
        container.appendChild(wrap);
        firstPara = false;
        continue;
      }

      const headingMatch = /^#{1,4}\s+(.+)$/.exec(line);
      const standaloneBold = /^\*\*([^*]+)\*\*:?$/.exec(line);
      if (headingMatch || (standaloneBold && line.length < 90)) {
        const h = document.createElement('div');
        h.className = 'ai-heading';
        appendInline(h, headingMatch ? headingMatch[1] : standaloneBold![1]);
        container.appendChild(h);
        firstPara = false;
        i++;
        continue;
      }

      if (/^\d+[.)]\s+/.test(line)) {
        const ol = document.createElement('ol');
        ol.className = 'ai-ranked';
        while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
          const cur = lines[i].trim();
          const numMatch = /^(\d+)[.)]\s+(.+)$/.exec(cur)!;
          const li = document.createElement('li');
          li.className = 'ai-rank-card';
          const badge = document.createElement('span');
          badge.className = 'ai-rank-num';
          badge.textContent = numMatch[1];
          const body = document.createElement('div');
          body.className = 'ai-rank-body';
          const content = numMatch[2];
          const splitMatch = /^\*\*([^*]+)\*\*\s*(?:[—–:-]\s*|\s+)(.+)$/.exec(content);
          if (splitMatch) {
            const titleEl = document.createElement('div');
            titleEl.className = 'ai-rank-title';
            titleEl.textContent = splitMatch[1];
            const descEl = document.createElement('div');
            descEl.className = 'ai-rank-desc';
            appendInline(descEl, splitMatch[2]);
            body.append(titleEl, descEl);
          } else {
            const descEl = document.createElement('div');
            descEl.className = 'ai-rank-desc';
            appendInline(descEl, content);
            body.appendChild(descEl);
          }
          li.append(badge, body);
          ol.appendChild(li);
          i++;
          if (i < lines.length && !lines[i].trim() && i + 1 < lines.length && /^\d+[.)]\s+/.test(lines[i + 1].trim())) {
            i++;
          }
        }
        container.appendChild(ol);
        firstPara = false;
        continue;
      }

      if (/^[-*•]\s+/.test(line)) {
        const ul = document.createElement('ul');
        ul.className = 'ai-bullets';
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          const li = document.createElement('li');
          appendInline(li, lines[i].trim().replace(/^[-*•]\s+/, ''));
          ul.appendChild(li);
          i++;
          if (i < lines.length && !lines[i].trim() && i + 1 < lines.length && /^[-*•]\s+/.test(lines[i + 1].trim())) {
            i++;
          }
        }
        container.appendChild(ul);
        firstPara = false;
        continue;
      }

      if (line.startsWith('>')) {
        const bq = document.createElement('blockquote');
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        appendInline(bq, quoteLines.join(' '));
        container.appendChild(bq);
        firstPara = false;
        continue;
      }

      const p = document.createElement('p');
      if (firstPara) p.className = 'lead';
      appendInline(p, line);
      container.appendChild(p);
      firstPara = false;
      i++;
    }
    return container;
  };

  const port = chrome.runtime.connect({ name: portName });

  const syncSendBtn = () => {
    const active = isRunning();
    const hasText = input.value.trim().length > 0;
    sendBtn.classList.toggle('stop', active);
    sendBtn.classList.toggle('muted', !active && !hasText);
    sendBtn.setAttribute('aria-label', active ? 'Stop' : 'Send');
    sendBtn.innerHTML = active
      ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>'
      : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
  };

  const syncInlineStatus = () => {
    const active = isRunning();
    if (!active) {
      input.classList.remove('hidden');
      inlineStatus.classList.remove('on');
      return;
    }
    input.classList.add('hidden');
    inlineStatus.classList.add('on');
    const secs = startedAt ? `${Math.max(0, Math.floor((Date.now() - startedAt) / 1000))}s` : '';
    const text =
      status === 'awaiting_user'
        ? `Waiting for you${secs ? ` · ${secs}` : ''}`
        : lastToolLabel
          ? `${lastToolLabel}${secs ? ` · ${secs}` : ''}`
          : `Citrus is working…${secs ? ` · ${secs}` : ''}`;
    inlineStatusText.textContent = text;
  };

  const render = () => {
    const active = isRunning();
    syncSendBtn();
    syncInlineStatus();

    drawer.replaceChildren();
    const showAnswer = !answerDismissed && Boolean(answerText);
    // Only open the floating glass drawer when there is actual content (answer, error, or approval prompt).
    // Live running status ("Starting…", "Scanning page…") lives inline inside the input bar itself!
    const shouldShow = showAnswer || Boolean(errorText) || prompts.length > 0;
    drawer.classList.toggle('open', shouldShow);
    syncOrbState();
    if (!shouldShow) return;

    const head = document.createElement('div');
    head.className = 'drawer-head';
    head.title = 'Drag to reposition';
    head.addEventListener('pointerdown', e => beginDrag(head, e));
    head.addEventListener('pointermove', moveDrag);
    head.addEventListener('pointerup', endDrag);
    head.addEventListener('pointercancel', endDrag);

    const badge = document.createElement('div');
    badge.className = 'ai-badge';
    const sparkle = document.createElement('span');
    sparkle.innerHTML =
      '<svg width="15" height="15" viewBox="0 0 512 512" fill="none"><g fill="#FF941A"><path d="M 245.47 210.84 L 172.57 94.17 Q 159.85 73.82 181.68 63.88 A 206.00 206.00 0 0 1 380.40 91.80 Q 398.64 107.38 380.81 123.44 L 278.57 215.49 Q 259.25 232.89 245.47 210.84 Z"/><path d="M 202.94 241.00 L 80.57 241.00 Q 58.57 241.00 61.45 219.20 A 198.00 198.00 0 0 1 121.70 110.51 Q 138.66 96.52 150.32 115.17 L 215.16 218.95 Q 228.94 241.00 202.94 241.00 Z"/><path d="M 241.00 297.00 L 241.00 435.45 Q 241.00 459.45 217.22 456.28 A 204.00 204.00 0 0 1 55.72 294.78 Q 52.55 271.00 76.55 271.00 L 215.00 271.00 Q 241.00 271.00 241.00 297.00 Z"/><path d="M 291.49 302.76 L 385.01 375.83 Q 402.34 389.37 386.65 404.78 A 198.00 198.00 0 0 1 292.80 450.55 Q 271.00 453.43 271.00 431.43 L 271.00 312.75 Q 271.00 286.75 291.49 302.76 Z"/></g></svg>';
    const label = document.createElement('span');
    label.textContent = prompts.length > 0 ? 'Action needed' : 'AI Overview';
    badge.append(sparkle, label);

    const actions = document.createElement('div');
    actions.className = 'head-actions';
    if (showAnswer && !active) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'head-pill';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => {
        void navigator.clipboard?.writeText(answerText).catch(() => undefined);
        copyBtn.textContent = 'Copied';
        setTimeout(() => (copyBtn.textContent = 'Copy'), 1300);
      });
      const sideBtn = document.createElement('button');
      sideBtn.type = 'button';
      sideBtn.className = 'head-pill';
      sideBtn.textContent = 'Full chat ↗';
      sideBtn.addEventListener('click', () => {
        void chrome.runtime.sendMessage({ type: 'citrus.overlay', op: 'expand' }).catch(() => undefined);
        destroy();
      });
      actions.append(copyBtn, sideBtn);
    }
    if (!active && prompts.length === 0) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'icon-btn';
      clearBtn.setAttribute('aria-label', 'Dismiss answer');
      clearBtn.title = 'Dismiss answer';
      clearBtn.innerHTML =
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      clearBtn.addEventListener('click', () => {
        answerText = '';
        errorText = '';
        answerDismissed = true;
        render();
      });
      actions.appendChild(clearBtn);
    }

    head.append(badge, actions);
    drawer.appendChild(head);

    const body = document.createElement('div');
    body.className = 'drawer-body';

    for (const p of prompts) {
      const card = document.createElement('div');
      card.className = 'card';
      const title = document.createElement('div');
      title.className = 'card-title';
      title.textContent =
        p.kind === 'write-card'
          ? `Approve action on ${String(p.data.site ?? 'this page')}?`
          : p.kind === 'handover' || p.kind === 'ask-takeover'
            ? String(p.data.message ?? 'Your turn on this page — press Done when ready.')
            : 'Citrus needs your confirmation';
      card.appendChild(title);
      if (p.data.target || p.data.summary) {
        const sub = document.createElement('div');
        sub.style.fontSize = '12.5px';
        sub.textContent = String(p.data.summary ?? p.data.target ?? '');
        card.appendChild(sub);
      }
      const cardActions = document.createElement('div');
      cardActions.className = 'card-actions';
      const makeBtn = (btnLabel: string, val: unknown, primary = false) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = primary ? 'btn primary' : 'btn';
        b.textContent = btnLabel;
        b.addEventListener('click', () => port.postMessage({ type: 'answer', promptId: p.id, answer: val }));
        cardActions.appendChild(b);
      };
      if (p.kind === 'write-card') {
        makeBtn('Allow', 'allow', true);
        makeBtn('Allow site', 'allow-site');
        makeBtn('Deny', 'deny');
      } else if (p.kind === 'handover') {
        makeBtn('Done', 'given-back', true);
        makeBtn('Cancel', 'cancelled');
      } else if (p.kind === 'ask-takeover') {
        makeBtn('Continue', { outcome: 'continue' }, true);
        makeBtn('Cancel', { outcome: 'cancel' });
      } else {
        makeBtn('Yes', 'yes', true);
        makeBtn('No', 'no');
      }
      card.appendChild(cardActions);
      body.appendChild(card);
    }

    if (errorText) {
      const err = document.createElement('div');
      err.className = 'err';
      err.textContent = errorText;
      body.appendChild(err);
    }

    if (showAnswer) {
      body.appendChild(renderAiOverview(answerText));
    }

    if (body.childNodes.length) {
      drawer.appendChild(body);
    }
  };

  port.onMessage.addListener((event: Record<string, unknown>) => {
    if (event.type === 'bound') {
      conversationId = (event.conversationId as string | null) ?? null;
    } else if (event.type === 'snapshot') {
      const conv = event.conversation as { id?: string; mode?: 'ask' | 'auto' } | null;
      conversationId = conv?.id ?? null;
      if (conv?.mode) mode = conv.mode;
      status = String(event.status ?? 'idle');
      startedAt = event.startedAt ? Date.parse(String(event.startedAt)) : 0;
      prompts = Array.isArray(event.prompts) ? (event.prompts as typeof prompts) : [];
      // Never auto-open historical answers on page navigation — only display active streaming text.
      const streaming = event.streaming as { text?: string } | undefined;
      answerText = streaming?.text ?? '';
      errorText = '';
      render();
    } else if (event.type === 'run_status') {
      status = String(event.status ?? 'idle');
      if (event.startedAt) startedAt = Date.parse(String(event.startedAt));
      if (!isRunning()) lastToolLabel = '';
      render();
    } else if (event.type === 'message_start') {
      errorText = '';
      answerDismissed = false;
      render();
    } else if (event.type === 'message_update') {
      answerDismissed = false;
      answerText = String(event.text ?? '');
      render();
    } else if (event.type === 'message_end') {
      const entry = event.entry as { kind?: string; text?: string; tone?: string } | undefined;
      if (entry?.kind === 'assistant' && entry.text) {
        answerDismissed = false;
        answerText = entry.text;
      }
      if (entry?.kind === 'notice' && entry.tone === 'error' && entry.text) errorText = entry.text;
      render();
    } else if (event.type === 'tool_execution_start') {
      const row = event.row as { tool?: string } | undefined;
      if (row?.tool) {
        const pretty: Record<string, string> = {
          snapshot: 'Scanning page…',
          read: 'Reading page…',
          find: 'Searching page…',
          navigate: 'Navigating…',
          click: 'Clicking…',
          set: 'Typing…',
          fill_form: 'Filling form…',
          scroll: 'Scrolling…',
          clear_overlay: 'Clearing overlay…',
          inspect_media: 'Checking video…',
        };
        lastToolLabel = pretty[row.tool] ?? `Running ${row.tool.replaceAll('_', ' ')}…`;
      }
      render();
    } else if (event.type === 'prompt_open') {
      const p = event.prompt as (typeof prompts)[number] | undefined;
      if (p) prompts = [...prompts.filter(x => x.id !== p.id), p];
      render();
    } else if (event.type === 'prompt_closed') {
      prompts = prompts.filter(x => x.id !== event.id);
      render();
    } else if (event.type === 'error') {
      errorText = String(event.message ?? 'Error');
      render();
    }
  });

  // Subscribe immediately — the worker binds our sender.tab.id securely.
  port.postMessage({ type: 'subscribe', tabId: 0 });

  const submit = () => {
    if (isRunning()) {
      if (conversationId) port.postMessage({ type: 'stop', conversationId });
      return;
    }
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    input.blur();
    answerText = '';
    errorText = '';
    answerDismissed = false;
    startedAt = Date.now();
    lastToolLabel = 'Starting…';
    port.postMessage({
      type: 'send',
      tabId: 0,
      conversationId,
      text,
      attachments: [],
      context: [],
      mode,
      model: null,
      reasoning: 'none',
    });
    render();
  };

  // Clear the old answer immediately when the user starts typing a new query.
  input.addEventListener('input', () => {
    if (!isRunning() && input.value.length > 0 && (answerText || errorText)) {
      answerText = '';
      errorText = '';
      answerDismissed = true;
      render();
    } else {
      syncSendBtn();
    }
  });

  sendBtn.addEventListener('click', submit);
  input.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (isRunning() && conversationId) port.postMessage({ type: 'stop', conversationId });
      else if (answerText || errorText) {
        answerText = '';
        errorText = '';
        answerDismissed = true;
        render();
      } else destroy();
    }
  });
  minBtn.addEventListener('click', () => {
    minimized = !minimized;
    if (minimized) {
      hovered = false;
      input.blur();
      if (!isRunning() && prompts.length === 0) {
        answerText = '';
        errorText = '';
        answerDismissed = true;
      }
    }
    void chrome.runtime
      .sendMessage({ type: 'citrus.overlay', op: 'minimized', value: minimized })
      .catch(() => undefined);
    render();
  });
  expandBtn.addEventListener('click', () => {
    void chrome.runtime.sendMessage({ type: 'citrus.overlay', op: 'expand' }).catch(() => undefined);
    destroy();
  });
  closeBtn.addEventListener('click', () => destroy());

  timerId = setInterval(() => {
    if (!globalThis.chrome?.runtime?.id) {
      destroy();
      return;
    }
    if (isRunning()) syncInlineStatus();
  }, 500);

  const destroy = () => {
    if (timerId) clearInterval(timerId);
    if (hoverLeaveTimer) clearTimeout(hoverLeaveTimer);
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    try {
      port.disconnect();
    } catch {
      // already closed
    }
    host.remove();
    g[KEY] = undefined;
    void chrome.runtime.sendMessage({ type: 'citrus.overlay', op: 'closed' }).catch(() => undefined);
  };

  g[KEY] = {
    host,
    shell,
    destroy,
    focus: () => {
      hovered = true;
      syncOrbState();
      input.focus();
    },
    previewAnswer: (markdown: string) => {
      answerDismissed = false;
      answerText = markdown;
      render();
    },
    setMinimized: (value: boolean) => {
      minimized = value;
      hovered = false;
      render();
    },
  };
  syncSendBtn();
  syncOrbState();
  if (autoFocus && !minimized) input.focus();
  return true;
}

export async function openFloatingBar(tabId: number): Promise<void> {
  await setOverlayTab(tabId, true);
  const minimizedTabs = await getMinimizedTabs();
  const isMin = minimizedTabs.includes(tabId);
  await chrome.scripting
    .executeScript({
      target: { tabId },
      func: mountFloatingBar,
      args: ['open', OVERLAY_PORT_NAME, isMin, true],
      injectImmediately: true,
    })
    .catch(() => undefined);
}

export async function toggleFloatingBar(tabId: number): Promise<void> {
  const minimizedTabs = await getMinimizedTabs();
  const isMin = minimizedTabs.includes(tabId);
  const [res] = await chrome.scripting
    .executeScript({
      target: { tabId },
      func: mountFloatingBar,
      args: ['toggle', OVERLAY_PORT_NAME, isMin, true],
      injectImmediately: true,
    })
    .catch(() => []);
  await setOverlayTab(tabId, res?.result === true);
}

export async function closeFloatingBar(tabId: number): Promise<void> {
  await setOverlayTab(tabId, false);
  await chrome.scripting
    .executeScript({
      target: { tabId },
      func: mountFloatingBar,
      args: ['close', OVERLAY_PORT_NAME, false, false],
      injectImmediately: true,
    })
    .catch(() => undefined);
}

/** Keeps the floating bar quietly mounted across navigations without stealing focus or popping open old chats. */
export function listenForFloatingBar(onExpand: (tabId: number) => void): void {
  chrome.webNavigation?.onCommitted.addListener(details => {
    if (details.frameId !== 0) return;
    void (async () => {
      const [openTabs, minimizedTabs] = await Promise.all([getOverlayTabs(), getMinimizedTabs()]);
      if (openTabs.includes(details.tabId)) {
        await chrome.scripting
          .executeScript({
            target: { tabId: details.tabId },
            func: mountFloatingBar,
            args: ['open', OVERLAY_PORT_NAME, minimizedTabs.includes(details.tabId), false],
            injectImmediately: true,
          })
          .catch(() => undefined);
      }
    })();
  });

  chrome.tabs?.onRemoved.addListener(tabId => {
    void setOverlayTab(tabId, false);
    void setMinimizedTab(tabId, false);
  });

  chrome.runtime.onMessage.addListener((message: unknown, sender) => {
    const m = message as { type?: string; op?: string; value?: unknown } | undefined;
    if (m?.type !== 'citrus.overlay' || sender.id !== chrome.runtime.id) return;
    const tabId = sender.tab?.id;
    if (tabId === undefined) return;
    if (m.op === 'closed') {
      void setOverlayTab(tabId, false);
    } else if (m.op === 'minimized') {
      void setMinimizedTab(tabId, Boolean(m.value));
    } else if (m.op === 'expand') {
      // Called synchronously inside the user's click gesture so chrome.sidePanel.open succeeds!
      onExpand(tabId);
      void setOverlayTab(tabId, false);
    }
  });
}
