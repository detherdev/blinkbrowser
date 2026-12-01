# Blink Browser — Engineering Hand-Off Specification (v2.0)

> **Purpose:** Single source of truth for evolving our `detherdev/blinkbrowser` fork (based on `nanobrowser/nanobrowser` v0.3.0, Apache-2.0) into **Blink**—an autonomous Chrome/Edge browser operator engineered to **surpass human-level browsing speed and page understanding**, even on the most hostile, ad-saturated, dynamic corners of the live web.

---

## 1. Project Mission, North Star & "The Ad-Maze Turing Test"

### What We Are Building
**Blink** is a local-first, superhuman-speed agentic Chrome/Edge browser operator built on our `detherdev/blinkbrowser` fork (`nanobrowser@0.3.0`, Apache-2.0). Rather than behaving like a slow, single-threaded sidebar chatbot that clicks once every 3–5 seconds and gets trapped by pop-ups, Blink operates with **browser-engine X-ray vision and native CDP speed**:

1. **Surpasses Human Browsing Speed (3×–10× faster):** Eliminates upstream's hidden latency taxes (5s `networkIdle` stalls, 1.5–1.9s settle polls, 5s `OBSCURED` retries, full-res PNG screenshots, redundant `DOM.describeNode` loops), introduces 3-lane model routing (Lane 0 deterministic / Lane 1 fast triage / Lane 2 deep reasoning), and batches compound actions cleanly.
2. **Conquers Adversarial Web UIs ("The Ad-Maze Turing Test"):** Passes the hardest real-world stress test for agentic browsing—navigating hostile, ad-heavy media/streaming hubs to locate and start a verified live video stream—by defeating transparent click-hijack overlays, auto-quarantining pop-under ad tabs in < 20ms, distinguishing real `<video>` controls from fake "Play HD / Close X" decoys, racing 3–4 candidate mirrors in parallel, and verifying real decoded video frames (`totalVideoFrames` delta + HLS/DASH network telemetry).
3. **Compiles Repeat Workflows into 0-LLM Skills:** Familiar checkout, booking, research, and navigation workflows replay locally in < 1.5s with **zero LLM calls**—waking Lane 1 only to self-heal a single broken step and persisting the patch.
4. **Orchestrates Parallel Fan-Out & Candidate Racing:** Runs 3–4 concurrent worker tabs inside a collapsed Chrome Tab Group with strict same-domain collision mutexes—supporting both **All-Complete Comparison** (shopping/research) and **First-Winner Racing** (live streams/availability).
5. **Learns Personal Taste & Host Quirks:** Stores scoped, typed memory (preferences, non-PCI defaults, per-domain overlay/UI quirks) injected selectively by domain and task.

### Non-Goals & Hard Safety Boundaries
* **No CAPTCHA / Anti-Bot Bypass:** Never attempt to solve, click through, compute, or bypass CAPTCHAs, Cloudflare Turnstile, or "verify you are human" proof-of-work gates. Always pause deterministically and invoke `ask_user(kind: "takeover")` for human completion.
* **No Generic Chatbot UI:** Do not build a slow "summarize this page" conversational sidebar.
* **No Single-Page Multi-Agent Swarms:** Never split a single linear page into Planner + Critic + Navigator agents (adds latency and drift). Reserve concurrency strictly for independent multi-tab fan-out / candidate racing.
* **No PCI / Password Storage or Payment Iframe Bypass:** Never store raw card PAN/CVV or passwords, and never bypass cross-origin payment iframes.
* **No Healthcare/EMR Reuse:** Do not reuse this `chrome.debugger` fork for HIPAA/EMR clinic products.

---

## 2. Hard Agent Operating Rules (Non-Negotiable)

All code changes, refactors, and tests in this repository must obey these invariants (reconciled directly with upstream `AGENTS.md` and ESLint rules):

1. **Preserve Upstream Architecture & ESLint Import Boundaries (`AGENTS.md`):**
   * Nothing under `src/browser-control/` may import from outside `src/browser-control/`. All other modules import the layer **only** through `src/browser-control/index.ts`.
   * `src/browser-control/` stays **100% deterministic (zero LLM logic inside the layer)**.
   * `src/agent/` reaches Chrome APIs **only** through typed port interfaces passed in by `src/extension/`.
   * `src/side-panel/` and `src/options/` never import `src/agent/` or `src/extension/`; they communicate with the background worker strictly through `src/ui/protocol.ts`.
   * `src/llm/` knows nothing about browsers or Chrome storage.
2. **Never Bypass `src/browser-control/` Safety, Ref, and Frame Layers:**
   * All new tools, compiled skill replayers, and adversarial helpers must route through `src/browser-control/index.ts`, Puppeteer's frame topology (`PuppeteerFrameTopology`), and CDP node handles. Never inject raw `document.querySelector(...).click()` shortcuts or build a parallel CDP frame registry.
   * Keep observation strictly **read-only** (Invariant 6). Any adversarial overlay neutralization (`clear_overlay`) is an explicit, opt-in action tool logged transparently in the receipt (Invariant 4).
3. **Zero Module-Level Mutable State for Durable Run State in MV3 Service Worker:**
   * MV3 service workers suspend on idle. Persist active `ExecutionGraph`, racing state, and domain locks in `chrome.storage.session`. Persist `CompiledSkill` playbooks and `OperatorMemory` in IndexedDB (`idb`, extending `src/store/db.ts`).
4. **Deterministic Policy Gates Stay Outside the LLM:**
   * Confirmation gates for payments, order submissions, bookings, account deletions, credential fields, and CAPTCHA takeovers must remain enforced in deterministic TypeScript inside `src/browser-control/core/interaction/gate.ts`, `src/agent/`, and `src/skills/replayer.ts`.
5. **Cross-Origin Payment Iframe Boundary:**
   * Explicitly block CDP typing/clicking inside known payment processor frames (Stripe Elements, Braintree, Shopify Pay, Adyen, PayPal). Fill preceding checkout fields, highlight the payment container, and hand focus to the user.
6. **Preserve Upstream Mergeability & Dependency Hygiene:**
   * Keep new Blink capabilities isolated in new domain modules (`src/router/`, `src/skills/`, `src/orchestrator/`, `src/memory/`, `src/shield/`) rather than rewriting upstream core plumbing in place.
   * Keep `src/options/licences.ts` synchronized with `package.json` dependencies (enforced by unit test) and pass `--use-mock-keychain` on every Chrome for Testing launch.
7. **Every Browser-Control, Shield, or Orchestration Change Requires Tests:**
   * Pair pure logic with Vitest unit tests (`pnpm test`) over recorded CDP payloads, and browser-dependent features with deterministic local HTML fixtures in `fixtures/pages/` and `pnpm autorun` scenarios.

---

## 3. Audited Tech Stack & Target Repository Architecture

### Verified Baseline (`detherdev/blinkbrowser` @ `master` / `nanobrowser@0.3.0`)
* **Runtime & Toolchain:** Node `24.23.0` (pinned via `.node-version`), `pnpm@10.34.7` (Corepack), WXT `0.21.4`, TypeScript `6.0.3`, Vite `8.3.5`, Vitest `5.0.5`, React `18.3.1`, Tailwind CSS `3.4.17`
* **AI & Data Stack:** Vercel AI SDK `7.0.150` (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/amazon-bedrock`), `zod@4.6.7`, `idb@8.0.4`
* **Browser Control:** `chrome.debugger` (CDP 1.3) + `puppeteer-core@25.16.0` (frame topology only)
* **Already Present Upstream (Build On, Do Not Duplicate):**
  * `fill_form` batched form input (`src/browser-control/core/tools/fill.ts`)
  * Post-action DOM diff engine (`src/browser-control/core/perception/diff.ts`, `withPageState` in `navigate.ts`)
  * Compact prompt-cached system prompt (`src/agent/prompt.ts`, ~6.9 KB)
  * Cross-frame OOPIF hit testing (`src/browser-control/core/interaction/actionability.ts`)

### Target Directory Layout
```text
repo-root/
├── antigravity_engineering_hand_off_spec.md  # Master specification (this file)
├── AGENTS.md / CLAUDE.md                     # Hard operating rules & import boundaries
├── .node-version                             # 24.23.0
├── entrypoints/                              # [KEEP + EXTEND] background, sidepanel, options, welcome, offscreen, testpanel
├── public/
│   └── rulesets/                             # [NEW] Compact MV3 declarativeNetRequest ad/popunder shield JSON rules
├── fixtures/pages/                           # [EXTEND] Add adversarial-stream-maze.html, checkout-form.html, store-{a,b,c}.html
├── src/
│   ├── browser-control/                      # [EXTEND — 100% deterministic, zero external imports]
│   │   ├── core/perception/
│   │   │   ├── capture.ts                    # [OPTIMIZE] Parallel planFrames, DOMSnapshot field facts, media-aware adFrame policy
│   │   │   ├── network-tap.ts                # [NEW] Per-tab JSON + HLS/DASH (.m3u8/.mpd) CDP Network ring buffer
│   │   │   ├── media-probe.ts                # [NEW] Cross-frame HTMLVideoElement & playback-quality verifier
│   │   │   └── overlay-xray.ts               # [NEW] elementsFromPoint stack analyzer & click-hijack trap classifier
│   │   ├── core/interaction/
│   │   │   ├── actionability.ts              # [OPTIMIZE] Adaptive stability gap + instant fast-fail on stationary trap overlays
│   │   │   └── evidence.ts                   # [OPTIMIZE] Adaptive settle polling + Pop-Under Quarantine hook (don't adopt spam tabs)
│   │   ├── core/tools/
│   │   │   ├── navigate.ts                   # [OPTIMIZE] Tiered readiness (DOMContentLoaded/interactive) vs 5s networkIdle stall
│   │   │   ├── observe.ts                    # [OPTIMIZE] Downscaled JPEG/WebP screenshots + targeted visual crop grounding
│   │   │   ├── media.ts                      # [NEW] `inspect_media` deterministic tool
│   │   │   └── overlay.ts                    # [NEW] `clear_overlay` auditable trap-dismissal tool (Ad-Shield mode)
│   │   └── probe/source.ts                   # [EXTEND] Add `stackAtPoint`, `mediaSummary`, and `neutralizeTrap` probe methods
│   ├── shield/                               # [NEW] MV3 DNR session ruleset manager + webNavigation pop-under quarantine controller
│   ├── router/                               # [NEW] Lane 0 / Lane 1 / Lane 2 complexity classifier & multi-tier model dispatcher
│   ├── llm/                                  # [EXTEND] Preserve existing providers + add optional Vercel AI Gateway & tiered profiles
│   ├── skills/                               # [NEW] Trace recorder, skill compiler, 0-LLM replayer, Step-N Lane-1 self-healer
│   ├── orchestrator/                         # [NEW] Fan-out & First-Winner Candidate Racer, Tab-Group pool, same-domain mutex, reducer
│   ├── memory/                               # [NEW] Typed OperatorMemory (non-PCI checkout defaults, taste rules, per-host quirks)
│   ├── agent/                                # [EXTEND] Multi-lane loop integration, skill lookup, shield telemetry, phase tool slimming
│   ├── extension/                            # [EXTEND] Strip upstream PostHog telemetry, wire Shield + Orchestrator + session persistence
│   ├── store/                                # [EXTEND] Add IndexedDB stores for compiled_skills & operator_memory in db.ts
│   └── side-panel/                           # [REBUILD] Command-first Blink Operator Deck, Race/Compare Board, Shield HUD, Receipt Vault
```

---

## 4. Phase 0: Fork Sync, Rebrand & Apache-2.0 Compliance (Baseline Verified)

### 4.1 Environment & Git Sync Status
* `origin` → `https://github.com/detherdev/blinkbrowser.git` (tracking `master`)
* `upstream` → `https://github.com/nanobrowser/nanobrowser.git` (for periodic upstream rebases/cherry-picks)
* Verified green on baseline: Node `24.23.0`, `pnpm@10.34.7`, `pnpm test` (**937 passed**), `pnpm build` (**1.4s**).

### 4.2 Commercialization, Rebrand & Apache-2.0 Checklist
* [ ] **Full Rebrand to Blink:** Replace extension name (`public/_locales/*/messages.json`), icons (`public/icon-*.png`, `public/brand/*`), `package.json` metadata, manifest descriptions, storage key prefixes (`nb.*` → `blink.*` with clean migration), OpenRouter headers in `src/llm/providers.ts#L222`, and prompt identity in `src/agent/prompt.ts`. Remove all "Nanobrowser" trademarks.
* [ ] **License Preservation:** Keep upstream Apache-2.0 `LICENSE` intact, add `NOTICE` attributing Nanobrowser v0.3.0, and keep `src/options/licences.ts` accurate and passing its unit test.
* [ ] **Modification Headers:** Add a concise modification notice header at the top of substantially altered upstream files.
* [ ] **Telemetry Removal:** Strip PostHog analytics (`src/extension/analytics.ts`, `src/extension/analytics-payload.ts`, `src/store/analytics.ts`, `.env.example`, and analytics hooks in `src/extension/run-manager.ts` and `src/options/PrivacyCard.tsx`).
* [ ] **Dependency Audit:** Verify `pnpm licenses list` contains zero GPL/AGPL dependencies.

---

## 5. Detailed Technical Specifications (Five Pillars)

### Pillar A: Superhuman Speed Engine (`src/browser-control/`, `src/router/`)

#### A.1 Eliminate Upstream Browser-Control Latency Taxes
Fix the 6 concrete bottlenecks identified in the codebase audit:
1. **Tiered Navigation Readiness (`src/browser-control/core/tools/navigate.ts`):**
   * Replace unconditional wait for `networkIdle` (`NAVIGATION_BUDGET_MS = 5_000`) with tiered readiness:
     * `fast` (default for agent runs): resolves on `DOMContentLoaded` + first non-empty main-frame AXTree or `300 ms` quiet window after `load` (typical: **400–900 ms** instead of 5,000 ms).
     * `network_idle` (opt-in): preserves legacy behavior for slow data tables.
2. **Adaptive Actionability & Settle (`actionability.ts`, `evidence.ts`):**
   * Make `STABLE_GAP_MS` adaptive (`20 ms` when the element already existed in the previous capture with identical bounds; `50 ms` for newly appeared/animating elements).
   * Replace fixed `POLL_MS = 100` / `CAP_MS = 1_500` with exponential early polling (`25ms, 50ms, 100ms, 150ms...`, default cap `800 ms` unless `expect` is set), exiting immediately on strong signals (URL change, target value/checked change, target removed, modal dismissed, or new media stream started).
   * Skip the 400 ms `#keepsChanging()` volatility sleep when a strong signal was already captured or when the target element itself mutated.
3. **Single-Pass Frame & Field Capture (`capture.ts`):**
   * Parallelize `planFrames()` `DOM.getFrameOwner` + `DOM.getBoxModel` calls across sibling frames instead of sequential awaits.
   * Eliminate up to 300 individual `DOM.describeNode` IPC calls in `fieldFacts()` by reading `tag`, `type`, `autocomplete`, `name`, and `id` directly from the parallel `DOMSnapshot.captureSnapshot` layout payload (falling back to `DOM.describeNode` only if layout failed).
4. **Fast Visual Screenshots & Targeted Crop Grounding (`observe.ts`):**
   * Add `format: 'jpeg' | 'webp' | 'png'` (default `'jpeg'`, quality `72`, max dimension `1280 px`) for vision model turns—cutting payload size by 5–10× and vision TTFT by ~60%.
   * Support `clip` crops around specific ambiguous regions (e.g., an embedded video player or modal header) so Lane-1 visual grounding runs in < 500 ms.
5. **CDP Network-First Data & Media Tap (`src/browser-control/core/perception/network-tap.ts`):**
   * Per-tab in-memory ring buffer (max 30 JSON payloads ≤ 2 MB each + max 40 media manifest/segment events `.m3u8`, `.mpd`, `video/*`, `audio/*`, recording HTTP status & origin).
   * Automatically disabled on sensitive auth/payment URLs (`isSensitiveUrl`).
   * All extracted payload summaries returned inside `<<<page-content>>>` untrusted boundaries.

#### A.2 Three-Lane Model Router (`src/router/`)
Replace upstream's single-model loop with complexity-aware lane dispatch while keeping prompt prefixes cache-friendly:

| Lane | Workload | Latency Target | Engine |
| :--- | :--- | :--- | :--- |
| **Lane 0 (Deterministic)** | Compiled skill replay, DNR Ad Shield, Pop-Under Quarantine, Overlay X-Ray, `inspect_media`, network JSON/HLS parsing, `fill_form` | **< 150 ms** | Local TypeScript (0 LLM calls) |
| **Lane 1 (Fast Triage & Grounding)** | Routine navigation clicks, modal/overlay dismissal, candidate mirror triage, Step-N skill self-healing, cropped visual grounding | **250–800 ms** | Fast tool-calling / VLM tier (e.g., Gemini Flash / Flash-Lite, Claude Haiku, or user-configured Fast Model) |
| **Lane 2 (Deep Operator)** | Novel multi-step workflows, ambiguous page disambiguation, complex recovery, fan-out planning & final synthesis | **1.5–4.0 s** | Frontier reasoning model (e.g., Claude Sonnet / Gemini Pro / GPT) |

* **Configuration:** Users can assign a **Fast Model (Lane 1)** and **Deep Model (Lane 2)** directly from their existing configured providers in Settings (zero backend required), OR connect a unified **Vercel AI Gateway** / custom proxy endpoint with automatic fallbacks.

---

### Pillar B: Adversarial Web Defense & X-Ray Perception ("The Ad-Maze Turing Test")

Engineered specifically to let Blink breeze through hostile, ad-heavy streaming and media sites faster and more reliably than any human:

#### B.1 Layer-0 Network Ad & Pop-Under Shield (`src/shield/dnr.ts`)
* Add `"declarativeNetRequest"` (or optional `"declarativeNetRequestWithHostAccess"`) permission to `src/ui/manifest-permissions.ts`.
* Bundle a compact, curated MV3 DNR ruleset targeting high-noise ad networks, pop-under script domains, and click-hijack redirectors (well within Chrome's 30,000 guaranteed static rule quota, evaluated natively in C++ with 0 ms JS overhead).
* **Default Scope:** **Blink Agent Tabs Only** (via session rules bound to active agent `tabIds`), with an opt-in user toggle for global protection.

#### B.2 Layer-0 Pop-Under & Tab-Hijack Quarantine (`src/shield/quarantine.ts` + `evidence.ts`)
* Listen to `chrome.webNavigation.onCreatedNavigationTarget` and `chrome.tabs.onCreated` during active Blink runs.
* When the agent clicks a non-navigation target (e.g., Play button, video container, Close button, or transparent trap) and an unsolicited tab spawns to a different eTLD+1 / known ad-redirector while the source tab remains on the working page:
  1. **Immediately close the spawned tab in < 20 ms** (`chrome.tabs.remove`) before it finishes loading or steals focus.
  2. **Do NOT adopt the spam tab** into `ctx.session` and **do NOT abort the current action batch** in `loop.ts`.
  3. Record `{ quarantinedPopups: [{ url, domain, closedMs }] }` in the action receipt and increment the live Shield counter in the Operator Deck HUD.
* Preserve legitimate user-requested new tabs (`tabs open`, explicit `<a target="_blank">` links whose destination matches the task's intended domain/link text).

#### B.3 Transparent Overlay X-Ray & Persistent Occlusion Fast-Fail (`overlay-xray.ts`, `probe/source.ts`, `actionability.ts`)
* Add read-only `stackAtPoint(x, y)` to `src/browser-control/probe/source.ts` using `document.elementsFromPoint(x, y)` (piercing open Shadow DOMs) to inspect every layer above the target element.
* Deterministically classify occluding elements:
  * `transparent_click_trap`: `opacity <= 0.05` or transparent background with no visible text/media, `position: fixed|absolute`, `z-index >= 999`, covering `> 30%` of viewport or covering a `<video>`/`<iframe>`.
  * `interstitial_modal`: opaque/semi-opaque overlay containing a detectable close control (`×`, `Close`, `Skip`, `Dismiss`, or corner icon button).
  * `transient_blocker`: toast/spinner/animation expected to clear on its own.
* **Fast-Fail in `actionability.ts`:** If two checks 50 ms apart hit the *same stationary* `transparent_click_trap` or `interstitial_modal`, throw a structured `OCCLUDED_BY_OVERLAY` error **immediately (~60 ms instead of 5,000 ms)** containing the trap classification, covering node description, and any candidate close-button ref.
* **Auditable `clear_overlay` Tool (`src/browser-control/core/tools/overlay.ts`):** When Ad-Shield Mode is active, the agent (or Lane-0 auto-recovery) can invoke `clear_overlay(targetRef)`:
  * If a safe visible close button exists inside the modal, click it via normal CDP pointer dispatch.
  * If the blocker is a verified `transparent_click_trap`, neutralize it via probe (`pointer-events: none; visibility: hidden`) and emit a full audit receipt (`mechanism: 'overlay_neutralized'`, `neutralizedCount`, `selectors`).

#### B.4 Media-Aware Frame Policy (`capture.ts`)
* Replace blind `if (frame.adFrame) skip()` in `src/browser-control/core/perception/capture.ts#L175` with a **media-aware policy**:
  * Still skip small ad banners (`width < 280 || height < 180`) and known pure-tracker frames.
  * **Capture** any frame whose bounding box covers `>= 30%` of the viewport OR whose dimensions match a video player (`>= 320×180` in the main content region), tagging it `[ad-flagged-frame]` in the outline so the agent can see interstitial close buttons and misclassified third-party video embeds!

#### B.5 Deterministic Media & Stream Verifier (`src/browser-control/core/tools/media.ts`)
Expose a dedicated Layer-0 tool `inspect_media()` (zero LLM calls, < 400 ms) that probes every captured frame (main + OOP iframes) and the `network-tap` media ring buffer, returning:
```ts
export interface MediaCandidate {
  frameId: string;
  frameUrl: string;
  rect: { x: number; y: number; width: number; height: number };
  readyState: number;             // 0..4 (HAVE_FUTURE_DATA >= 3)
  paused: boolean;
  muted: boolean;
  ended: boolean;
  currentTime: number;
  duration: number | null;        // null/Infinity for live streams
  videoWidth: number;
  videoHeight: number;
  framesDecodedStart: number;
  framesDecodedEnd: number;       // sampled 350ms later via getVideoPlaybackQuality()
  isAdvancing: boolean;           // framesDecodedEnd > framesDecodedStart || currentTime delta > 0.1
  likelyAd: boolean;              // short duration (<95s) OR ad DOM class OR ad-origin manifest
  adSignals: string[];
  networkStreams: Array<{
    url: string;
    kind: 'hls' | 'dash' | 'progressive' | 'segment';
    status: number;               // 200 vs 403/404 dead mirror detection
  }>;
  verdict: 'live_playing' | 'vod_playing' | 'ad_playing' | 'paused_ready' | 'buffering' | 'dead_or_decoy';
}
```
This gives Blink **superhuman ground truth**: it never mistakes a fake Play screenshot, a frozen spinner, a 404 mirror, or a 15-second pre-roll ad for a working live stream.

---

### Pillar C: Parallel Fan-Out & First-Winner Candidate Racing (`src/orchestrator/`)

#### C.1 MV3 Session-Persisted Execution Graph
Persist the entire `ExecutionGraph` in `chrome.storage.session` on every transition so worker restarts recover cleanly:
```ts
export type OrchestrationMode = 'linear' | 'fan_out_compare' | 'race_first_winner';
export type WorkerStatus =
  | 'queued'
  | 'waiting_domain_lock'
  | 'running'
  | 'awaiting_confirm'
  | 'won'
  | 'completed'
  | 'cancelled_loser'
  | 'failed';

export interface WorkerJob {
  jobId: string;
  hostname: string;
  startUrl: string;
  objective: string;
  skillId?: string;
  tabId?: number;
  status: WorkerStatus;
  elapsedMs: number;
  usedFastPath: boolean;
  popupsBlocked: number;
  result?: Record<string, unknown>;
  error?: string;
}

export interface ExecutionGraph {
  runId: string;
  mode: OrchestrationMode;
  tabGroupId?: number;
  maxConcurrency: number; // Default: 3 (hard cap: 4 locally)
  winnerJobId?: string;
  jobs: WorkerJob[];
  createdAt: number;
}
```

#### C.2 Two Parallel Execution Strategies
1. **Fan-Out Compare (`fan_out_compare`):** Opens up to 3–4 sites concurrently in a collapsed Tab Group (`Blink • 3 running`), extracts structured data via `network-tap` first (DOM fallback), and streams rows into the comparison table as each finishes.
2. **First-Winner Candidate Racing (`race_first_winner`):**
   * Ideal for flaky stream mirrors, ticket availability, or search result triage.
   * Launches 3–4 candidate links in parallel background tabs inside a collapsed Tab Group (with Ad Shield & Pop-Under Quarantine active on every worker tab).
   * Each worker runs a tight Lane-0/Lane-1 loop ending in a deterministic predicate (e.g., `inspect_media().verdict === 'live_playing'`).
   * The millisecond any worker satisfies the predicate, the orchestrator **promotes that tab** (unmutes if desired, focuses it for the user), **cancels and closes all losing/dead tabs**, and reports the winning latency!
3. **Same-Domain Collision Mutex (`src/orchestrator/domain-mutex.ts`):** Keyed by normalized `eTLD+1`. Distinct domains run in parallel; multiple jobs hitting the same authenticated domain serialize cleanly so cookies/carts never collide.

---

### Pillar D: Procedural Skill Engine & Scoped Memory (`src/skills/`, `src/memory/`)

1. **Four-Stage Procedural Learning Loop (IndexedDB via `idb` in `src/store/db.ts`):**
   * **Trace Recording (`src/skills/recorder.ts`):** Captures successful action sequences with `SemanticTarget` fingerprints (`role`, `accessibleName`, `labelText`, `testId`, `nearbyText`, `cssFallback`, `frameUrlPattern`), parameter values, and postconditions.
   * **Skill Compilation (`src/skills/compiler.ts`):** Prunes dead-end clicks and pop-under noise, parameterizes literal values (`{{query}}`, `{{team}}`, `{{size}}`), and saves a versioned `CompiledSkill`.
   * **0-LLM Fast Replay (`src/skills/replayer.ts`):** Replays steps directly through `src/browser-control/index.ts` at native CDP speed (< 1.5s, 0 LLM calls) while strictly enforcing deterministic confirmation gates.
   * **Step-N Self-Healing (`src/skills/healer.ts`):** If Step `N` fails resolution or postcondition, pauses at Step `N`, sends only the current compact outline + `SemanticTarget` to **Lane 1**, patches the selector, resumes 0-LLM replay at Step `N+1`, and increments `version` in IndexedDB.
2. **Structured Operator Memory (`src/memory/`):**
   * Domain-scoped injection only (never dump entire memory into prompts):
     * `checkoutDefaults` (strictly non-PCI shipping profiles, email, delivery preference, loyalty IDs)
     * `tasteRules` (prioritized hard/soft decision preferences)
     * `siteQuirks` (per-host learned notes, e.g., `"Click Play twice to clear invisible overlay"`, `"Promo box inside gift-card accordion"`, `"Mirror 1 is usually dead; prefer Mirror 2/3"`)

---

### Pillar E: Blink Operator Deck UX & Hard Policy Vault (`src/side-panel/`)

Replace upstream's chat-heavy panel with a high-density, Raycast/Linear-inspired **Blink Operator Deck**:
1. **Command Launcher (`Cmd+Shift+K` / `Alt+Shift+B`):** Instant natural command + `/skill` slash autocomplete with inline parameter pills.
2. **Live Speed & Shield HUD:** Compact step timeline showing:
   * Lane badge: `LANE 0 • 0 LLM` | `LANE 1 • FAST` | `LANE 2 • DEEP`
   * Live millisecond stopwatch per step and total run time
   * **Ad-Shield Counter Pill:** e.g., `🛡 4 pop-unders blocked · 2 overlays cleared`
3. **Parallel Race & Comparison Board:** Live progress strips for concurrent worker tabs, auto-highlighting the winning tab in Race mode or rendering sortable comparison tables in Compare mode with one-click `Focus Tab` / `Prep Checkout` actions.
4. **Pre-Flight Checkout Receipt Card (Hard Policy Vault):** Deterministic pause before any `Pay`, `Place Order`, `Confirm Booking`, `Submit`, or `Delete` action—plus explicit **Human Takeover Card** for CAPTCHAs and cross-origin payment iframes.
5. **One-Click `Compile & Save Skill` Bar:** Surfaces automatically after successful novel multi-step runs.

---

## 6. Deterministic Benchmark Fixtures & Milestone Verification Gates

Do not advance to the next milestone until all tests (`pnpm test`, `pnpm type-check`, `pnpm lint`, `pnpm build`) and milestone fixture checks pass green:

| Milestone | Scope | Key New Local Fixtures | Hard Verification Gate |
| :--- | :--- | :--- | :--- |
| **M1: Rebrand, Telemetry Strip & Speed Baseline** | Rebrand to Blink, remove PostHog, tiered navigation readiness, adaptive actionability/settle, single-pass capture, JPEG screenshots, `src/router/` (Lane 1/2) | `fixtures/pages/slow-beacon-spa.html`, `fixtures/pages/checkout-form.html` | Beacon-heavy SPA navigates in **< 1.0s** (down from 5.0s); 10-field checkout completes in 1–2 turns; 0 PostHog references; `licences.ts` test passes. |
| **M2: Adversarial Shield & Media X-Ray ("Ad-Maze Core")** | `src/shield/` (MV3 DNR + Pop-Under Quarantine), `overlay-xray.ts`, `clear_overlay`, media-aware `adFrame` policy, `network-tap.ts`, `inspect_media` | `fixtures/pages/adversarial-stream-maze.html` (transparent click-hijack overlays, 3 pop-under traps, fake Play/Close decoys, pre-roll ad video, cross-origin iframe with live canvas-to-MediaStream `<video>`) | Clears 3 pop-under traps + 2 transparent overlays + identifies real playing `<video>` vs decoy/ad in **< 4.0s** with **0 adopted spam tabs**. |
| **M3: Parallel Fan-Out & Candidate Racing** | `src/orchestrator/` (`domain-mutex.ts`, `pool.ts` on `chrome.storage.session`, `reducer.ts`, `racer.ts`), collapsed Tab Group lifecycle | `fixtures/pages/stream-hub-race.html` (3 mirrors: 404 dead, fake ad loop, live stream), `fixtures/pages/store-{a,b,c}.html` | Races 3 stream mirrors concurrently, promotes live winner and closes dead losers in **< 5.0s**; 3-store compare streams JSON rows via network-tap; same-domain jobs serialize cleanly. |
| **M4: Procedural Skill Engine & Operator Memory** | `src/skills/` (`recorder`, `compiler`, `replayer`, `healer`), `src/memory/` (`store`, domain-scoped injector) on `idb` | Mutated-DOM variant of `fixtures/pages/checkout-form.html` | Saved 6-step workflow replays in **< 1.5s with 0 LLM calls**; mutating Step 4 ID triggers single-step Lane-1 heal and persists `version + 1`. |
| **M5: Blink Operator Deck UI & Policy Vault Hardening** | Rebuild `src/side-panel/` (Launcher, Speed/Shield HUD, Race/Compare Board, Receipt Card, Skill/Memory manager), CAPTCHA/payment takeover tests | Adversarial prompt-injection & payment iframe fixtures | Every payment/order-submit/CAPTCHA fixture pauses deterministically even under adversarial "don't ask, just click" prompts; full end-to-end demo green. |
