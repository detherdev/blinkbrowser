// Read-only `inspect_media` tool: deterministically verifies active `<video>` playback and HLS/DASH stream health
// across the main frame and all nested/cross-origin iframes.
import type { InspectMediaArgs } from '../../protocol/schemas';
import type { ToolContext, ToolOutcome } from '../controller';
import { bestMediaVerdict, scoreMediaCandidate } from '../perception/media-probe';
import type { MediaCandidate, MediaVerdict, RawVideoSnapshot } from '../perception/media-probe';
import type { MediaTapEntry } from '../perception/network-tap';

export interface InspectMediaData {
  bestVerdict: MediaVerdict | 'none';
  candidates: MediaCandidate[];
  activeStreams: MediaTapEntry[];
  deadStreams: MediaTapEntry[];
  sampleMs: number;
}

const DEFAULT_SAMPLE_MS = 350;

export async function inspectMedia(ctx: ToolContext, args: InspectMediaArgs): Promise<ToolOutcome<InspectMediaData>> {
  const attachment = await ctx.attach();
  const tab = ctx.tab();
  const probe = tab.probe!;
  const frames = await attachment.topology.frames();
  const sampleMs = args.sampleMs ?? DEFAULT_SAMPLE_MS;

  const readAll = async (): Promise<Map<string, { url: string; videos: RawVideoSnapshot[] }>> => {
    const out = new Map<string, { url: string; videos: RawVideoSnapshot[] }>();
    await Promise.all(
      frames.map(async frame => {
        try {
          const videos = await probe.callGlobal<RawVideoSnapshot[]>(frame, 'mediaSummary');
          if (videos?.length) out.set(frame.frameId, { url: frame.url, videos });
        } catch {
          // Frame may be detached or restricted; ignore and inspect remaining frames.
        }
      }),
    );
    return out;
  };

  const first = await readAll();
  if (sampleMs > 0 && first.size > 0) {
    await new Promise(resolve => setTimeout(resolve, sampleMs));
  }
  const second = sampleMs > 0 && first.size > 0 ? await readAll() : first;

  const streams = tab.networkTap?.mediaStreams() ?? [];
  const activeStreams = streams.filter(s => s.status >= 200 && s.status < 400);
  const deadStreams = streams.filter(s => s.status >= 400);

  const candidates: MediaCandidate[] = [];
  for (const [frameId, entry] of first) {
    const secondVideos = second.get(frameId)?.videos ?? [];
    for (const v1 of entry.videos) {
      const v2 = secondVideos.find(v => v.index === v1.index) ?? null;
      candidates.push(scoreMediaCandidate(frameId, entry.url, v1, v2, streams));
    }
  }

  const bestVerdict = bestMediaVerdict(candidates);
  const summaryLines: string[] = [
    `media verdict: ${bestVerdict} · ${candidates.length} video element(s) · ${activeStreams.length} active stream(s) · ${deadStreams.length} dead stream(s)`,
  ];
  for (const c of candidates) {
    summaryLines.push(
      `  video[${c.index}] ${c.verdict} · ${c.videoWidth}x${c.videoHeight} · ready=${c.readyState} · paused=${c.paused} · muted=${c.muted} · frames=${c.framesDecodedStart}->${c.framesDecodedEnd} · t=${c.currentTime}s${c.likelyAd ? ` · AD(${c.adSignals.join(', ')})` : ''}`,
    );
  }
  for (const s of deadStreams.slice(-5)) {
    summaryLines.push(`  dead stream [${s.status}] ${s.kind}: ${s.url}`);
  }

  return {
    data: { bestVerdict, candidates, activeStreams, deadStreams, sampleMs },
    lines: [`inspect_media · tab ${tab.tabId} · ${bestVerdict} · ${candidates.length} video(s)`],
    pageText: summaryLines.join('\n'),
  };
}
