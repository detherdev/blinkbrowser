// Read-only `read_network_json` tool: returns recent JSON API responses captured by the tab's NetworkTap
// (skipping sensitive auth/payment URLs), avoiding DOM scrolling/scraping for structured data.
import type { ReadNetworkJsonArgs } from '../../protocol/schemas';
import type { ToolContext, ToolOutcome } from '../controller';

export interface NetworkJsonItem {
  url: string;
  status: number;
  contentLength: number;
  summary: string;
  body?: unknown;
}

export interface ReadNetworkJsonData {
  count: number;
  items: NetworkJsonItem[];
}

function summarizeValue(val: unknown): string {
  if (Array.isArray(val)) return `array(${val.length})`;
  if (val && typeof val === 'object') {
    const keys = Object.keys(val as Record<string, unknown>);
    return `object{${keys.slice(0, 8).join(', ')}${keys.length > 8 ? ', …' : ''}}`;
  }
  return typeof val;
}

export async function readNetworkJson(
  ctx: ToolContext,
  args: ReadNetworkJsonArgs,
): Promise<ToolOutcome<ReadNetworkJsonData>> {
  await ctx.attach();
  const tab = ctx.tab();
  const tap = tab.networkTap;
  const entries = tap?.jsonEntries() ?? [];
  const filter = args.urlContains?.toLowerCase();
  const limit = args.limit ?? 5;
  const matched = (filter ? entries.filter(e => e.url.toLowerCase().includes(filter)) : entries).slice(-limit);

  const items: NetworkJsonItem[] = [];
  for (const entry of matched) {
    const body = args.includeBodies ? await tap!.readJsonBody(entry) : null;
    items.push({
      url: entry.url,
      status: entry.status,
      contentLength: entry.contentLength,
      summary: body !== null ? summarizeValue(body) : `${entry.mimeType} (${entry.contentLength} B)`,
      ...(body !== null ? { body } : {}),
    });
  }

  const linesOut = items.length
    ? items.map(item => {
        const preview = item.body !== undefined ? `\n  ${JSON.stringify(item.body).slice(0, 1200)}` : '';
        return `[${item.status}] ${item.url} · ${item.summary}${preview}`;
      })
    : ['No matching JSON network responses captured on this tab yet.'];

  return {
    data: { count: items.length, items },
    lines: [`read_network_json · tab ${tab.tabId} · ${items.length} payload(s)`],
    pageText: linesOut.join('\n'),
  };
}
