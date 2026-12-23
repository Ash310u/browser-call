export type RoomKey = { room: string; password: string };

function randomToken(bytes: number): string {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...values))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** Makes a link to a new room. The part after "#" is never sent to a server. */
export function createRoomLink(callPage: string): string {
  return `${callPage}#${randomToken(12)}.${randomToken(32)}`;
}

/** Reads the room from a link's hash. Returns null if the link is incomplete. */
export function parseRoomLink(hash: string): RoomKey | null {
  const match = /^#?([\w-]{16})\.([\w-]{43})$/.exec(hash);
  return match ? { room: match[1]!, password: match[2]! } : null;
}
