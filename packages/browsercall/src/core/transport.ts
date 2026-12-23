// The only file that may import Trystero, so it can be replaced without
// touching the rest of the library.
import {
  createUserIdentity,
  exportUserIdentity,
  importUserIdentity,
  joinRoom,
  roles,
} from "trystero";
import type { TurnServer } from "../types";

export type StreamKind = "mic" | "camera" | "screen";
/** What a guest must ask the host for, because only a few can have it at once. */
export type Place = "camera" | "screen";

/** A key pair kept in the browser. Others can check who holds it. */
export type Identity = { id: string; key: string };

export async function createIdentity(): Promise<Identity> {
  const identity = await createUserIdentity();
  return { id: identity.userId, key: exportUserIdentity(identity) };
}

export type RoomOptions = {
  room: string;
  password: string;
  hostId: string;
  identity: Identity;
  iceServers: TurnServer[];
  relayUrls: string[];
};

async function open(options: RoomOptions) {
  return joinRoom(
    {
      appId: "browsercall",
      password: options.password,
      identity: await importUserIdentity(options.identity.key),
      turnConfig: options.iceServers,
      relayConfig: options.relayUrls.length ? { urls: options.relayUrls } : undefined,
      use: [roles()],
    },
    // The host's ID in the room name is what makes them the verified admin.
    `${options.room}~${options.hostId}`,
  );
}

/** Other browsers can send anything, so their values are checked. */
const cleanName = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 80) : "");

// ---------------------------------------------------------------- Waiting room

export type LobbyAnswer = { admitted: true; password: string } | { admitted: false };

export type LobbyEvents = {
  /** Host only. */
  onKnock?: (userId: string, name: string) => void;
  onLeave?: (userId: string) => void;
  /** Guest only. */
  onAnswer?: (answer: LobbyAnswer) => void;
  onHost?: (present: boolean) => void;
  onError: (code: string) => void;
};

export type Lobby = {
  answer: (userId: string, answer: LobbyAnswer) => Promise<void>;
  leave: () => Promise<void>;
};

export async function openLobby(
  options: RoomOptions,
  name: string,
  events: LobbyEvents,
): Promise<Lobby> {
  const room = await open(options);
  const { hostId } = options;
  const isHost = options.identity.id === hostId;
  const knock = room.makeAction<{ name: string }>("knock");
  const answer = room.makeAction<LobbyAnswer>("answer", { roles: ["admin"] });

  if (isHost) {
    knock.onMessage((data, { userId }) => {
      events.onKnock?.(userId, cleanName(data?.name) || "Guest");
    });
  } else {
    answer.onMessage((data, { userId }) => {
      if (userId === hostId) events.onAnswer?.(data);
    });
  }
  room.onUserJoin(({ userId }) => {
    if (isHost || userId !== hostId) return;
    events.onHost?.(true);
    knock.send({ name }, { target: hostId }).catch(() => {});
  });
  room.onUserLeave(({ userId }) => {
    if (userId === hostId) events.onHost?.(false);
    events.onLeave?.(userId);
  });
  room.onError((error) => events.onError(error.code));

  return {
    answer: (userId, data) => answer.send(data, { target: userId }),
    leave: () => room.leave(),
  };
}

// ------------------------------------------------------------------------ Call

export type Profile = { name: string; micOn: boolean };
export type Peer = { peerId: string; userId: string };

export type CallEvents = {
  /** Someone joined or left, or a profile or the member list changed. */
  onChange: () => void;
  onStream: (peerId: string, kind: StreamKind, stream: MediaStream) => void;
  /** Host only. Returns whether the guest may have the place. */
  onAsk: (userId: string, place: Place) => boolean;
  onGiveBack: (userId: string, place: Place) => void;
  /** Guest only: the host took a place back. */
  onTakeBack: (place: Place) => void;
  onChat: (userId: string, text: string) => void;
  onBye: (userId: string, end: boolean) => void;
  onError: (code: string) => void;
};

export type CallTransport = {
  peers: () => Peer[];
  connection: (peerId: string) => RTCPeerConnection | null;
  addStream: (stream: MediaStream, kind: StreamKind, peerId: string) => Promise<void>;
  removeStream: (stream: MediaStream, peerId: string) => void;
  profile: (userId: string) => Profile | null;
  setProfile: (profile: Profile) => void;
  members: () => string[];
  setMembers: (userIds: string[]) => void;
  ask: (place: Place) => Promise<boolean>;
  giveBack: (place: Place) => void;
  takeBack: (userId: string, place: Place) => void;
  chat: (text: string, userIds: string[]) => void;
  ban: (userId: string) => Promise<void>;
  bye: (end: boolean) => Promise<void>;
  leave: () => Promise<void>;
};

const KINDS: unknown[] = ["mic", "camera", "screen"] satisfies StreamKind[];
const isPlace = (value: unknown): value is Place => value === "camera" || value === "screen";
const MAX_CHAT = 4000;

export async function openCall(options: RoomOptions, events: CallEvents): Promise<CallTransport> {
  const room = await open(options);
  const { hostId } = options;

  const members = room.makeState<string[]>("members", []);
  const profiles = room.makeUserState<Profile>("profile", { name: "", micOn: false });
  const ask = room.makeAction<Place, boolean>("ask", { kind: "request" });
  const giveBack = room.makeAction<Place>("give-back");
  const takeBack = room.makeAction<Place>("take-back", { roles: ["admin"] });
  const chat = room.makeAction<string>("chat");
  const bye = room.makeAction<{ end: boolean }>("bye");

  ask.onRequest((place, { userId }) => isPlace(place) && events.onAsk(userId, place));
  giveBack.onMessage((place, { userId }) => isPlace(place) && events.onGiveBack(userId, place));
  takeBack.onMessage((place) => isPlace(place) && events.onTakeBack(place));
  chat.onMessage((text, { userId }) => {
    if (typeof text === "string" && text) events.onChat(userId, text.slice(0, MAX_CHAT));
  });
  // Only the host can end the call for everyone.
  bye.onMessage((data, { userId }) => events.onBye(userId, data?.end === true && userId === hostId));

  members.onChange(events.onChange);
  profiles.onChange(events.onChange);
  room.onPeerJoin(events.onChange);
  room.onPeerLeave(events.onChange);
  room.onPeerStream((stream, { peerId, metadata }) => {
    if (KINDS.includes(metadata)) events.onStream(peerId, metadata as StreamKind, stream);
  });
  room.onError((error) => events.onError(error.code));

  // Messages to someone who just disconnected fail, which is fine for all of these.
  const ignore = () => {};

  return {
    peers: () => Object.entries(room.getPeers()).map(([peerId, { userId }]) => ({ peerId, userId })),
    connection: (peerId) => room.getPeers()[peerId]?.connection ?? null,
    addStream: (stream, kind, peerId) =>
      room.addStream(stream, { metadata: kind, target: peerId }),
    removeStream: (stream, peerId) => room.removeStream(stream, { target: peerId }),
    profile: (userId) => {
      if (!profiles.has(userId)) return null;
      const profile = profiles.get(userId);
      return { name: cleanName(profile?.name), micOn: profile?.micOn === true };
    },
    setProfile: (profile) => void profiles.set(profile).catch(ignore),
    members: () => members.get(),
    setMembers: (userIds) => void members.set(userIds).catch(ignore),
    ask: (place) => ask.request(place, { target: hostId, timeoutMs: 8000 }),
    giveBack: (place) => void giveBack.send(place, { target: hostId }).catch(ignore),
    takeBack: (userId, place) => void takeBack.send(place, { target: userId }).catch(ignore),
    chat: (text, userIds) => {
      for (const userId of userIds) chat.send(text, { target: userId }).catch(ignore);
    },
    ban: (userId) => room.ban(userId),
    bye: (end) => bye.send({ end }).catch(ignore),
    leave: () => room.leave(),
  };
}
