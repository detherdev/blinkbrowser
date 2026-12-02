// Fast visual Citrus cursor overlay: renders a sleek Citrus orange pointer + live action pill + click ripple
// inside a closed Shadow DOM (pointer-events: none, aria-hidden="true") so users watch Citrus explore, glide,
// and click across the page in real time with zero CDP latency and zero interference with snapshots or screenshots.

export type CursorPayload =
  | { kind: 'move'; x: number; y: number; label?: string; click?: boolean }
  | { kind: 'explore'; label?: string }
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
    exploreTimer: ReturnType<typeof setInterval> | null;
    resumeTimer: ReturnType<typeof setTimeout> | null;
    exploring: boolean;
    lastIndex: number;
    onHide: () => void;
  };
  const g = globalThis as unknown as Record<string, CursorState | undefined>;

  const stopExplore = (state: CursorState | undefined) => {
    if (!state) return;
    if (state.exploreTimer) {
      clearInterval(state.exploreTimer);
      state.exploreTimer = null;
    }
    if (state.resumeTimer) {
      clearTimeout(state.resumeTimer);
      state.resumeTimer = null;
    }
  };

  const remove = () => {
    const cur = g[KEY];
    if (!cur) return;
    stopExplore(cur);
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
        transition:transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
        display:flex; align-items:flex-start; gap:6px;
        filter:drop-shadow(0 3px 8px rgba(28,20,12,0.28));
      }
      .ptr.zip {
        transition:transform 115ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      .arrow { width:22px; height:22px; flex-shrink:0; }
      .badge {
        margin-top:12px; padding:2.5px 9px; border-radius:999px;
        background:#FF941A; color:#fff; font:600 11px/1.35 ui-sans-serif,system-ui,-apple-system,sans-serif;
        letter-spacing:-0.01em; white-space:nowrap; box-shadow:0 2px 8px rgba(255,148,26,0.38);
        opacity:0; transition:opacity 100ms ease;
      }
      .badge.on { opacity:1; }
      .ripple {
        position:fixed; width:30px; height:30px; margin-left:-15px; margin-top:-15px;
        border-radius:999px; border:2.5px solid #FF941A; background:rgba(255,148,26,0.18);
        pointer-events:none; animation:citrus-ripple 320ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
      }
      .scan-dot {
        position:fixed; width:14px; height:14px; margin-left:-7px; margin-top:-7px;
        border-radius:999px; border:1.5px solid rgba(255,148,26,0.65); background:rgba(255,148,26,0.12);
        pointer-events:none; animation:citrus-scan 420ms ease-out forwards;
      }
      @keyframes citrus-ripple {
        0% { transform:scale(0.35); opacity:0.95; }
        100% { transform:scale(2.0); opacity:0; }
      }
      @keyframes citrus-scan {
        0% { transform:scale(0.6); opacity:0.8; }
        100% { transform:scale(1.8); opacity:0; }
      }
      @media (prefers-reduced-motion: reduce) {
        .ptr { transition:none; }
        .ripple, .scan-dot { animation:none; opacity:0; }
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
    const startX = Math.round(window.innerWidth * 0.48);
    const startY = Math.round(window.innerHeight * 0.24);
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
      exploreTimer: null,
      resumeTimer: null,
      exploring: false,
      lastIndex: -1,
      onHide,
    };
    g[KEY] = cur;
  }

  const pickExplorePoints = (): Array<{ x: number; y: number }> => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const candidates = Array.from(
      document.querySelectorAll('h1, h2, h3, a[href], button, input, [role="button"], article, main p'),
    );
    const pts: Array<{ x: number; y: number }> = [];
    for (const el of candidates) {
      if (pts.length >= 18) break;
      if (el.closest('[data-citrus-overlay]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 16 || r.height < 12) continue;
      if (r.bottom < 40 || r.top > h - 85 || r.right < 24 || r.left > w - 24) continue;
      const cx = Math.max(24, Math.min(w - 60, Math.round(r.left + Math.min(r.width * 0.45, 140))));
      const cy = Math.max(28, Math.min(h - 90, Math.round(r.top + r.height * 0.5)));
      if (pts.some(p => Math.hypot(p.x - cx, p.y - cy) < 90)) continue;
      pts.push({ x: cx, y: cy });
    }
    if (pts.length < 3) {
      return [
        { x: Math.round(w * 0.26), y: Math.round(h * 0.24) },
        { x: Math.round(w * 0.62), y: Math.round(h * 0.34) },
        { x: Math.round(w * 0.4), y: Math.round(h * 0.52) },
        { x: Math.round(w * 0.72), y: Math.round(h * 0.28) },
        { x: Math.round(w * 0.32), y: Math.round(h * 0.42) },
      ];
    }
    return pts;
  };

  const stepExplore = (state: CursorState) => {
    if (!state.host.isConnected || state.wrap.style.opacity === '0') return;
    const pts = pickExplorePoints();
    let idx = (state.lastIndex + 1 + Math.floor(Math.random() * Math.max(1, pts.length - 1))) % pts.length;
    if (idx === state.lastIndex && pts.length > 1) idx = (idx + 1) % pts.length;
    state.lastIndex = idx;
    const pt = pts[idx]!;
    state.pointer.classList.remove('zip');
    state.x = pt.x;
    state.y = pt.y;
    state.pointer.style.transform = `translate3d(${pt.x}px, ${pt.y}px, 0)`;
    const dot = document.createElement('div');
    dot.className = 'scan-dot';
    dot.style.left = `${pt.x}px`;
    dot.style.top = `${pt.y}px`;
    state.rippleLayer.appendChild(dot);
    setTimeout(() => dot.remove(), 440);
  };

  const startExplore = (state: CursorState) => {
    stopExplore(state);
    state.exploring = true;
    stepExplore(state);
    state.exploreTimer = setInterval(() => stepExplore(state), 480);
  };

  cur.wrap.style.opacity = '1';

  if (payload.kind === 'explore') {
    if (payload.label !== undefined) {
      cur.badge.textContent = payload.label;
      cur.badge.classList.toggle('on', Boolean(payload.label));
    }
    startExplore(cur);
    return;
  }

  if (payload.kind === 'status') {
    cur.badge.textContent = payload.label;
    cur.badge.classList.toggle('on', Boolean(payload.label));
    if (!cur.exploreTimer) startExplore(cur);
    return;
  }

  // Exact target move/click: pause exploration, zip directly to (x, y), emit ripple, then resume exploring smoothly.
  stopExplore(cur);
  const x = Math.max(4, Math.min(window.innerWidth - 12, Math.round(payload.x)));
  const y = Math.max(4, Math.min(window.innerHeight - 12, Math.round(payload.y)));
  cur.pointer.classList.add('zip');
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
    setTimeout(() => ring.remove(), 340);
  }
  const activeCur = cur;
  activeCur.resumeTimer = setTimeout(() => {
    if (g[KEY] === activeCur && activeCur.host.isConnected) {
      activeCur.badge.textContent = 'Scanning…';
      activeCur.badge.classList.add('on');
      startExplore(activeCur);
    }
  }, 750);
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

  explore(tabId: number, label = 'Exploring…'): void {
    this.#send(tabId, { kind: 'explore', label });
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
