// Deterministic HTML5 <video> & HLS/DASH stream verifier.
// Distinguishes live playing video from pre-roll ads, paused players, fake thumbnails, and 404 dead mirrors.
import type { MediaTapEntry } from './network-tap';

export type MediaVerdict =
  'live_playing' | 'vod_playing' | 'ad_playing' | 'paused_ready' | 'buffering' | 'dead_or_decoy';

export interface RawVideoSnapshot {
  index: number;
  rect: { x: number; y: number; width: number; height: number };
  readyState: number;
  paused: boolean;
  muted: boolean;
  ended: boolean;
  currentTime: number;
  duration: number | null;
  videoWidth: number;
  videoHeight: number;
  totalVideoFrames: number;
  droppedVideoFrames: number;
  adSignals: string[];
  src: string;
}

export interface MediaCandidate {
  frameId: string;
  frameUrl: string;
  index: number;
  rect: { x: number; y: number; width: number; height: number };
  readyState: number;
  paused: boolean;
  muted: boolean;
  ended: boolean;
  currentTime: number;
  duration: number | null;
  videoWidth: number;
  videoHeight: number;
  framesDecodedStart: number;
  framesDecodedEnd: number;
  isAdvancing: boolean;
  likelyAd: boolean;
  adSignals: string[];
  verdict: MediaVerdict;
}

const VERDICT_RANK: Record<MediaVerdict, number> = {
  live_playing: 6,
  vod_playing: 5,
  paused_ready: 4,
  buffering: 3,
  ad_playing: 2,
  dead_or_decoy: 1,
};

/**
 * Scores a `<video>` element across two probe samples (typically 350 ms apart) combined with network stream telemetry.
 */
export function scoreMediaCandidate(
  frameId: string,
  frameUrl: string,
  first: RawVideoSnapshot,
  second: RawVideoSnapshot | null,
  networkStreams: readonly MediaTapEntry[] = [],
): MediaCandidate {
  const end = second ?? first;
  const framesDelta = Math.max(0, end.totalVideoFrames - first.totalVideoFrames);
  const timeDelta = Math.max(0, end.currentTime - first.currentTime);
  const isAdvancing = framesDelta > 0 || timeDelta > 0.08;

  const adSignals = [...end.adSignals];
  const isFiniteShort =
    end.duration !== null && Number.isFinite(end.duration) && end.duration > 0 && end.duration <= 95;
  if (isFiniteShort) adSignals.push(`short duration (${Math.round(end.duration!)}s)`);

  const recentStreams = networkStreams.filter(s => s.status >= 200 && s.status < 400);
  const latestStream = recentStreams[recentStreams.length - 1];
  if (latestStream?.likelyAd && !recentStreams.some(s => !s.likelyAd && (s.kind === 'hls' || s.kind === 'dash'))) {
    adSignals.push('ad-origin media manifest');
  }

  const likelyAd = adSignals.length > 0;
  const hasRealDimensions = end.videoWidth >= 160 && end.videoHeight >= 90;
  const hasBox = end.rect.width >= 160 && end.rect.height >= 90;

  let verdict: MediaVerdict;
  if (likelyAd && isAdvancing) {
    verdict = 'ad_playing';
  } else if (!end.paused && !end.ended && end.readyState >= 2 && isAdvancing && hasRealDimensions && hasBox) {
    const isLiveOrLong = end.duration === null || !Number.isFinite(end.duration) || end.duration > 600;
    verdict = isLiveOrLong ? 'live_playing' : 'vod_playing';
  } else if (end.paused && end.readyState >= 2 && hasRealDimensions && hasBox) {
    verdict = 'paused_ready';
  } else if (!end.paused && !end.ended && hasBox && (end.readyState >= 1 || recentStreams.some(s => !s.likelyAd))) {
    verdict = 'buffering';
  } else {
    verdict = 'dead_or_decoy';
  }

  return {
    frameId,
    frameUrl,
    index: end.index,
    rect: end.rect,
    readyState: end.readyState,
    paused: end.paused,
    muted: end.muted,
    ended: end.ended,
    currentTime: Number(end.currentTime.toFixed(2)),
    duration: end.duration !== null && Number.isFinite(end.duration) ? Number(end.duration.toFixed(2)) : null,
    videoWidth: end.videoWidth,
    videoHeight: end.videoHeight,
    framesDecodedStart: first.totalVideoFrames,
    framesDecodedEnd: end.totalVideoFrames,
    isAdvancing,
    likelyAd,
    adSignals,
    verdict,
  };
}

/** Picks the strongest verdict across all discovered `<video>` candidates on the tab. */
export function bestMediaVerdict(candidates: readonly MediaCandidate[]): MediaVerdict | 'none' {
  if (!candidates.length) return 'none';
  let best = candidates[0].verdict;
  for (const c of candidates) {
    if (VERDICT_RANK[c.verdict] > VERDICT_RANK[best]) best = c.verdict;
  }
  return best;
}
