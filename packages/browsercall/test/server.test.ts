import { afterEach, describe, expect, it, vi } from "vitest";
import { createCallHandler, type CallHandlerOptions, type EmailMessage } from "../src/server";
import { toHtml } from "../src/server/email";
import { createTokens } from "../src/server/tokens";

const SECRET = "s".repeat(32);
const HOST = "A".repeat(22);
const riya = { name: "Riya", email: "riya@example.com", reason: "A project" };

function setup(options: Partial<CallHandlerOptions> = {}) {
  const sent: EmailMessage[] = [];
  const { POST } = createCallHandler({
    adminEmail: "me@example.org",
    callPage: "https://example.org/call",
    secret: SECRET,
    email: { send: async (message) => void sent.push(message) },
    ...options,
  });
  const post = async (action: string, body: unknown, headers = {}) => {
    const response = await POST(
      new Request(`https://example.org/api/call/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    );
    return { status: response.status, body: (await response.json()) as any };
  };
  const token = (kind: "accept" | "join") =>
    sent.map((mail) => new RegExp(`#${kind}=(\\S+)`).exec(mail.text)?.[1]).findLast(Boolean)!;
  return { sent, post, token };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the whole flow", () => {
  it("emails the owner, then the visitor, and both get the same room", async () => {
    const { sent, post, token } = setup();
    expect((await post("request", riya)).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "me@example.org", replyTo: riya.email, subject: "Riya wants to talk" });

    const accepted = await post("accept", { token: token("accept"), hostId: HOST, notify: true });
    expect(accepted.body.emailSent).toBe(true);
    expect(sent[1]).toMatchObject({ to: riya.email, replyTo: "me@example.org" });

    const joined = await post("join", { token: token("join") });
    expect(joined.body).toMatchObject({
      room: accepted.body.room, password: accepted.body.password, hostId: HOST,
      settings: { maxCameras: 5, maxParticipants: null },
    });
  });

  it("does not email again when the host only needs a new link", async () => {
    const { sent, post, token } = setup();
    await post("request", riya);
    const { body } = await post("accept", { token: token("accept"), hostId: HOST });
    expect(sent).toHaveLength(1);
    expect(body).toMatchObject({ emailSent: null, joinLinkSeconds: 1800 });
  });

  it("declines politely", async () => {
    const { sent, post, token } = setup();
    await post("request", riya);
    expect((await post("decline", { token: token("accept") })).status).toBe(200);
    expect(sent[1]!.to).toBe(riya.email);
  });

  it("still returns the link when the invite email fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { post } = setup({ email: { send: async () => { throw new Error("down"); } } });
    expect((await post("request", riya)).body.error).toBe("email-failed");
    const token = await createTokens(SECRET).sign("accept", { requestId: "r", ...riya }, 60);
    const { status, body } = await post("accept", { token, hostId: HOST, notify: true });
    expect(status).toBe(200);
    expect(body.emailSent).toBe(false);
    expect(body.joinLink).toContain("#join=");
  });
});

describe("links", () => {
  it("expire", async () => {
    vi.useFakeTimers();
    const { post, token } = setup();
    await post("request", riya);
    await post("accept", { token: token("accept"), hostId: HOST, notify: true });
    vi.advanceTimersByTime(31 * 60_000);
    expect((await post("join", { token: token("join") })).body.error).toBe("link-expired");
    expect((await post("accept", { token: token("accept"), hostId: HOST })).status).toBe(200);
    vi.advanceTimersByTime(24 * 3_600_000);
    expect((await post("accept", { token: token("accept"), hostId: HOST })).body.error).toBe("link-expired");
  });

  it("cannot be swapped, altered, or made with another secret", async () => {
    const { post, token } = setup();
    await post("request", riya);
    await post("accept", { token: token("accept"), hostId: HOST, notify: true });
    const [header, payload, signature] = token("accept").split(".") as [string, string, string];
    const changed = Buffer.from(
      Buffer.from(payload, "base64url").toString().replace("riya@example.com", "evil@example.com"),
    ).toString("base64url");
    const unsigned = Buffer.from('{"alg":"none"}').toString("base64url");
    const foreign = await createTokens("x".repeat(32)).sign("accept", { requestId: "r", ...riya }, 60);
    const attempts: [string, unknown][] = [
      ["accept", token("join")], ["decline", token("join")], ["join", token("accept")],
      ["accept", `${header}.${changed}.${signature}`], ["accept", `${unsigned}.${payload}.`],
      ["accept", foreign], ["accept", undefined], ["join", { a: 1 }],
    ];
    for (const [action, value] of attempts) {
      const { status, body } = await post(action, { token: value, hostId: HOST });
      expect([status, body.error]).toEqual([401, "link-invalid"]);
    }
  });
});

describe("requests", () => {
  it("rejects bad input", async () => {
    const { sent, post } = setup();
    for (const body of [
      {}, "[]", "nope", { ...riya, name: " " }, { ...riya, email: "riya" },
      { ...riya, email: "a@example.com,b@example.com" }, { ...riya, reason: "x".repeat(30_000) },
    ]) expect((await post("request", body)).body.error).toBe("invalid-request");
    expect((await post("request", riya, { "Content-Type": "text/plain" })).status).toBe(415);
    expect((await post("constructor", riya)).status).toBe(404);
    expect(sent).toHaveLength(0);
  });

  it("keeps line breaks out of the subject and escapes HTML", async () => {
    const { sent, post } = setup();
    await post("request", { ...riya, name: "Riya\r\nBcc: all@example.com", reason: "<img src=x>" });
    expect(sent[0]!.subject).toBe("Riya Bcc: all@example.com wants to talk");
    expect(sent[0]!.html).not.toContain("<img");
    expect(toHtml("see https://a.example/?a=1&b=2")).toContain('href="https://a.example/?a=1&#38;b=2"');
  });

  it("silently drops bots that fill the hidden field", async () => {
    const { sent, post } = setup();
    expect((await post("request", { ...riya, website: "http://spam" })).status).toBe(200);
    expect(sent).toHaveLength(0);
  });

  it("uses the site's login instead of the form", async () => {
    const user = { name: "Signed In", email: "in@example.com" };
    const { sent, post } = setup({ getUser: (request) => (request.headers.get("x-user") ? user : null) });
    expect((await post("request", riya)).body.error).toBe("sign-in");
    await post("request", riya, { "x-user": "1" });
    expect(sent[0]!.subject).toBe("Signed In wants to talk");
  });

  it("applies the site's own limit", async () => {
    const { post } = setup({ allowRequest: () => false });
    expect((await post("request", riya)).status).toBe(429);
  });

  it("checks Turnstile", async () => {
    const fetch = vi.fn(async (_url: string, init: RequestInit) =>
      Response.json({ success: JSON.parse(init.body as string).response === "good" }));
    vi.stubGlobal("fetch", fetch);
    const { post } = setup({ turnstile: { secretKey: "k" } });
    expect((await post("request", riya)).body.error).toBe("blocked");
    expect(fetch).not.toHaveBeenCalled();
    expect((await post("request", { ...riya, turnstileToken: "bad" })).body.error).toBe("blocked");
    expect((await post("request", { ...riya, turnstileToken: "good" })).status).toBe(200);
  });
});

describe("setup", () => {
  it("explains missing settings without breaking the build", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const options of [{ secret: undefined as never }, { secret: "short" }, { adminEmail: "" }, { callPage: "/call" }]) {
      expect((await setup(options).post("request", riya)).body.error).toBe("not-configured");
    }
    expect(log).toHaveBeenCalledTimes(4);
  });

  it("keeps working when the relay service is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { post, token } = setup({ iceServers: async () => { throw new Error("down"); } });
    await post("request", riya);
    const { body } = await post("accept", { token: token("accept"), hostId: HOST });
    expect(body.iceServers).toEqual([]);
  });
});
