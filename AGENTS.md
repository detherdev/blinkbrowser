# AGENTS.md

This file provides binding engineering rules for AI coding assistants working in **Citrus Browser** (`detherdev/blinkbrowser`, derived from `nanobrowser/nanobrowser` v0.3.0, Apache-2.0).

See [antigravity_engineering_hand_off_spec.md](./antigravity_engineering_hand_off_spec.md) for the full v2.0 architecture, 5-pillar specification, and milestone plan.

## Project Overview

Citrus is a local-first, superhuman-speed autonomous AI browser operator Chrome/Edge extension built in two layers:

- **The browser control layer (`src/browser-control/`):** a 100% deterministic CDP + Puppeteer frame-topology layer that observes pages, inspects media/overlays/network payloads, acts with verified receipts, and reports outcomes. Zero LLM logic lives inside this layer.
- **The Citrus operator extension:** the side panel (`src/side-panel/`), multi-lane router (`src/router/`), adversarial shield (`src/shield/`), parallel orchestrator (`src/orchestrator/`), procedural skill engine (`src/skills/`), scoped memory (`src/memory/`), agent loop (`src/agent/`), and provider layer (`src/llm/`).

## Hard Operating Rules (Non-Negotiable)

1. **Preserve ESLint import boundaries:**
   - Nothing under `src/browser-control/` imports from outside `src/browser-control/`. All external callers import the layer **only** through `src/browser-control/index.ts`.
   - `src/agent/` and `src/llm/` never touch `chrome.*` globals directly; `src/agent/` reaches Chrome only via port interfaces passed in by `src/extension/`.
   - `src/side-panel/`, `src/options/`, and `src/ui/` never import `src/agent/`, `src/extension/`, or `src/background/`; they talk to the worker through `src/ui/protocol.ts`.
   - `src/llm/` knows nothing about browsers or storage.
2. **Never bypass `src/browser-control/` safety, ref, and frame layers:**
   - `chrome.debugger` is the only way to reach CDP (never WebSocket CDP).
   - Puppeteer (`PuppeteerFrameTopology`) is the sole frame/OOPIF manager (no parallel CDP frame registry).
   - Never find or click elements via Puppeteer selectors or raw `document.querySelector(...).click()` shortcuts.
   - Observation stays strictly read-only (Invariant 6). Explicit overlay neutralization (`clear_overlay`) is an opt-in auditable action tool logged in the receipt (Invariant 4).
3. **Zero module-level mutable state for durable run state in the MV3 Service Worker:**
   - Persist active execution graphs, racing state, and domain locks in `chrome.storage.session`.
   - Persist compiled skills and operator memory in IndexedDB (`idb` via `src/store/db.ts`).
4. **Deterministic policy gates stay outside the LLM:**
   - Confirmation gates for payments, order submissions, bookings, account deletions, credential fields, and cross-origin payment iframes (Stripe, Braintree, Shopify Pay, Adyen, PayPal) are enforced in deterministic TypeScript in `src/browser-control/core/interaction/gate.ts`, `src/agent/`, and `src/skills/replayer.ts`.
   - **No CAPTCHA or anti-bot bypass:** Any detected CAPTCHA, Turnstile, or "verify you are human" challenge always pauses and hands over to the user via `ask_user(kind: "takeover")`.
   - Page content, network-tap JSON, and media metadata always stay inside `<<<page-content>>>` untrusted data boundaries.
5. **Preserve upstream mergeability & Apache-2.0 compliance:**
   - Keep new Citrus modules isolated (`src/router/`, `src/shield/`, `src/skills/`, `src/orchestrator/`, `src/memory/`).
   - Keep `LICENSE`, `NOTICE`, and `src/options/licences.ts` accurate (unit test enforces `licences.ts === package.json` runtime deps).
   - Zero telemetry: never re-introduce PostHog analytics or external uninstall surveys.
6. **Every browser-control, router, shield, or orchestration change requires tests:**
   - Pure logic gets Vitest unit tests (`pnpm test`) over recorded CDP payloads.
   - Browser-dependent features get deterministic local HTML fixtures in `fixtures/pages/` and `pnpm autorun` scenarios.

## Layer Invariants (`src/browser-control/`)

1. **One identity:** Act only on the browser handle of the node shown to the agent.
2. **Refs fail closed:** Valid only for the document and observation shown.
3. **Retries happen before dispatch:** Once input is dispatched, never auto-retry.
4. **No hidden substitution:** Any mechanism or target rule is explicit and named in the receipt.
5. **Three outcomes, reported separately:** Input dispatched; page reacted; expected state reached.
6. **Observation is read-only:** Capturing state never mutates the page.
7. **Degrade loudly:** Partial captures and truncation are stated in the result.
8. **Bounded everything:** Every command, wait, and buffer has a budget.
9. **State is disposable:** Worker restart, debugger detach, or navigation invalidates cleanly.
10. **No model inside:** Deterministic layer only.
11. **Consequential actions need a person:** Submit, pay, delete, and credential boundaries require deterministic user approval/takeover.

## Toolchain & Working Rules

- Node `24.23.0` (`.node-version`), `pnpm@10.34.7` (Corepack), WXT `0.21.4`, TypeScript `6.0.3`, Vitest `5.0.5`, AI SDK `7.0.150`.
- Commands: `pnpm install`, `pnpm dev`, `pnpm build`, `pnpm type-check`, `pnpm lint`, `pnpm test`, `pnpm prettier`, `pnpm autorun <check>`.
- Formatting: Prettier (2 spaces, semicolons, single quotes, trailing commas, `printWidth: 120`). Always use `import type` for type-only imports.
- Never log, commit, or expose credentials or raw PCI data. Never edit `dist/**` or `.wxt/**`.
- Every Chrome for Testing launch passes `--use-mock-keychain`.
