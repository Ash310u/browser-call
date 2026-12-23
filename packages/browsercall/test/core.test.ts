import { describe, expect, it } from "vitest";
import { cameraPlaces } from "../src/core/places";
import { cameraQuality, HEALTHY, nextHealth, scaleFor } from "../src/core/quality";
import { compare, type Reading } from "../src/core/stats";

const reading = (...entries: Record<string, unknown>[]): Reading =>
  new Map(entries.map((entry) => [entry.id as string, entry]));

describe("camera places", () => {
  it("shrink as the room grows, and follow the site's own limit", () => {
    expect([2, 6, 7, 8, 9, 10, 11, 40].map((people) => cameraPlaces(people, 5))).toEqual([5, 5, 4, 4, 3, 3, 2, 2]);
    expect(cameraPlaces(9, 8)).toBe(8);
    expect(cameraPlaces(30, 1)).toBe(1);
  });
});

describe("camera quality", () => {
  it("drops as people join or someone shares a screen", () => {
    expect([1, 2, 3, 4, 5, 6].map((count) => cameraQuality(count, false, 0))).toEqual(
      ["high", "high", "medium", "low", "low", "minimal"]);
    expect(cameraQuality(1, true, 0)).toBe("minimal");
  });

  it("drops further on a weak connection, and pauses at worst", () => {
    expect(cameraQuality(1, false, 1)).toBe("medium");
    expect(cameraQuality(6, false, 3)).toBe("paused");
  });

  it("reacts to repeated loss, not one bad moment, and recovers slowly", () => {
    const stats = compare(null, reading());
    const bad = { ...stats, sendLossPercent: 30 };
    const good = { ...stats, sendLossPercent: 0 };
    const after = (start: typeof HEALTHY, ...list: (typeof stats)[]) => list.reduce(nextHealth, start);
    expect(after(HEALTHY, bad, bad, good, bad, bad).penalty).toBe(0);
    const weak = after(HEALTHY, bad, bad, bad);
    expect(weak.penalty).toBe(1);
    expect(after(weak, ...Array(9).fill(good)).penalty).toBe(1);
    expect(after(weak, ...Array(10).fill(good)).penalty).toBe(0);
    expect(after(HEALTHY, ...Array(60).fill(bad)).penalty).toBe(4);
  });
});

describe("video scale", () => {
  it("uses the shorter side and never enlarges", () => {
    expect(scaleFor(1280, 720, 360)).toBe(2);
    expect(scaleFor(720, 1280, 360)).toBe(2);
    expect(scaleFor(640, 360, 720)).toBe(1);
    expect(scaleFor(0, 0, 360)).toBe(1);
  });
});

describe("connection stats", () => {
  const video = (timestamp: number, bytesSent: number, id = "v") => ({
    id, type: "outbound-rtp", kind: "video", timestamp, bytesSent,
    frameWidth: 640, frameHeight: 360, framesPerSecond: 24,
  });
  const audio = (packetsReceived: number, packetsLost: number) => ({
    id: "a", type: "inbound-rtp", kind: "audio", timestamp: 0, packetsReceived, packetsLost,
  });

  it("works out the data rate between readings", () => {
    const stats = compare(reading(video(1000, 0)), reading(video(3000, 125_000)));
    expect(stats.sending).toEqual({
      width: 640, height: 360, framesPerSecond: 24, kilobitsPerSecond: 500,
    });
  });

  it("ignores a camera that was switched off", () => {
    const stats = compare(
      reading(video(1000, 900, "old"), video(1000, 0, "new")),
      reading(video(2000, 900, "old"), video(2000, 1000, "new")),
    );
    expect(stats.sending?.kilobitsPerSecond).toBe(8);
  });

  it("reports recent audio loss only", () => {
    expect(compare(reading(audio(100, 50)), reading(audio(190, 60))).audioLossPercent).toBe(10);
    expect(compare(reading(audio(100, 5)), reading(audio(200, 4))).audioLossPercent).toBe(0);
    expect(compare(null, reading(audio(100, 5))).audioLossPercent).toBeNull();
  });

  it("reports loss on what we send, ignoring old reports", () => {
    const remote = (timestamp: number) => ({ id: "r", type: "remote-inbound-rtp", timestamp, fractionLost: 0.25 });
    expect(compare(reading(remote(1)), reading(remote(2))).sendLossPercent).toBe(25);
    expect(compare(reading(remote(2)), reading(remote(2))).sendLossPercent).toBeNull();
  });

  it("detects a relayed call from either side", () => {
    const route = (local: string, remote: string) =>
      compare(null, reading(
        { id: "t", type: "transport", selectedCandidatePairId: "p" },
        { id: "p", type: "candidate-pair", localCandidateId: "l", remoteCandidateId: "r" },
        { id: "l", type: "local-candidate", candidateType: local },
        { id: "r", type: "remote-candidate", candidateType: remote },
      )).route;
    expect(route("host", "srflx")).toBe("direct");
    expect(route("host", "relay")).toBe("relayed");
    expect(compare(null, reading()).route).toBe("unknown");
  });
});
