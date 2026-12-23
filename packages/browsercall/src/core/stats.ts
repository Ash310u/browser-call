export type VideoStats = {
  width: number;
  height: number;
  framesPerSecond: number;
  kilobitsPerSecond: number;
};

export type ConnectionStats = {
  route: "direct" | "relayed" | "unknown";
  roundTripMs: number | null;
  sending: VideoStats | null;
  receiving: VideoStats | null;
  /** Share of audio packets lost since the previous reading, 0 to 100. */
  audioLossPercent: number | null;
  /** Share of what we send that the other side reports lost, 0 to 100. */
  sendLossPercent: number | null;
  /** The browser's estimate of how much we can send. Not known in Firefox. */
  availableKbps: number | null;
};

// getStats() entries vary by type and browser, so fields are read loosely.
type Entry = Record<string, any>;
export type Reading = Map<string, Entry>;

export async function read(connection: RTCPeerConnection): Promise<Reading> {
  const reading: Reading = new Map();
  (await connection.getStats()).forEach((entry: Entry, id: string) => reading.set(id, entry));
  return reading;
}

/** Turns two readings into rates. Browsers only report running totals. */
export function compare(previous: Reading | null, current: Reading): ConnectionStats {
  const entries = [...current.values()];
  const pair = activePair(entries, current);

  return {
    route: routeOf(pair, current),
    roundTripMs:
      typeof pair?.currentRoundTripTime === "number"
        ? Math.round(pair.currentRoundTripTime * 1000)
        : null,
    sending: video(entries, "outbound-rtp", "bytesSent", previous),
    receiving: video(entries, "inbound-rtp", "bytesReceived", previous),
    audioLossPercent: audioLoss(entries, previous),
    sendLossPercent: sendLoss(entries, previous),
    availableKbps:
      typeof pair?.availableOutgoingBitrate === "number"
        ? Math.round(pair.availableOutgoingBitrate / 1000)
        : null,
  };
}

function activePair(entries: Entry[], current: Reading): Entry | undefined {
  const transport = entries.find((entry) => entry.type === "transport");
  return (
    current.get(transport?.selectedCandidatePairId) ??
    // Firefox has no selectedCandidatePairId.
    entries.find((entry) => entry.type === "candidate-pair" && entry.selected) ??
    entries.find(
      (entry) =>
        entry.type === "candidate-pair" && entry.nominated && entry.state === "succeeded",
    )
  );
}

function routeOf(pair: Entry | undefined, current: Reading): ConnectionStats["route"] {
  const local = current.get(pair?.localCandidateId)?.candidateType;
  const remote = current.get(pair?.remoteCandidateId)?.candidateType;
  if (!local && !remote) return "unknown";
  return local === "relay" || remote === "relay" ? "relayed" : "direct";
}

function video(
  entries: Entry[],
  type: string,
  bytes: string,
  previous: Reading | null,
): VideoStats | null {
  // A camera that was switched off leaves an old entry behind, so only entries
  // that moved since the last reading count.
  for (const entry of entries) {
    if (entry.type !== type || entry.kind !== "video" || !entry.frameWidth) continue;
    const before = previous?.get(entry.id);
    const sent = entry[bytes] - (before?.[bytes] ?? 0);
    const elapsed = before ? entry.timestamp - before.timestamp : 0;
    if (elapsed <= 0 || sent <= 0) continue;
    return {
      width: entry.frameWidth,
      height: entry.frameHeight,
      framesPerSecond: Math.round(entry.framesPerSecond ?? 0),
      kilobitsPerSecond: Math.round((sent * 8) / elapsed),
    };
  }
  return null;
}

function audioLoss(entries: Entry[], previous: Reading | null): number | null {
  for (const entry of entries) {
    if (entry.type !== "inbound-rtp" || entry.kind !== "audio") continue;
    const before = previous?.get(entry.id);
    if (!before) continue;
    // packetsLost can go down when a late packet arrives after all.
    const lost = Math.max(0, entry.packetsLost - before.packetsLost);
    const received = entry.packetsReceived - before.packetsReceived;
    if (lost + received <= 0) continue;
    return Math.round((lost / (lost + received)) * 1000) / 10;
  }
  return null;
}

function sendLoss(entries: Entry[], previous: Reading | null): number | null {
  const losses = entries
    .filter(
      (entry) =>
        entry.type === "remote-inbound-rtp" &&
        typeof entry.fractionLost === "number" &&
        // A paused video keeps its last report forever, so old ones are skipped.
        entry.timestamp > (previous?.get(entry.id)?.timestamp ?? Infinity),
    )
    .map((entry) => entry.fractionLost * 100);
  return losses.length ? Math.round(Math.max(...losses) * 10) / 10 : null;
}
