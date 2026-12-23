import { cameraProblem, openCamera, openMedia, stop } from "./media";
import { limitVideo, QUALITY, type QualityName } from "./quality";
import type { RoomKey } from "./room-link";
import { compare, read, type ConnectionStats, type Reading } from "./stats";
import { connect, type StreamKind, type Transport, type TurnServer } from "./transport";

export type CallStatus = "starting" | "waiting" | "connected" | "ended";

export type Person = {
  id: string;
  mic: MediaStream | null;
  camera: MediaStream | null;
  /** The quality we send to this person. */
  quality: QualityName;
  stats: ConnectionStats | null;
};

export type CallState = {
  status: CallStatus;
  people: Person[];
  camera: MediaStream | null;
  hasMic: boolean;
  micOn: boolean;
  /** The latest problem to show the user, or null. */
  problem: string | null;
};

export type CallOptions = RoomKey & {
  turn?: TurnServer[];
  /** Replaces the public relays that introduce browsers to each other. */
  relayUrls?: string[];
  statsIntervalMs?: number;
};

export type Call = {
  getState: () => CallState;
  subscribe: (listener: () => void) => () => void;
  toggleMic: () => void;
  toggleCamera: () => Promise<void>;
  setQuality: (personId: string, quality: QualityName) => Promise<void>;
  leave: () => Promise<void>;
};

const PROBLEMS: Record<string, string> = {
  "peer-connect-failed":
    "Someone tried to join, but the direct connection was blocked. If either of you uses a VPN, turn it off and join again.",
  "relay-failed": "Could not reach the service that connects callers. Check your internet.",
  "decrypt-failed": "Someone tried to join with a broken link.",
};

/** Opens the camera and microphone, then joins the room. */
export function createCall(options: CallOptions): Call {
  let state: CallState = {
    status: "starting",
    people: [],
    camera: null,
    hasMic: false,
    micOn: false,
    problem: null,
  };
  let mic: MediaStream | null = null;
  let transport: Transport | null = null;
  let cameraBusy = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const readings = new Map<string, Reading>();
  const listeners = new Set<() => void>();

  const ended = () => state.status === "ended";

  function update(change: Partial<CallState>) {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  function updatePerson(id: string, change: Partial<Person>) {
    update({
      people: state.people.map((person) => (person.id === id ? { ...person, ...change } : person)),
    });
  }

  async function send(stream: MediaStream, kind: StreamKind, peerId: string) {
    try {
      await transport?.addStream(stream, kind, peerId);
      if (kind === "camera") await applyQuality(peerId);
    } catch {
      // The person left, or the camera was switched off, while this was running.
      if (!ended() && state.people.some((person) => person.id === peerId)) {
        update({ problem: `Could not send your ${kind === "mic" ? "microphone" : "camera"}.` });
      }
    }
  }

  async function applyQuality(peerId: string) {
    const connection = transport?.connection(peerId);
    const track = state.camera?.getVideoTracks()[0];
    const person = state.people.find((item) => item.id === peerId);
    if (connection && track && person) await limitVideo(connection, track, QUALITY[person.quality]);
  }

  function onJoin(id: string) {
    const person: Person = { id, mic: null, camera: null, quality: "high", stats: null };
    update({ status: "connected", people: [...state.people, person] });
    if (state.problem && Object.values(PROBLEMS).includes(state.problem)) update({ problem: null });
    if (mic) void send(mic, "mic", id);
    if (state.camera) void send(state.camera, "camera", id);
  }

  function onLeave(id: string) {
    readings.delete(id);
    const people = state.people.filter((person) => person.id !== id);
    update({ people, status: people.length ? "connected" : "waiting" });
  }

  function onStream(id: string, kind: StreamKind, stream: MediaStream) {
    updatePerson(id, { [kind]: stream });
    stream.addEventListener("removetrack", () => {
      const person = state.people.find((item) => item.id === id);
      if (person?.[kind] === stream && !stream.getTracks().length) {
        updatePerson(id, { [kind]: null });
      }
    });
  }

  async function updateStats() {
    await Promise.all(
      state.people.map(async ({ id }) => {
        const connection = transport?.connection(id);
        if (!connection) return;
        const current = await read(connection).catch(() => null);
        if (!current || ended()) return;
        const stats = compare(readings.get(id) ?? null, current);
        readings.set(id, current);
        updatePerson(id, { stats });
      }),
    );
  }

  async function start() {
    const media = await openMedia();
    if (ended()) {
      stop(media.mic);
      stop(media.camera);
      return;
    }
    mic = media.mic;
    update({
      status: "waiting",
      camera: media.camera,
      hasMic: mic !== null,
      micOn: mic !== null,
      problem: media.problem,
    });
    transport = connect(options, {
      onJoin: (id) => ended() || onJoin(id),
      onLeave: (id) => ended() || onLeave(id),
      onStream: (id, kind, stream) => ended() || onStream(id, kind, stream),
      onError: (code) => {
        const problem = PROBLEMS[code];
        if (problem && !ended()) update({ problem });
      },
    });
    timer = setInterval(updateStats, options.statsIntervalMs ?? 2000);
  }

  start().catch(() => {
    if (!ended()) update({ problem: "The call could not start. Reload this page to try again." });
  });

  return {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    toggleMic() {
      if (!mic || ended()) return;
      const micOn = !state.micOn;
      mic.getAudioTracks().forEach((track) => (track.enabled = micOn));
      update({ micOn });
    },

    async toggleCamera() {
      if (cameraBusy || !transport || ended()) return;
      if (state.camera) {
        const camera = state.camera;
        update({ camera: null });
        transport.removeStream(camera);
        stop(camera); // Also turns the camera light off.
        return;
      }
      cameraBusy = true;
      try {
        const camera = await openCamera();
        if (ended()) return stop(camera);
        update({ camera, problem: null });
        await Promise.all(state.people.map((person) => send(camera, "camera", person.id)));
      } catch (error) {
        if (!ended()) update({ problem: cameraProblem(error) });
      } finally {
        cameraBusy = false;
      }
    },

    async setQuality(personId, quality) {
      updatePerson(personId, { quality });
      await applyQuality(personId);
    },

    async leave() {
      if (ended()) return;
      const camera = state.camera;
      update({ status: "ended", people: [], camera: null, micOn: false });
      clearInterval(timer);
      stop(mic);
      stop(camera);
      await transport?.leave();
    },
  };
}
