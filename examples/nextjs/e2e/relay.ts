// A tiny Nostr relay, so tests don't depend on public servers. It forwards
// events to matching subscriptions and stores nothing.
import { WebSocketServer, type WebSocket } from "ws";

type NostrEvent = { id: string; kind: number; tags: string[][] };
type Filter = { kinds?: number[] } & Record<`#${string}`, string[] | undefined>;

const subscriptions = new Map<WebSocket, Map<string, Filter[]>>();

const matches = (event: NostrEvent, filter: Filter) =>
  (!filter.kinds || filter.kinds.includes(event.kind)) &&
  Object.entries(filter).every(
    ([key, values]) =>
      !key.startsWith("#") ||
      event.tags.some(([name, value]) => `#${name}` === key && (values as string[]).includes(value!)),
  );

new WebSocketServer({ port: Number(process.env.PORT) }).on("connection", (socket) => {
  const mine = new Map<string, Filter[]>();
  subscriptions.set(socket, mine);
  socket.on("close", () => subscriptions.delete(socket));
  socket.on("message", (data) => {
    const [type, first, ...rest] = JSON.parse(String(data));
    if (type === "REQ") {
      mine.set(first, rest);
      socket.send(JSON.stringify(["EOSE", first]));
    } else if (type === "CLOSE") {
      mine.delete(first);
    } else if (type === "EVENT") {
      socket.send(JSON.stringify(["OK", first.id, true, ""]));
      for (const [other, subs] of subscriptions) {
        for (const [id, filters] of subs) {
          if (filters.some((filter) => matches(first, filter))) {
            other.send(JSON.stringify(["EVENT", id, first]));
          }
        }
      }
    }
  });
});
