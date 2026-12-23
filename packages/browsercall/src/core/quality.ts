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
} satisfies Record<string, VideoLimit>;

export type QualityName = keyof typeof QUALITY;

/** How much to shrink the captured video. Never enlarges it. */
export function scaleFor(width: number, height: number, size: number): number {
  return Math.max(1, Math.min(width, height) / size);
}

/** Limits what one person is sent, without affecting anyone else. */
export async function limitVideo(
  connection: RTCPeerConnection,
  track: MediaStreamTrack,
  limit: VideoLimit,
): Promise<void> {
  const sender = connection.getSenders().find((item) => item.track === track);
  if (!sender) return;

  const { width = 0, height = 0 } = track.getSettings();
  const parameters = sender.getParameters();
  if (!parameters.encodings?.length) parameters.encodings = [{}];
  for (const encoding of parameters.encodings) {
    encoding.scaleResolutionDownBy = scaleFor(width, height, limit.size);
    encoding.maxFramerate = limit.framesPerSecond;
    encoding.maxBitrate = limit.bitsPerSecond;
  }
  await sender.setParameters(parameters);
}
