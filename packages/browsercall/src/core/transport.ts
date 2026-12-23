// The only file that may import Trystero, so it can be replaced without
// touching the rest of the library.
import { joinRoom } from "trystero";
import type { RoomKey } from "./room-link";

export type StreamKind = "mic" | "camera";

export type TurnServer = {
  urls: string | string[];
  username?: string;
  credential?: string;
};

export type TransportOptions = RoomKey & {
  turn?: TurnServer[];
  relayUrls?: string[];
};

export type TransportEvents = {
  onJoin: (peerId: string) => void;
  onLeave: (peerId: string) => void;
  onStream: (peerId: string, kind: StreamKind, stream: MediaStream) => void;
  onError: (code: string) => void;
};

export type Transport = {
  connection: (peerId: string) => RTCPeerConnection | null;
  addStream: (stream: MediaStream, kind: StreamKind, peerId?: string) => Promise<void>;
  removeStream: (stream: MediaStream) => void;
  leave: () => Promise<void>;
};

export function connect(options: TransportOptions, events: TransportEvents): Transport {
  const room = joinRoom(
    {
      appId: "browsercall",
      password: options.password,
      identity: "none",
      turnConfig: options.turn,
      relayConfig: options.relayUrls?.length ? { urls: options.relayUrls } : undefined,
    },
    options.room,
  );

  room.onPeerJoin(({ peerId }) => events.onJoin(peerId));
  room.onPeerLeave(({ peerId }) => events.onLeave(peerId));
  room.onPeerStream((stream, { peerId, metadata }) => {
    if (metadata === "mic" || metadata === "camera") events.onStream(peerId, metadata, stream);
  });
  room.onError((error) => events.onError(error.code));

  return {
    connection: (peerId) => room.getPeers()[peerId]?.connection ?? null,
    addStream: (stream, kind, peerId) =>
      room.addStream(stream, { metadata: kind, target: peerId }),
    removeStream: (stream) => room.removeStream(stream),
    leave: () => room.leave(),
  };
}
