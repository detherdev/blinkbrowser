// Agent-level parallel execution tools: First-Winner Candidate Racing and Multi-Tab Parallel Comparison.
import type { AgentTool } from './tools';

export const RACE_CANDIDATES_TOOL: AgentTool = {
  name: 'race_candidates',
  source: 'agent',
  group: 'acting',
  description:
    'Race 2-6 URLs concurrently in Ad-Shielded tabs; promote first live stream/page winner and close losers.',
  parameters: {
    type: 'object',
    properties: {
      urls: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 6 },
      objective: { type: 'string' },
      mode: { type: 'string', enum: ['media', 'page'] },
      maxConcurrency: { type: 'integer', minimum: 2, maximum: 4 },
    },
    required: ['urls', 'objective'],
    additionalProperties: false,
  },
};

export const COMPARE_PAGES_TOOL: AgentTool = {
  name: 'compare_pages',
  source: 'agent',
  group: 'reading',
  description: 'Inspect 2-6 URLs in parallel tabs and stream structured comparison rows (title, price, excerpt).',
  parameters: {
    type: 'object',
    properties: {
      urls: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 6 },
      objective: { type: 'string' },
      maxConcurrency: { type: 'integer', minimum: 2, maximum: 4 },
    },
    required: ['urls', 'objective'],
    additionalProperties: false,
  },
};

export const PARALLEL_AGENT_TOOLS: AgentTool[] = [RACE_CANDIDATES_TOOL, COMPARE_PAGES_TOOL];
