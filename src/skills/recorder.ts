// Passive Execution Trace Recorder: captures clean semantic traces during agentic runs,
// pruning failed calls, ineffective clicks, and quarantined pop-under noise.
import type { RecordedTrace, RecordedTraceStep } from './types';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export class TraceRecorder {
  readonly #trace: RecordedTrace;

  constructor(runId: string, intent: string, startUrl: string) {
    this.#trace = {
      runId,
      intent: intent.trim(),
      startUrl,
      domain: hostOf(startUrl),
      steps: [],
      startedAt: Date.now(),
    };
  }

  /** Records one executed tool step, discarding failed or no-effect dead ends automatically. */
  record(step: RecordedTraceStep): boolean {
    if (!step.ok) return false;
    if (step.tool === 'click' && step.effectVerdict === 'none') return false;
    if (!this.#trace.domain && step.url) {
      this.#trace.domain = hostOf(step.url);
    }
    this.#trace.steps.push(structuredClone(step));
    return true;
  }

  /** Returns the finalized trace snapshot ready for skill compilation. */
  finish(): RecordedTrace {
    this.#trace.finishedAt = Date.now();
    return structuredClone(this.#trace);
  }

  get stepCount(): number {
    return this.#trace.steps.length;
  }
}
