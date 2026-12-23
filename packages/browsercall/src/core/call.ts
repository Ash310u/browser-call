import type { Settings } from "../types";
import {
  cameraProblem,
  openCamera,
  openScreen,
  silentMic,
  stop,
  type LocalMedia,
  type MediaProblem,
} from "./media";
import { cameraPlaces } from "./places";
import {
  cameraQuality,
  HEALTHY,
  limitVideo,
  nextHealth,
  QUALITY,
  screenLimit,
  type Health,
  type Quality,
} from "./quality";
import { compare, read, type ConnectionStats, type Reading } from "./stats";
import {
  openCall,
  type CallTransport,
  type Place,
  type RoomOptions,
  type StreamKind,
} from "./transport";

export type Person = {
  id: string;
  name: string;
  isHost: boolean;
  micOn: boolean;
  /** Lost the connection a moment ago and may come back. */
  reconnecting: boolean;
  mic: MediaStream | null;
  camera: MediaStream | null;
  screen: MediaStream | null;
  /** The camera quality we currently send to this person. */
  quality: Quality;
  stats: ConnectionStats | null;
};

export type ChatMessage = {
  id: number;
  name: string;
  text: string;
  mine: boolean;
  time: number;
};

export type CallProblem =
  | MediaProblem
  | "cameras-full"
  | "camera-taken-back"
  | "screen-taken"
  | "screen-failed"
  | "host-unreachable"
  | "connection-blocked"
  | "relay-failed";

export type EndReason = "left" | "ended-by-host" | "host-gone" | "removed";

export type CallState = {
  people: Person[];
  camera: MediaStream | null;
  screen: MediaStream | null;
  hasMic: boolean;
  micOn: boolean;
  messages: ChatMessage[];
  /** The host lost their connection. The call ends if they don't return in time. */
  hostAway: boolean;
  /** The latest problem to show the user, or null. */
  problem: CallProblem | null;
};

export const EMPTY_CALL: CallState = {
  people: [],
  camera: null,
  screen: null,
  hasMic: false,
  micOn: false,
  messages: [],
  hostAway: false,
  problem: null,
};

/** How long someone who lost their connection stays on screen. */
const RECONNECT_MS = 20_000;
const STATS_MS = 2000;

/** Everything about our connection to one person. */
type Link = {
  peerId: string;
  connection: RTCPeerConnection | null;
  /** What we send them now. */
  sent: Partial<Record<StreamKind, MediaStream>>;
  /** Changes to one connection must happen one after another. */
  queue: Promise<void>;
  health: Health;
  reading: Reading | null;
  limits: string;
  leaveTimer?: ReturnType<typeof setTimeout>;
};

export type Call = {
  toggleMic: () => void;
  toggleCamera: () => Promise<void>;
  toggleScreen: () => Promise<void>;
  sendMessage: (text: string) => void;
  dismissProblem: () => void;
  /** Host only. */
  admit: (userId: string) => void;
  turnOffCamera: (userId: string) => void;
  remove: (userId: string) => void;
  /** Leaves the call. If `end` is true and we are the host, it ends for everyone. */
  leave: (end: boolean) => Promise<void>;
};

export type CallOptions = {
  room: RoomOptions;
  settings: Settings;
  name: string;
  media: LocalMedia;
  /** Host only: people admitted before a reload. */
  members?: string[];
  onMembers?: (members: string[]) => void;
  onState: (state: CallState) => void;
  onEnd: (reason: EndReason) => void;
};

export async function startCall(options: CallOptions): Promise<Call> {
  const { settings, name, media, room } = options;
  const myId = room.identity.id;
  const { hostId } = room;
  const isHost = myId === hostId;

  let state: CallState = {
    ...EMPTY_CALL,
    camera: media.camera,
    hasMic: media.mic !== null,
    micOn: media.mic !== null,
    problem: media.problem,
  };
  const silence = media.mic ? null : silentMic();
  const micToSend = media.mic ?? silence!.stream;
  let started = false;
  let ended = false;
  // A guest's camera is only sent once the host has given it a place.
  let cameraAllowed = isHost;
  let busy = false;
  let hostTimer: ReturnType<typeof setTimeout> | undefined;
  let statsTimer: ReturnType<typeof setInterval> | undefined;
  let messageId = 0;

  const links = new Map<string, Link>();
  const incoming = new Map<string, Partial<Record<StreamKind, MediaStream>>>();

  // Host only.
  let members = options.members ?? [];
  let cameraUsers: string[] = [];
  let screenUser: string | null = null;

  const transport: CallTransport = await openCall(room, {
    onChange: () => refresh(),
    onStream,
    onAsk,
    onGiveBack: freePlace,
    onTakeBack(place) {
      if (place === "camera") {
        closeCamera();
        update({ problem: "camera-taken-back" });
      } else closeScreen();
    },
    onChat(userId, text) {
      const person = state.people.find((item) => item.id === userId);
      if (person && settings.chat) addMessage(person.name, text, false);
    },
    onBye(userId, end) {
      if (end) return finish("ended-by-host");
      // The host closing the page is not the end, since they may come back.
      if (userId !== hostId) drop(userId);
    },
    onError(code) {
      if (code === "banned") finish("removed");
      else if (code === "peer-connect-failed") update({ problem: "connection-blocked" });
      else if (code === "relay-failed") update({ problem: "relay-failed" });
    },
  });

  function update(change: Partial<CallState>) {
    if (ended) return;
    state = { ...state, ...change };
    options.onState(state);
  }

  function updatePerson(id: string, change: Partial<Person>) {
    update({
      people: state.people.map((person) => (person.id === id ? { ...person, ...change } : person)),
    });
  }

  // -------------------------------------------------------------- Who is here

  const isMember = (userId: string) =>
    userId === hostId || (isHost ? members : transport.members()).includes(userId);

  /** Brings the list of people in line with who is connected and admitted. */
  function refresh() {
    if (!started || ended) return;
    const online = new Map(
      transport
        .peers()
        .filter(({ userId }) => isMember(userId))
        .map(({ userId, peerId }) => [userId, peerId]),
    );

    let newcomer = false;
    for (const [userId, peerId] of online) {
      const link = links.get(userId);
      const connection = transport.connection(peerId);
      if (link?.peerId === peerId && link.connection === connection && !link.leaveTimer) continue;
      // New, or back after losing the connection: everything must be sent again.
      clearTimeout(link?.leaveTimer);
      links.set(userId, {
        peerId,
        connection,
        sent: {},
        queue: Promise.resolve(),
        health: HEALTHY,
        reading: null,
        limits: "",
      });
      newcomer = true;
      if (userId === hostId) void askAgain();
    }
    for (const [userId, link] of links) {
      if (online.has(userId)) continue;
      if (!isMember(userId)) drop(userId);
      else if (!link.leaveTimer) {
        incoming.delete(link.peerId);
        link.leaveTimer = setTimeout(() => drop(userId), RECONNECT_MS);
      }
    }

    const before = new Map(state.people.map((person) => [person.id, person]));
    const people = [...links].map(([id, link]): Person => {
      const profile = transport.profile(id);
      const old = before.get(id);
      return {
        id,
        name: profile?.name || old?.name || (id === hostId ? settings.hostName : "Guest"),
        isHost: id === hostId,
        micOn: profile?.micOn ?? false,
        reconnecting: !online.has(id),
        mic: null,
        camera: null,
        screen: null,
        ...(online.has(id) && incoming.get(link.peerId)),
        quality: old?.quality ?? "high",
        stats: online.has(id) ? (old?.stats ?? null) : null,
      };
    });
    const solved = newcomer && ["connection-blocked", "relay-failed"].includes(state.problem ?? "");
    update({ people, ...(solved && { problem: null }) });

    if (!isHost) watchHost(online.has(hostId));
    if (isHost) trimCameras();
    syncAll();
  }

  /** Forgets someone for good. */
  function drop(userId: string) {
    const link = links.get(userId);
    if (!link) return;
    clearTimeout(link.leaveTimer);
    links.delete(userId);
    incoming.delete(link.peerId);
    freePlace(userId, "camera");
    freePlace(userId, "screen");
    update({ people: state.people.filter((person) => person.id !== userId) });
    syncAll();
  }

  function watchHost(present: boolean) {
    if (present) {
      clearTimeout(hostTimer);
      hostTimer = undefined;
    } else {
      hostTimer ??= setTimeout(() => finish("host-gone"), settings.hostGraceSeconds * 1000);
    }
    // While first connecting, the host isn't away, just not here yet.
    const hostAway = !present && (links.has(hostId) || state.hostAway);
    if (hostAway !== state.hostAway) update({ hostAway });
  }

  // -------------------------------------------------------- Sending and quality

  const receivers = () => state.people.filter((person) => !person.reconnecting).length;

  function syncAll() {
    for (const id of links.keys()) sync(id);
  }

  /** Makes what we send to one person match what we want to send. */
  function sync(userId: string) {
    const link = links.get(userId);
    if (!link || ended) return;
    link.queue = link.queue.then(async () => {
      const current = () => !ended && links.get(userId) === link && !link.leaveTimer;
      const wanted: typeof link.sent = {
        mic: micToSend,
        camera: (cameraAllowed && state.camera) || undefined,
        screen: state.screen ?? undefined,
      };
      for (const kind of ["mic", "camera", "screen"] as const) {
        const [before, after] = [link.sent[kind], wanted[kind]];
        if (before === after || !current()) continue;
        if (before) transport.removeStream(before, link.peerId);
        link.sent[kind] = after;
        link.limits = "";
        if (after) {
          await transport.addStream(after, kind, link.peerId).catch(() => {
            // Usually they just left. If not, the next change tries again.
            if (link.sent[kind] === after) link.sent[kind] = undefined;
          });
        }
      }
      if (current()) await applyLimits(userId, link).catch(() => (link.limits = ""));
    });
  }

  async function applyLimits(userId: string, link: Link) {
    const someoneShares = !!state.screen || state.people.some((person) => person.screen);
    const quality = cameraQuality(receivers(), someoneShares, link.health.penalty);
    const screen = screenLimit(receivers());
    const limits = `${quality} ${screen.bitsPerSecond}`;
    if (limits === link.limits) return;

    const { connection } = link;
    if (!connection) return;
    const cameraTrack = link.sent.camera?.getVideoTracks()[0];
    const screenTrack = link.sent.screen?.getVideoTracks()[0];
    if (cameraTrack) await limitVideo(connection, cameraTrack, QUALITY[quality]);
    if (screenTrack) await limitVideo(connection, screenTrack, screen);
    link.limits = limits;
    updatePerson(userId, { quality });
  }

  async function measure() {
    await Promise.all(
      [...links].map(async ([userId, link]) => {
        const { connection } = link;
        if (!connection || link.leaveTimer) return;
        const reading = await read(connection).catch(() => null);
        if (!reading || ended || links.get(userId) !== link) return;
        const stats = compare(link.reading, reading);
        link.reading = reading;
        link.health = nextHealth(link.health, stats);
        updatePerson(userId, { stats });
        sync(userId);
      }),
    );
  }

  function onStream(peerId: string, kind: StreamKind, stream: MediaStream) {
    const streams = incoming.get(peerId) ?? {};
    incoming.set(peerId, { ...streams, [kind]: stream });
    stream.addEventListener("removetrack", () => {
      const latest = incoming.get(peerId);
      if (latest?.[kind] !== stream || stream.getTracks().length) return;
      incoming.set(peerId, { ...latest, [kind]: undefined });
      refresh();
    });
    refresh();
  }

  // --------------------------------------------- Camera and screen places (host)

  const guestCameraPlaces = () => cameraPlaces(links.size + 1, settings.maxCameras) - 1;

  function onAsk(userId: string, place: Place): boolean {
    if (!isHost || !isMember(userId)) return false;
    if (place === "screen") {
      if (!settings.screenShare || (screenUser && screenUser !== userId)) return false;
      screenUser = userId;
      return true;
    }
    if (cameraUsers.includes(userId)) return true;
    if (cameraUsers.length >= guestCameraPlaces()) return false;
    cameraUsers = [...cameraUsers, userId];
    return true;
  }

  function freePlace(userId: string, place: Place) {
    if (place === "camera") cameraUsers = cameraUsers.filter((id) => id !== userId);
    else if (screenUser === userId) screenUser = null;
  }

  function takePlace(userId: string, place: Place) {
    freePlace(userId, place);
    transport.takeBack(userId, place);
  }

  /** A growing room has fewer camera places. The newest cameras go first. */
  function trimCameras() {
    while (cameraUsers.length > Math.max(0, guestCameraPlaces())) {
      takePlace(cameraUsers.at(-1)!, "camera");
    }
  }

  async function requestPlace(place: Place): Promise<boolean> {
    if (isHost) return onAsk(myId, place);
    const allowed = await transport.ask(place).catch(() => null);
    if (allowed === null) update({ problem: "host-unreachable" });
    else if (!allowed) update({ problem: place === "camera" ? "cameras-full" : "screen-taken" });
    return allowed === true;
  }

  function returnPlace(place: Place) {
    if (isHost) freePlace(myId, place);
    else transport.giveBack(place);
  }

  /** The host arrived or came back, so tell them what we are using. */
  async function askAgain() {
    const link = links.get(hostId);
    for (const place of ["camera", "screen"] as const) {
      const stream = state[place];
      const relevant = () => !ended && state[place] === stream && links.get(hostId) === link;
      while (stream && relevant()) {
        // No answer is not a refusal. If the host is gone, we ask when they return.
        const allowed = await transport.ask(place).catch(() => null);
        if (!relevant()) break;
        if (allowed === null) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          continue;
        }
        if (allowed) {
          if (place === "camera") cameraAllowed = true;
          syncAll();
        } else {
          if (place === "camera") closeCamera();
          else closeScreen();
          update({ problem: place === "camera" ? "cameras-full" : "screen-taken" });
        }
        break;
      }
    }
  }

  function closeCamera() {
    const { camera } = state;
    if (!isHost) cameraAllowed = false;
    update({ camera: null });
    syncAll();
    stop(camera); // Also turns the camera light off.
  }

  function closeScreen() {
    const { screen } = state;
    update({ screen: null });
    syncAll();
    stop(screen);
  }

  // --------------------------------------------------------------------- Ending

  function finish(reason: EndReason) {
    if (ended) return;
    ended = true;
    clearInterval(statsTimer);
    clearTimeout(hostTimer);
    for (const link of links.values()) clearTimeout(link.leaveTimer);
    stop(micToSend);
    silence?.close();
    stop(state.camera);
    stop(state.screen);
    void transport.leave().catch(() => {});
    options.onEnd(reason);
  }

  function addMessage(from: string, text: string, mine: boolean) {
    const message = { id: ++messageId, name: from, text, mine, time: Date.now() };
    update({ messages: [...state.messages, message] });
  }

  /** Runs one camera or screen change at a time, so double clicks do nothing. */
  async function once(action: () => Promise<void>) {
    if (busy || ended) return;
    busy = true;
    try {
      await action();
    } finally {
      busy = false;
    }
  }

  if (isHost) transport.setMembers(members);
  transport.setProfile({ name, micOn: state.micOn });
  statsTimer = setInterval(measure, STATS_MS);
  started = true;
  update({});
  refresh();

  return {
    toggleMic() {
      if (!media.mic || ended) return;
      const micOn = !state.micOn;
      media.mic.getAudioTracks().forEach((track) => (track.enabled = micOn));
      update({ micOn });
      transport.setProfile({ name, micOn });
    },

    toggleCamera: () =>
      once(async () => {
        if (state.camera) {
          closeCamera();
          if (!isHost) returnPlace("camera");
          return;
        }
        if (!isHost && !(await requestPlace("camera"))) return;
        try {
          const camera = await openCamera();
          if (ended) return stop(camera);
          cameraAllowed = true;
          update({ camera, problem: null });
          syncAll();
        } catch (error) {
          if (!isHost) returnPlace("camera");
          update({ problem: cameraProblem(error) });
        }
      }),

    toggleScreen: () =>
      once(async () => {
        if (state.screen) {
          closeScreen();
          returnPlace("screen");
          return;
        }
        let screen: MediaStream;
        try {
          // Must come first: browsers only allow this right after a click.
          screen = await openScreen();
        } catch (error) {
          // Closing the browser's picker is not a problem.
          if ((error as Error).name !== "NotAllowedError") update({ problem: "screen-failed" });
          return;
        }
        if (!(await requestPlace("screen"))) {
          if (isHost) update({ problem: "screen-taken" });
          return stop(screen);
        }
        if (ended) return stop(screen);
        // The browser has its own "Stop sharing" button.
        screen.getVideoTracks()[0]?.addEventListener("ended", () => {
          if (state.screen !== screen) return;
          closeScreen();
          returnPlace("screen");
        });
        update({ screen, problem: null });
        syncAll();
      }),

    sendMessage(text) {
      const message = text.trim().slice(0, 4000);
      if (!message || !settings.chat || ended) return;
      addMessage(name, message, true);
      transport.chat(message, state.people.map((person) => person.id));
    },

    dismissProblem: () => update({ problem: null }),

    admit(userId) {
      if (!isHost || members.includes(userId)) return;
      members = [...members, userId];
      transport.setMembers(members);
      options.onMembers?.(members);
      refresh();
    },

    turnOffCamera(userId) {
      if (isHost) takePlace(userId, "camera");
    },

    remove(userId) {
      if (!isHost) return;
      members = members.filter((id) => id !== userId);
      transport.setMembers(members);
      options.onMembers?.(members);
      void transport.ban(userId).catch(() => {});
      drop(userId);
    },

    async leave(end) {
      if (ended) return;
      if (end || !isHost) {
        const giveUp = new Promise((resolve) => setTimeout(resolve, 500));
        await Promise.race([transport.bye(end && isHost), giveUp]);
      }
      finish("left");
    },
  };
}
