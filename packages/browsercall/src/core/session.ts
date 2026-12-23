import type { AcceptResponse, ApiErrorCode, Credentials, Settings } from "../types";
import { errorCode, post } from "./api";
import { EMPTY_CALL, startCall, type Call, type CallState, type EndReason } from "./call";
import { openMedia, stop, type LocalMedia } from "./media";
import { createIdentity, openLobby, type Identity, type Lobby } from "./transport";

export type Phase =
  /** The page was opened without a link. */
  | "no-link"
  /** Host: decide whether to accept. */
  | "request"
  | "declined"
  /** Guest: enter a name before joining. */
  | "ready"
  /** Guest: waiting to be let in. */
  | "lobby"
  | "refused"
  | "call"
  | "ended";

export type SessionState = CallState & {
  phase: Phase;
  isHost: boolean;
  /** Something is loading, so buttons should be disabled. */
  busy: boolean;
  /** Why the last action failed, or null. */
  error: ApiErrorCode | null;
  endReason: EndReason | null;
  /** What the visitor wrote. Host only. */
  request: { name: string; email: string; reason: string } | null;
  /** The host already accepted this request in this browser. */
  accepted: boolean;
  /** The name to suggest to a guest. */
  name: string;
  /** Guest: whether the host is online while we wait. */
  hostPresent: boolean;
  /** Host: people asking to be let in. */
  waiting: { id: string; name: string }[];
  /** Host: the call has as many people as the settings allow. */
  full: boolean;
  joinLink: string | null;
  /** Host: whether the invite email was sent. null if not tried this time. */
  emailSent: boolean | null;
  settings: Settings | null;
};

export type Session = {
  getState: () => SessionState;
  subscribe: (listener: () => void) => () => void;
  accept: () => Promise<void>;
  decline: () => Promise<void>;
  join: (name: string) => Promise<void>;
  admit: (id: string) => void;
  turnAway: (id: string) => void;
  remove: (id: string) => void;
  turnOffCamera: (id: string) => void;
  toggleMic: () => void;
  toggleCamera: () => Promise<void>;
  toggleScreen: () => Promise<void>;
  sendMessage: (text: string) => void;
  dismissProblem: () => void;
  /** Leaves. When the host leaves, the call ends for everyone. */
  leave: () => Promise<void>;
  /** Frees the camera and connections, as when closing the page. */
  close: () => void;
};

type HostRecord = {
  identity: Identity;
  callPassword: string;
  members: string[];
  accepted: boolean;
};
type GuestRecord = { identity: Identity; name: string; credentials: Credentials };

/** Stops one person from flooding the host's screen. */
const MAX_WAITING = 20;

/** Lets a page reload return to the same call. */
function createStore<T>(storage: () => Storage, key: string) {
  return {
    load(): T | null {
      try {
        return JSON.parse(storage().getItem(key) ?? "null") as T | null;
      } catch {
        return null; // Storage is switched off.
      }
    },
    save(value: T) {
      try {
        storage().setItem(key, JSON.stringify(value));
      } catch {
        // The call still works, but a reload starts over.
      }
    },
    clear() {
      try {
        storage().removeItem(key);
      } catch {}
    },
  };
}

/** Reads a link's details to show them. Only the server can check them. */
function readToken(token: string): Record<string, string> | null {
  try {
    const base64 = token.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/");
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes));
    return typeof claims.requestId === "string" ? claims : null;
  } catch {
    return null;
  }
}

function randomPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export type SessionOptions = {
  /** Where the backend route is, for example "/api/call". */
  endpoint: string;
  /** The page address after "#", which holds the link's token. */
  hash: string;
};

export function createSession({ endpoint, hash }: SessionOptions): Session {
  const [, kind, token = ""] = /^#(accept|join)=(.+)$/.exec(hash) ?? [];
  const claims = readToken(token);
  const isHost = kind === "accept";
  const key = `browsercall:${kind}:${claims?.requestId}`;
  const hostStore = createStore<HostRecord>(() => localStorage, key);
  const guestStore = createStore<GuestRecord>(() => sessionStorage, key);

  let call: Call | null = null;
  let lobby: Lobby | null = null;
  let media: LocalMedia | null = null;
  let linkTimer: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  let members: string[] = [];
  let callPassword = "";

  let state: SessionState = {
    ...EMPTY_CALL,
    phase: !claims ? "no-link" : isHost ? "request" : "ready",
    isHost,
    busy: false,
    error: null,
    endReason: null,
    request:
      isHost && claims
        ? { name: claims.name ?? "", email: claims.email ?? "", reason: claims.reason ?? "" }
        : null,
    accepted: false,
    name: isHost ? "" : (claims?.name ?? ""),
    hostPresent: false,
    waiting: [],
    full: false,
    joinLink: null,
    emailSent: null,
    settings: null,
  };
  if (claims && isHost) state.accepted = hostStore.load()?.accepted ?? false;
  if (claims && !isHost) state.name = guestStore.load()?.name ?? state.name;

  const listeners = new Set<() => void>();
  function update(change: Partial<SessionState>) {
    if (closed) return;
    state = { ...state, ...change };
    const max = state.settings?.maxParticipants;
    state.full = max != null && state.people.length + 1 >= max;
    listeners.forEach((listener) => listener());
  }

  /** Runs one action at a time and shows its error. */
  async function run(action: () => Promise<void>) {
    if (state.busy || closed) return;
    update({ busy: true, error: null });
    try {
      await action();
    } catch (error) {
      console.error("[browsercall]", error);
      cleanUp();
      update({ error: errorCode(error) });
    } finally {
      update({ busy: false });
    }
  }

  function cleanUp() {
    clearInterval(linkTimer);
    void lobby?.leave().catch(() => {});
    lobby = null;
    stop(media?.mic);
    stop(media?.camera);
    media = null;
  }

  function onEnd(endReason: EndReason) {
    call = null;
    cleanUp();
    // Closing the page is not ending the call, so the host can still return.
    if (isHost && !closed) hostStore.clear();
    update({ ...EMPTY_CALL, phase: "ended", endReason, waiting: [] });
  }

  async function enterCall(credentials: Credentials, identity: Identity, name: string) {
    const started = await startCall({
      room: {
        ...credentials,
        room: `${credentials.room}-call`,
        password: callPassword,
        identity,
      },
      settings: credentials.settings,
      name,
      media: media!,
      members,
      onMembers: (next) => {
        members = next;
        saveHost(identity);
      },
      onState: (next) => update(next),
      onEnd,
    });
    if (closed) return void started.leave(false);
    call = started;
    update({ phase: "call", hostPresent: false });
  }

  const saveHost = (identity: Identity) =>
    hostStore.save({ identity, callPassword, members, accepted: true });

  function onError(code: string) {
    if (code === "peer-connect-failed") update({ problem: "connection-blocked" });
    else if (code === "relay-failed") update({ problem: "relay-failed" });
  }

  async function openHostLobby(credentials: Credentials, identity: Identity) {
    const room = { ...credentials, room: `${credentials.room}-lobby`, identity };
    lobby = await openLobby(room, "", {
      onKnock(id, name) {
        // Someone already admitted is only coming back after a reload.
        if (members.includes(id)) return admit(id);
        const others = state.waiting.filter((person) => person.id !== id);
        if (others.length >= MAX_WAITING) return;
        update({ waiting: [...others, { id, name }] });
      },
      onLeave: (id) => update({ waiting: state.waiting.filter((person) => person.id !== id) }),
      onError,
    });
  }

  function admit(id: string) {
    if (!call || !lobby) return;
    const known = members.includes(id);
    if (!known && state.full) return;
    call.admit(id);
    void lobby.answer(id, { admitted: true, password: callPassword }).catch(() => {});
    update({ waiting: state.waiting.filter((person) => person.id !== id) });
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    accept: () =>
      run(async () => {
        if (state.phase !== "request") return;
        const saved = hostStore.load();
        const identity = saved?.identity ?? (await createIdentity());
        callPassword = saved?.callPassword ?? randomPassword();
        members = saved?.members ?? [];

        const hostId = identity.id;
        const notify = !saved?.accepted;
        const response = await post<AcceptResponse>(endpoint, "accept", { token, hostId, notify });
        saveHost(identity);
        update({
          accepted: true,
          joinLink: response.joinLink,
          emailSent: response.emailSent,
          settings: response.settings,
        });
        // Join links expire, but the host may want to invite someone later.
        linkTimer = setInterval(async () => {
          const fresh = await post<AcceptResponse>(endpoint, "accept", { token, hostId }).catch(() => null);
          if (fresh) update({ joinLink: fresh.joinLink });
        }, (response.joinLinkSeconds * 1000) / 2);

        media = await openMedia();
        if (closed) return cleanUp();
        const credentials = { ...response, hostId };
        await enterCall(credentials, identity, response.settings.hostName);
        await openHostLobby(credentials, identity);
        if (closed) cleanUp();
      }),

    decline: () =>
      run(async () => {
        if (state.phase !== "request" || state.accepted) return;
        await post(endpoint, "decline", { token });
        update({ phase: "declined" });
      }),

    join: (rawName) =>
      run(async () => {
        const name = rawName.trim().slice(0, 80);
        if (state.phase !== "ready" || !name) return;
        const saved = guestStore.load();
        const identity = saved?.identity ?? (await createIdentity());
        const credentials = saved?.credentials ?? (await post<Credentials>(endpoint, "join", { token }));
        guestStore.save({ identity, name, credentials });

        media = await openMedia();
        if (closed) return cleanUp();
        update({
          phase: "lobby",
          name,
          settings: credentials.settings,
          camera: media.camera,
          problem: media.problem,
        });
        const room = { ...credentials, room: `${credentials.room}-lobby`, identity };
        lobby = await openLobby(room, name, {
          onHost: (hostPresent) => update({ hostPresent }),
          onAnswer(answer) {
            if (state.phase !== "lobby" || call || !lobby) return;
            const waitingRoom = lobby;
            lobby = null;
            void waitingRoom.leave().catch(() => {});
            if (!answer.admitted) {
              cleanUp();
              return update({ ...EMPTY_CALL, phase: "refused" });
            }
            callPassword = answer.password;
            void run(() => enterCall(credentials, identity, name));
          },
          onError,
        });
        if (closed) cleanUp();
      }),

    admit,
    turnAway(id) {
      void lobby?.answer(id, { admitted: false }).catch(() => {});
      update({ waiting: state.waiting.filter((person) => person.id !== id) });
    },
    remove: (id) => call?.remove(id),
    turnOffCamera: (id) => call?.turnOffCamera(id),
    toggleMic: () => call?.toggleMic(),
    toggleCamera: async () => call?.toggleCamera(),
    toggleScreen: async () => call?.toggleScreen(),
    sendMessage: (text) => call?.sendMessage(text),
    dismissProblem: () => (call ? call.dismissProblem() : update({ problem: null })),

    async leave() {
      if (call) return call.leave(true);
      if (state.phase === "lobby") onEnd("left");
    },

    close() {
      if (closed) return;
      closed = true;
      listeners.clear();
      void call?.leave(false);
      cleanUp();
    },
  };
}
