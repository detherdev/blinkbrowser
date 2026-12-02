// On-Page Floating Citrus Command Bar ("Overlay Mode"):
// Collapses the Chrome side panel into a sleek frosted-glass prompt bar floating over the webpage,
// with live progress, inline approvals, and summarized responses rendered right below the input box.
// Hosted inside a closed Shadow DOM (aria-hidden="true") and automatically hidden during model screenshots.
import { OVERLAY_PORT_NAME } from '@src/ui/protocol';

const OVERLAY_TABS_KEY = 'citrus.overlayTabs';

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

/**
 * Self-contained floating command bar UI injected into the tab's isolated world via chrome.scripting.executeScript.
 * Must NOT reference any module-level closures outside its own body.
 */
export function mountFloatingBar(action: 'open' | 'toggle' | 'close', portName: string): boolean {
  const KEY = '__citrusFloatingBar';
  type BarApi = {
    host: HTMLElement;
    shell: HTMLElement;
    destroy: () => void;
    focus: () => void;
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
    existing.focus();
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
    * { box-sizing: border-box; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif; }
    .shell {
      position: fixed; top: 16px; left: 50%; transform: translateX(-50%);
      width: min(580px, calc(100vw - 28px));
      pointer-events: auto;
      border-radius: 22px;
      border: 1px solid ${dark ? 'rgba(255,168,64,0.28)' : 'rgba(235,224,212,0.95)'};
      background: ${dark ? 'rgba(24,20,17,0.92)' : 'rgba(255,255,255,0.94)'};
      color: ${dark ? '#F8F5F1' : '#1C1917'};
      backdrop-filter: blur(18px) saturate(140%);
      -webkit-backdrop-filter: blur(18px) saturate(140%);
      box-shadow: 0 10px 38px rgba(24,16,8,${dark ? '0.52' : '0.16'}), 0 1px 3px rgba(24,16,8,0.08);
      overflow: hidden;
      transition: opacity 120ms ease, box-shadow 150ms ease, border-color 150ms ease;
    }
    .shell:focus-within {
      border-color: rgba(255,148,26,0.75);
      box-shadow: 0 12px 42px rgba(255,148,26,${dark ? '0.2' : '0.16'}), 0 2px 8px rgba(24,16,8,0.1);
    }
    .bar {
      display: flex; align-items: center; gap: 8px;
      padding: 9px 10px 9px 14px;
    }
    .brand {
      display: flex; align-items: center; justify-content: center;
      width: 24px; height: 24px; flex-shrink: 0; cursor: grab;
    }
    .brand:active { cursor: grabbing; }
    input.prompt {
      flex: 1; min-width: 0; border: 0; outline: none; background: transparent;
      color: inherit; font-size: 14.5px; line-height: 1.4; padding: 4px 2px;
    }
    input.prompt::placeholder { color: ${dark ? '#A89F96' : '#857D75'}; }
    .mode {
      border: 1px solid ${dark ? 'rgba(255,255,255,0.12)' : 'rgba(28,25,23,0.12)'};
      background: ${dark ? 'rgba(255,255,255,0.06)' : 'rgba(247,244,240,0.9)'};
      color: inherit; border-radius: 999px; padding: 3px 9px; font-size: 11.5px; font-weight: 500;
      cursor: pointer; flex-shrink: 0;
    }
    .mode.auto {
      border-color: rgba(255,148,26,0.5);
      color: ${dark ? '#FFBA49' : '#C25A00'};
      background: rgba(255,148,26,0.12);
    }
    .icon-btn {
      display: flex; align-items: center; justify-content: center;
      width: 28px; height: 28px; border-radius: 999px; border: 0; background: transparent;
      color: ${dark ? '#B5AAA0' : '#706A64'}; cursor: pointer; flex-shrink: 0;
    }
    .icon-btn:hover { background: ${dark ? 'rgba(255,255,255,0.08)' : 'rgba(28,25,23,0.06)'}; color: inherit; }
    .send-btn {
      display: flex; align-items: center; justify-content: center;
      width: 30px; height: 30px; border-radius: 999px; border: 0; flex-shrink: 0;
      background: #FF941A; color: #fff; cursor: pointer;
      box-shadow: 0 2px 6px rgba(255,148,26,0.35);
    }
    .send-btn:hover { background: #E07200; }
    .send-btn.stop { background: #DC2626; box-shadow: 0 2px 6px rgba(220,38,38,0.35); }
    .drawer {
      display: none; flex-direction: column; gap: 8px;
      border-top: 1px solid ${dark ? 'rgba(255,255,255,0.08)' : 'rgba(28,25,23,0.08)'};
      padding: 11px 16px 13px; max-height: 44vh; overflow-y: auto;
      font-size: 13.5px; line-height: 1.55;
    }
    .drawer.open { display: flex; }
    .status-row {
      display: flex; align-items: center; gap: 7px; font-size: 12.5px;
      color: ${dark ? '#CFC6BC' : '#57504A'};
    }
    .dots { display: inline-flex; gap: 3px; align-items: center; }
    .dot {
      width: 4.5px; height: 4.5px; border-radius: 999px; background: #FF941A;
      animation: cb-dot 1.2s ease-in-out infinite;
    }
    .dot:nth-child(2) { animation-delay: 0.16s; }
    .dot:nth-child(3) { animation-delay: 0.32s; }
    @keyframes cb-dot { 0%,80%,100%{opacity:0.28;transform:translateY(0)} 40%{opacity:1;transform:translateY(-1.5px)} }
    .answer { white-space: pre-wrap; word-break: break-word; }
    .answer p { margin: 0 0 8px; }
    .answer p:last-child { margin-bottom: 0; }
    .answer ul { margin: 4px 0 8px; padding-left: 18px; }
    .answer li { margin-bottom: 3px; }
    .answer strong { font-weight: 600; }
    .answer code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px;
      padding: 1px 5px; border-radius: 5px;
      background: ${dark ? 'rgba(255,255,255,0.08)' : 'rgba(28,25,23,0.06)'};
    }
    .card {
      border: 1.5px solid #FF941A; border-radius: 14px; padding: 10px 12px;
      background: ${dark ? 'rgba(255,148,26,0.08)' : 'rgba(255,244,230,0.8)'};
      display: flex; flex-direction: column; gap: 8px;
    }
    .card-title { font-weight: 600; font-size: 13px; }
    .card-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .btn {
      border-radius: 8px; padding: 5px 11px; font-size: 12px; font-weight: 500; cursor: pointer;
      border: 1px solid ${dark ? 'rgba(255,255,255,0.16)' : 'rgba(28,25,23,0.16)'};
      background: ${dark ? '#27221E' : '#fff'}; color: inherit;
    }
    .btn.primary { background: #FF941A; border-color: #FF941A; color: #fff; }
    .footer-row {
      display: flex; align-items: center; justify-content: space-between;
      font-size: 11px; color: ${dark ? '#A89F96' : '#78716C'};
    }
    .link-btn { border: 0; background: transparent; color: #E07200; cursor: pointer; font-size: 11.5px; padding: 2px 4px; }
    .link-btn:hover { text-decoration: underline; }
    .err { color: ${dark ? '#FCA5A5' : '#B91C1C'}; font-size: 12.5px; }
  </style>
  <div class="shell" data-citrus-overlay="" role="dialog" aria-label="Citrus Command Bar">
    <div class="bar">
      <div class="brand" title="Drag Citrus bar">
        <svg width="20" height="20" viewBox="0 0 512 512" fill="none">
          <g fill="#FF941A">
            <path d="M 245.47 210.84 L 172.57 94.17 Q 159.85 73.82 181.68 63.88 A 206.00 206.00 0 0 1 380.40 91.80 Q 398.64 107.38 380.81 123.44 L 278.57 215.49 Q 259.25 232.89 245.47 210.84 Z"/>
            <path d="M 202.94 241.00 L 80.57 241.00 Q 58.57 241.00 61.45 219.20 A 198.00 198.00 0 0 1 121.70 110.51 Q 138.66 96.52 150.32 115.17 L 215.16 218.95 Q 228.94 241.00 202.94 241.00 Z"/>
            <path d="M 241.00 297.00 L 241.00 435.45 Q 241.00 459.45 217.22 456.28 A 204.00 204.00 0 0 1 55.72 294.78 Q 52.55 271.00 76.55 271.00 L 215.00 271.00 Q 241.00 271.00 241.00 297.00 Z"/>
            <path d="M 291.49 302.76 L 385.01 375.83 Q 402.34 389.37 386.65 404.78 A 198.00 198.00 0 0 1 292.80 450.55 Q 271.00 453.43 271.00 431.43 L 271.00 312.75 Q 271.00 286.75 291.49 302.76 Z"/>
          </g>
        </svg>
      </div>
      <input class="prompt" type="text" placeholder="Ask Citrus to navigate, click, or summarize…" autocomplete="off" />
      <button class="mode" type="button" title="Toggle Ask / Auto mode">Ask</button>
      <button class="send-btn" type="button" aria-label="Send" title="Send (Enter)">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>
      </button>
      <button class="icon-btn expand" type="button" aria-label="Open side panel" title="Expand to side panel">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>
      </button>
      <button class="icon-btn close" type="button" aria-label="Close" title="Close (Esc)">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </div>
    <div class="drawer"></div>
  </div>`;

  document.documentElement.appendChild(host);
  const shell = root.querySelector('.shell') as HTMLElement;
  const brand = root.querySelector('.brand') as HTMLElement;
  const input = root.querySelector('input.prompt') as HTMLInputElement;
  const modeBtn = root.querySelector('.mode') as HTMLButtonElement;
  const sendBtn = root.querySelector('.send-btn') as HTMLButtonElement;
  const expandBtn = root.querySelector('.expand') as HTMLButtonElement;
  const closeBtn = root.querySelector('.close') as HTMLButtonElement;
  const drawer = root.querySelector('.drawer') as HTMLElement;

  // Lightweight drag support on the Citrus emblem so the user can move the bar anywhere over the page.
  let dragStart: { mx: number; my: number; left: number; top: number } | null = null;
  brand.addEventListener('pointerdown', e => {
    const rect = shell.getBoundingClientRect();
    shell.style.transform = 'none';
    shell.style.left = `${rect.left}px`;
    shell.style.top = `${rect.top}px`;
    dragStart = { mx: e.clientX, my: e.clientY, left: rect.left, top: rect.top };
    brand.setPointerCapture(e.pointerId);
  });
  brand.addEventListener('pointermove', e => {
    if (!dragStart) return;
    shell.style.left = `${Math.max(8, Math.min(window.innerWidth - 100, dragStart.left + (e.clientX - dragStart.mx)))}px`;
    shell.style.top = `${Math.max(8, Math.min(window.innerHeight - 60, dragStart.top + (e.clientY - dragStart.my)))}px`;
  });
  brand.addEventListener('pointerup', () => {
    dragStart = null;
  });

  // Safe DOM Markdown renderer (no unsafe innerHTML on model text).
  const appendInline = (el: HTMLElement, text: string) => {
    const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    for (const tok of tokens) {
      if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
        const strong = document.createElement('strong');
        strong.textContent = tok.slice(2, -2);
        el.appendChild(strong);
      } else if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
        const code = document.createElement('code');
        code.textContent = tok.slice(1, -1);
        el.appendChild(code);
      } else if (tok) {
        el.appendChild(document.createTextNode(tok));
      }
    }
  };

  const renderMarkdown = (text: string): HTMLElement => {
    const container = document.createElement('div');
    container.className = 'answer';
    const lines = text.split('\n');
    let list: HTMLUListElement | null = null;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        list = null;
        continue;
      }
      if (/^[-*•]\s+/.test(line)) {
        if (!list) {
          list = document.createElement('ul');
          container.appendChild(list);
        }
        const li = document.createElement('li');
        appendInline(li, line.replace(/^[-*•]\s+/, ''));
        list.appendChild(li);
      } else {
        list = null;
        const p = document.createElement('p');
        appendInline(p, line.replace(/^#{1,3}\s+/, ''));
        if (/^#{1,3}\s+/.test(line)) p.style.fontWeight = '600';
        container.appendChild(p);
      }
    }
    return container;
  };

  let conversationId: string | null = null;
  let mode: 'ask' | 'auto' = 'auto';
  let status: string = 'idle';
  let startedAt = 0;
  let lastToolLabel = '';
  let answerText = '';
  let errorText = '';
  let prompts: Array<{ id: string; kind: string; data: Record<string, unknown> }> = [];
  let timerId: ReturnType<typeof setInterval> | null = null;

  const port = chrome.runtime.connect({ name: portName });

  const syncModeBtn = () => {
    modeBtn.textContent = mode === 'auto' ? 'Auto' : 'Ask';
    modeBtn.classList.toggle('auto', mode === 'auto');
  };
  syncModeBtn();

  const isRunning = () => status === 'running' || status === 'awaiting_user';

  const render = () => {
    const active = isRunning();
    sendBtn.classList.toggle('stop', active);
    sendBtn.setAttribute('aria-label', active ? 'Stop' : 'Send');
    sendBtn.innerHTML = active
      ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';

    drawer.replaceChildren();
    const shouldShow = active || Boolean(answerText) || Boolean(errorText) || prompts.length > 0;
    drawer.classList.toggle('open', shouldShow);
    if (!shouldShow) return;

    if (active) {
      const row = document.createElement('div');
      row.className = 'status-row';
      const dots = document.createElement('span');
      dots.className = 'dots';
      dots.innerHTML = '<span class="dot"></span><span class="dot"></span><span class="dot"></span>';
      const secs = startedAt ? `${Math.max(0, Math.floor((Date.now() - startedAt) / 1000))}s` : '';
      const txt = document.createElement('span');
      txt.textContent =
        status === 'awaiting_user'
          ? `Waiting for you… ${secs}`
          : lastToolLabel
            ? `${lastToolLabel} · ${secs}`
            : `Citrus is working… ${secs}`;
      row.append(dots, txt);
      drawer.appendChild(row);
    }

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
        sub.style.fontSize = '12px';
        sub.textContent = String(p.data.summary ?? p.data.target ?? '');
        card.appendChild(sub);
      }
      const actions = document.createElement('div');
      actions.className = 'card-actions';
      const makeBtn = (label: string, val: unknown, primary = false) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = primary ? 'btn primary' : 'btn';
        b.textContent = label;
        b.addEventListener('click', () => port.postMessage({ type: 'answer', promptId: p.id, answer: val }));
        actions.appendChild(b);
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
      card.appendChild(actions);
      drawer.appendChild(card);
    }

    if (errorText) {
      const err = document.createElement('div');
      err.className = 'err';
      err.textContent = errorText;
      drawer.appendChild(err);
    }

    if (answerText) {
      drawer.appendChild(renderMarkdown(answerText));
      if (!active) {
        const foot = document.createElement('div');
        foot.className = 'footer-row';
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'link-btn';
        copyBtn.textContent = 'Copy summary';
        copyBtn.addEventListener('click', () => {
          void navigator.clipboard?.writeText(answerText).catch(() => undefined);
          copyBtn.textContent = 'Copied!';
          setTimeout(() => (copyBtn.textContent = 'Copy summary'), 1400);
        });
        const sideBtn = document.createElement('button');
        sideBtn.type = 'button';
        sideBtn.className = 'link-btn';
        sideBtn.textContent = 'Open full chat →';
        sideBtn.addEventListener('click', () => {
          void chrome.runtime.sendMessage({ type: 'citrus.overlay', op: 'expand' }).catch(() => undefined);
          destroy();
        });
        foot.append(copyBtn, sideBtn);
        drawer.appendChild(foot);
      }
    }
  };

  port.onMessage.addListener((event: Record<string, unknown>) => {
    if (event.type === 'bound') {
      conversationId = (event.conversationId as string | null) ?? null;
    } else if (event.type === 'snapshot') {
      const conv = event.conversation as { id?: string; mode?: 'ask' | 'auto' } | null;
      conversationId = conv?.id ?? null;
      if (conv?.mode) {
        mode = conv.mode;
        syncModeBtn();
      }
      status = String(event.status ?? 'idle');
      startedAt = event.startedAt ? Date.parse(String(event.startedAt)) : 0;
      prompts = Array.isArray(event.prompts) ? (event.prompts as typeof prompts) : [];
      const entries = Array.isArray(event.entries) ? (event.entries as Array<Record<string, unknown>>) : [];
      const lastAssistant = [...entries]
        .reverse()
        .find(e => e.kind === 'assistant' && typeof e.text === 'string' && e.text);
      const streaming = event.streaming as { text?: string } | undefined;
      answerText = streaming?.text || String(lastAssistant?.text ?? '');
      errorText = '';
      render();
    } else if (event.type === 'run_status') {
      status = String(event.status ?? 'idle');
      if (event.startedAt) startedAt = Date.parse(String(event.startedAt));
      if (!isRunning()) lastToolLabel = '';
      render();
    } else if (event.type === 'message_start') {
      errorText = '';
      render();
    } else if (event.type === 'message_update') {
      answerText = String(event.text ?? '');
      render();
    } else if (event.type === 'message_end') {
      const entry = event.entry as { kind?: string; text?: string; tone?: string } | undefined;
      if (entry?.kind === 'assistant' && entry.text) answerText = entry.text;
      if (entry?.kind === 'notice' && entry.tone === 'error' && entry.text) errorText = entry.text;
      render();
    } else if (event.type === 'tool_execution_start') {
      const row = event.row as { tool?: string } | undefined;
      if (row?.tool) lastToolLabel = `Running ${row.tool.replaceAll('_', ' ')}`;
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

  sendBtn.addEventListener('click', submit);
  input.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (isRunning() && conversationId) port.postMessage({ type: 'stop', conversationId });
      else destroy();
    }
  });
  modeBtn.addEventListener('click', () => {
    mode = mode === 'auto' ? 'ask' : 'auto';
    syncModeBtn();
    if (conversationId) port.postMessage({ type: 'set-mode', conversationId, mode });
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
    if (isRunning()) render();
  }, 500);

  const destroy = () => {
    if (timerId) clearInterval(timerId);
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
    focus: () => input.focus(),
  };
  input.focus();
  return true;
}

export async function openFloatingBar(tabId: number): Promise<void> {
  await setOverlayTab(tabId, true);
  await chrome.scripting
    .executeScript({
      target: { tabId },
      func: mountFloatingBar,
      args: ['open', OVERLAY_PORT_NAME],
      injectImmediately: true,
    })
    .catch(() => undefined);
}

export async function toggleFloatingBar(tabId: number): Promise<void> {
  const [res] = await chrome.scripting
    .executeScript({
      target: { tabId },
      func: mountFloatingBar,
      args: ['toggle', OVERLAY_PORT_NAME],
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
      args: ['close', OVERLAY_PORT_NAME],
      injectImmediately: true,
    })
    .catch(() => undefined);
}

/** Keeps the floating command bar alive across navigations on tabs where overlay mode is open. */
export function listenForFloatingBar(onExpand: (tabId: number) => void): void {
  chrome.webNavigation?.onCommitted.addListener(details => {
    if (details.frameId !== 0) return;
    void (async () => {
      const openTabs = await getOverlayTabs();
      if (openTabs.includes(details.tabId)) {
        await chrome.scripting
          .executeScript({
            target: { tabId: details.tabId },
            func: mountFloatingBar,
            args: ['open', OVERLAY_PORT_NAME],
            injectImmediately: true,
          })
          .catch(() => undefined);
      }
    })();
  });

  chrome.tabs?.onRemoved.addListener(tabId => {
    void setOverlayTab(tabId, false);
  });

  chrome.runtime.onMessage.addListener((message: unknown, sender) => {
    const m = message as { type?: string; op?: string } | undefined;
    if (m?.type !== 'citrus.overlay' || sender.id !== chrome.runtime.id) return;
    const tabId = sender.tab?.id;
    if (tabId === undefined) return;
    if (m.op === 'closed') {
      void setOverlayTab(tabId, false);
    } else if (m.op === 'expand') {
      // Called synchronously inside the user's click gesture so chrome.sidePanel.open succeeds!
      onExpand(tabId);
      void setOverlayTab(tabId, false);
    }
  });
}
