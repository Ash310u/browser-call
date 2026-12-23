import { describe, expect, it } from "vitest";
import { scaleFor } from "../src/core/quality";
import { createRoomLink, parseRoomLink } from "../src/core/room-link";
import { compare, type Reading } from "../src/core/stats";

const reading = (...entries: Record<string, unknown>[]): Reading =>
  new Map(entries.map((entry) => [entry.id as string, entry]));

describe("room links", () => {
  it("round-trips and is different every time", () => {
    const link = createRoomLink("https://example.com/call");
    const key = parseRoomLink(new URL(link).hash);
    expect(link).toBe(`https://example.com/call#${key!.room}.${key!.password}`);
    expect(createRoomLink("https://example.com/call")).not.toBe(link);
  });

  it("rejects incomplete links", () => {
    for (const hash of ["", "#", "#room", "#room.short"]) expect(parseRoomLink(hash)).toBeNull();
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
