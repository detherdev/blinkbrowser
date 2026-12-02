// Fast visual Citrus cursor overlay: renders a sleek Citrus orange pointer + live action pill + click ripple
// inside a closed Shadow DOM (pointer-events: none, aria-hidden="true") so users watch Citrus zip around the page
// in real time without adding any CDP latency or ever interfering with hit-tests, snapshots, or screenshots.

export type CursorPayload =
  | { kind: 'move'; x: number; y: number; label?: string; click?: boolean }
  | { kind: 'status'; label: string }
  | { kind: 'hide' }
  | { kind: 'show' }
  | { kind: 'off' };

/**
 * Self-contained page-world function passed to chrome.scripting.executeScript.
 * Must NOT reference anything outside its own body.
 */
export function updateCitrusCursor(payload: CursorPayload): void {
  const KEY = '__citrusCursor';
  type CursorState = {
    host: HTMLElement;
    wrap: HTMLElement;
    pointer: HTMLElement;
    badge: HTMLElement;
    rippleLayer: HTMLElement;
    x: number;
    y: number;
    timer: ReturnType<typeof setInterval>;
    onHide: () => void;
  };
  const g = globalThis as unknown as Record<string, CursorState | undefined>;

  const remove = () => {
    const cur = g[KEY];
    if (!cur) return;
    clearInterval(cur.timer);
    removeEventListener('pagehide', cur.onHide);
    cur.host.remove();
    g[KEY] = undefined;
  };

  if (payload.kind === 'off') return remove();

  let cur = g[KEY];
  if (payload.kind === 'hide') {
    if (cur) cur.wrap.style.opacity = '0';
    return;
  }
  if (payload.kind === 'show') {
    if (cur) cur.wrap.style.opacity = '1';
    return;
  }

  if (!cur || !cur.host.isConnected) {
    remove();
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.setAttribute('data-citrus-overlay', '');
    host.setAttribute('data-citrus-cursor', '');
    host.style.cssText =
      'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;display:block;contain:strict';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      .wrap { position:fixed; inset:0; pointer-events:none; transition:opacity 120ms ease; opacity:1; }
      .ptr {
        position:fixed; top:0; left:0; pointer-events:none; will-change:transform;
        transition:transform 95ms cubic-bezier(0.22, 1, 0.36, 1);
        display:flex; align-items:flex-start; gap:6px;
        filter:drop-shadow(0 2px 6px rgba(28,20,12,0.28));
      }
      .arrow { width:22px; height:22px; flex-shrink:0; }
      .badge {
        margin-top:12px; padding:2px 8px; border-radius:999px;
        background:#FF941A; color:#fff; font:600 11px/1.35 ui-sans-serif,system-ui,-apple-system,sans-serif;
        letter-spacing:-0.01em; white-space:nowrap; box-shadow:0 2px 8px rgba(255,148,26,0.38);
        opacity:0; transition:opacity 90ms ease;
      }
      .badge.on { opacity:1; }
      .ripple {
        position:fixed; width:28px; height:28px; margin-left:-14px; margin-top:-14px;
        border-radius:999px; border:2.5px solid #FF941A; background:rgba(255,148,26,0.18);
        pointer-events:none; animation:citrus-ripple 280ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
      }
      @keyframes citrus-ripple {
        0% { transform:scale(0.35); opacity:0.95; }
        100% { transform:scale(1.9); opacity:0; }
      }
      @media (prefers-reduced-motion: reduce) {
        .ptr { transition:none; }
        .ripple { animation:none; opacity:0; }
      }
    </style>
    <div class="wrap">
      <div class="ripples"></div>
      <div class="ptr">
        <svg class="arrow" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M4.5 2.8L20.2 11.4L13.1 13.5L9.8 20.5L4.5 2.8Z" fill="#FF941A" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
        </svg>
        <span class="badge"></span>
      </div>
    </div>`;
    document.documentElement.appendChild(host);
    const onHide = () => remove();
    addEventListener('pagehide', onHide);
    const timer = setInterval(() => {
      if (!globalThis.chrome?.runtime?.id) remove();
    }, 2000);
    const startX = Math.round(window.innerWidth * 0.5);
    const startY = Math.round(window.innerHeight * 0.18);
    const ptr = root.querySelector('.ptr') as HTMLElement;
    ptr.style.transform = `translate3d(${startX}px, ${startY}px, 0)`;
    cur = {
      host,
      wrap: root.querySelector('.wrap') as HTMLElement,
      pointer: ptr,
      badge: root.querySelector('.badge') as HTMLElement,
      rippleLayer: root.querySelector('.ripples') as HTMLElement,
      x: startX,
      y: startY,
      timer,
      onHide,
    };
    g[KEY] = cur;
  }

  cur.wrap.style.opacity = '1';
  if (payload.kind === 'status') {
    cur.badge.textContent = payload.label;
    cur.badge.classList.toggle('on', Boolean(payload.label));
    return;
  }

  const x = Math.max(4, Math.min(window.innerWidth - 12, Math.round(payload.x)));
  const y = Math.max(4, Math.min(window.innerHeight - 12, Math.round(payload.y)));
  cur.x = x;
  cur.y = y;
  cur.pointer.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  if (payload.label !== undefined) {
    cur.badge.textContent = payload.label;
    cur.badge.classList.toggle('on', Boolean(payload.label));
  }
  if (payload.click) {
    const ring = document.createElement('div');
    ring.className = 'ripple';
    ring.style.left = `${x}px`;
    ring.style.top = `${y}px`;
    cur.rippleLayer.appendChild(ring);
    setTimeout(() => ring.remove(), 320);
  }
}

/** Fire-and-forget cursor controller used by RunManager & layerPort; never blocks browser-control actions. */
export class CitrusCursor {
  #send(tabId: number, payload: CursorPayload): void {
    if (!globalThis.chrome?.scripting) return;
    void chrome.scripting
      .executeScript({
        target: { tabId },
        func: updateCitrusCursor,
        args: [payload],
        injectImmediately: true,
      })
      .catch(() => undefined);
  }

  move(tabId: number, x: number, y: number, label?: string, click = false): void {
    this.#send(tabId, { kind: 'move', x, y, label, click });
  }

  status(tabId: number, label: string): void {
    this.#send(tabId, { kind: 'status', label });
  }

  clear(tabId: number): void {
    this.#send(tabId, { kind: 'off' });
  }

  clearTabs(tabIds: readonly number[]): void {
    for (const tabId of tabIds) this.clear(tabId);
  }
}
