import type { ConnectionStats } from "./stats";

export type VideoLimit = {
  /** Length of the shorter side in pixels, so portrait phones work too. */
  size: number;
  framesPerSecond: number;
  bitsPerSecond: number;
};

/** Starting values. Step 5 of the plan replaces them with measured ones. */
export const QUALITY = {
  high: { size: 720, framesPerSecond: 30, bitsPerSecond: 1_500_000 },
  medium: { size: 480, framesPerSecond: 30, bitsPerSecond: 800_000 },
  low: { size: 360, framesPerSecond: 24, bitsPerSecond: 500_000 },
  minimal: { size: 360, framesPerSecond: 15, bitsPerSecond: 300_000 },
  paused: null,
} satisfies Record<string, VideoLimit | null>;

export type Quality = keyof typeof QUALITY;

const LEVELS = Object.keys(QUALITY) as Quality[];

/** Every extra person costs one more copy of our video, so each copy shrinks. */
function baseQuality(receivers: number, someoneSharesScreen: boolean): Quality {
  if (someoneSharesScreen || receivers > 5) return "minimal";
  if (receivers <= 2) return "high";
  return receivers === 3 ? "medium" : "low";
}

/** `penalty` is how many steps to drop for a weak connection. */
export function cameraQuality(
  receivers: number,
  someoneSharesScreen: boolean,
  penalty: number,
): Quality {
  const base = LEVELS.indexOf(baseQuality(receivers, someoneSharesScreen));
  return LEVELS[Math.min(base + penalty, LEVELS.length - 1)]!;
}

/** Text must stay readable, so screens keep their size and lose frames instead. */
export function screenLimit(receivers: number): VideoLimit {
  if (receivers <= 2) return { size: 1080, framesPerSecond: 15, bitsPerSecond: 2_000_000 };
  if (receivers <= 4) return { size: 1080, framesPerSecond: 10, bitsPerSecond: 1_200_000 };
  return { size: 720, framesPerSecond: 8, bitsPerSecond: 700_000 };
}

export type Health = { penalty: number; bad: number; good: number };
export const HEALTHY: Health = { penalty: 0, bad: 0, good: 0 };

const BAD_READINGS = 3;
const GOOD_READINGS = 10;

/** Drops quality quickly on a weak connection and restores it slowly. */
export function nextHealth(health: Health, stats: ConnectionStats): Health {
  const weak =
    (stats.sendLossPercent ?? 0) > 10 ||
    (stats.sending !== null && (stats.availableKbps ?? Infinity) < 100);

  const bad = weak ? health.bad + 1 : 0;
  const good = weak ? 0 : health.good + 1;
  if (bad >= BAD_READINGS) {
    return { penalty: Math.min(health.penalty + 1, LEVELS.length - 1), bad: 0, good: 0 };
  }
  if (good >= GOOD_READINGS) return { penalty: Math.max(health.penalty - 1, 0), bad: 0, good: 0 };
  return { penalty: health.penalty, bad, good };
}

/** How much to shrink the captured video. Never enlarges it. */
export function scaleFor(width: number, height: number, size: number): number {
  return Math.max(1, Math.min(width, height) / size);
}

/** Limits what one person is sent, without affecting anyone else. null pauses it. */
export async function limitVideo(
  connection: RTCPeerConnection,
  track: MediaStreamTrack,
  limit: VideoLimit | null,
): Promise<void> {
  const sender = connection.getSenders().find((item) => item.track === track);
  if (!sender) return;

  const { width = 0, height = 0 } = track.getSettings();
  const parameters = sender.getParameters();
  if (!parameters.encodings?.length) parameters.encodings = [{}];
  for (const encoding of parameters.encodings) {
    encoding.active = limit !== null;
    if (!limit) continue;
    encoding.scaleResolutionDownBy = scaleFor(width, height, limit.size);
    encoding.maxFramerate = limit.framesPerSecond;
    encoding.maxBitrate = limit.bitsPerSecond;
  }
  await sender.setParameters(parameters);
}
