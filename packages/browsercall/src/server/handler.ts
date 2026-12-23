import { randomBytes } from "node:crypto";
import type { AcceptResponse, ApiErrorCode, Credentials, Settings, TurnServer } from "../types";
import {
  defaultEmails,
  toHtml,
  type EmailDetails,
  type EmailSender,
  type EmailTemplates,
} from "./email";
import { createTokens, LinkError } from "./tokens";

export type CallEvent = {
  type: "requested" | "accepted" | "declined";
  name: string;
  email: string;
  reason: string;
};

export type CallHandlerOptions = Partial<Settings> & {
  /** Who receives call requests. */
  adminEmail: string;
  /** Full address of the page that shows <CallRoom />. */
  callPage: string;
  /** At least 32 random characters. `npx browsercall secret` makes one. */
  secret: string;
  email: EmailSender;
  /** Used in emails. Defaults to the domain of `callPage`. */
  siteName?: string;
  /** For sites with their own login. Return null to refuse the visitor. */
  getUser?: (request: Request) => Promise<User | null> | User | null;
  /** Extra check before a request is emailed, such as a rate limit. */
  allowRequest?: (request: Request) => Promise<boolean> | boolean;
  /** Cloudflare Turnstile bot check. Also set `turnstileSiteKey` on <CallButton />. */
  turnstile?: { secretKey: string };
  /** Relays for networks that block direct calls. */
  iceServers?: TurnServer[] | (() => Promise<TurnServer[]>);
  /** Replaces the public relays that introduce browsers to each other. */
  relayUrls?: string[];
  emails?: Partial<EmailTemplates>;
  acceptLinkHours?: number;
  joinLinkMinutes?: number;
  onEvent?: (event: CallEvent) => Promise<void> | void;
};

export type User = { name: string; email: string };

class ApiError extends Error {
  constructor(readonly code: ApiErrorCode, readonly status: number) {
    super(code);
  }
}

const MAX_BODY = 20_000;

/** Removes line breaks and control characters, which have no place in a name. */
const oneLine = (value: unknown, max: number) =>
  typeof value === "string"
    ? value.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ").trim().slice(0, max)
    : "";

const isEmail = (value: string) =>
  value.length <= 254 && /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/.test(value);

function duration(minutes: number): string {
  const [value, unit] = minutes % 60 === 0 ? [minutes / 60, "hour"] : [minutes, "minute"];
  return `${value} ${unit}${value === 1 ? "" : "s"}`;
}

function configProblem(options: CallHandlerOptions): string | null {
  if (!options.secret || options.secret.length < 32) {
    return "secret must have at least 32 characters. Run: npx browsercall secret";
  }
  if (!isEmail(options.adminEmail ?? "")) return "adminEmail is missing or not an email address";
  if (!/^https?:\/\//.test(options.callPage ?? "") || !URL.canParse(options.callPage)) {
    return "callPage must be a full address, such as https://example.com/call";
  }
  if (!options.email) return "email is missing";
  return null;
}

export function createCallHandler(options: CallHandlerOptions) {
  // Checked on the first request, because builds often run without secrets.
  const problem = configProblem(options);
  const tokens = createTokens(options.secret ?? "");
  const emails = { ...defaultEmails, ...options.emails };
  const siteName = options.siteName ?? (problem ? "" : new URL(options.callPage).hostname);
  const acceptMinutes = (options.acceptLinkHours ?? 24) * 60;
  const joinMinutes = options.joinLinkMinutes ?? 30;

  const settings: Settings = {
    hostName: options.hostName ?? "Host",
    maxCameras: options.maxCameras ?? 5,
    maxParticipants: options.maxParticipants ?? null,
    chat: options.chat ?? true,
    screenShare: options.screenShare ?? true,
    hostGraceSeconds: options.hostGraceSeconds ?? 120,
  };

  async function send(
    template: keyof EmailTemplates,
    to: string,
    replyTo: string,
    details: Omit<EmailDetails, "siteName">,
  ) {
    const { subject, text, html } = emails[template]({ ...details, siteName });
    await options.email.send({
      to,
      replyTo,
      fromName: siteName,
      subject,
      text,
      html: html ?? toHtml(text),
    });
  }

  async function notify(event: CallEvent) {
    try {
      await options.onEvent?.(event);
    } catch (error) {
      console.error("[browsercall] onEvent failed:", error);
    }
  }

  async function credentials(requestId: string): Promise<Omit<Credentials, "hostId">> {
    let iceServers: TurnServer[] = [];
    try {
      iceServers =
        typeof options.iceServers === "function"
          ? await options.iceServers()
          : (options.iceServers ?? []);
    } catch (error) {
      // Most calls still connect directly.
      console.error("[browsercall] Could not get relay servers:", error);
    }
    return {
      room: requestId,
      password: tokens.roomPassword(requestId),
      iceServers,
      relayUrls: options.relayUrls ?? [],
      settings,
    };
  }

  async function passesTurnstile(token: unknown): Promise<boolean> {
    if (!options.turnstile) return true;
    if (typeof token !== "string" || !token || token.length > 2048) return false;
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: options.turnstile.secretKey, response: token }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    const result = (await response?.json().catch(() => null)) as { success?: boolean } | null;
    return result?.success === true;
  }

  const actions: Record<string, (body: Record<string, unknown>, request: Request) => Promise<object>> = {
    async request(body, request) {
      // A hidden field that people never see. Bots fill it in, so pretend it worked.
      if (body.website) return {};
      if (options.allowRequest && !(await options.allowRequest(request))) {
        throw new ApiError("blocked", 429);
      }

      const user = options.getUser ? await options.getUser(request) : (body as Partial<User>);
      if (!user) throw new ApiError("sign-in", 401);
      const name = oneLine(user.name, 80);
      const email = oneLine(user.email, 300);
      const reason = oneLine(body.reason, 500);
      if (!name || !isEmail(email)) throw new ApiError("invalid-request", 400);
      if (!(await passesTurnstile(body.turnstileToken))) throw new ApiError("blocked", 403);

      const claims = { requestId: randomBytes(16).toString("base64url"), name, email, reason };
      const token = await tokens.sign("accept", claims, acceptMinutes * 60);
      await sendOrFail("request", options.adminEmail, email, {
        ...claims,
        link: `${options.callPage}#accept=${token}`,
        expires: duration(acceptMinutes),
      });
      await notify({ type: "requested", name, email, reason });
      return {};
    },

    async accept(body): Promise<AcceptResponse> {
      const { requestId, name, email, reason } = await tokens.verify("accept", body.token);
      const hostId = body.hostId;
      if (typeof hostId !== "string" || !/^[0-9A-Za-z]{22}$/.test(hostId)) {
        throw new ApiError("invalid-request", 400);
      }
      const token = await tokens.sign("join", { requestId, hostId, name }, joinMinutes * 60);
      const joinLink = `${options.callPage}#join=${token}`;

      let emailSent: boolean | null = null;
      if (body.notify) {
        const details = { name, email, reason, link: joinLink, expires: duration(joinMinutes) };
        emailSent = await send("invite", email, options.adminEmail, details).then(
          () => true,
          (error) => {
            // The host can still copy the link and send it another way.
            console.error("[browsercall] Could not send the invite:", error);
            return false;
          },
        );
        await notify({ type: "accepted", name, email, reason });
      }
      return {
        ...(await credentials(requestId)),
        joinLink,
        joinLinkSeconds: joinMinutes * 60,
        emailSent,
      };
    },

    async decline(body) {
      const { name, email, reason } = await tokens.verify("accept", body.token);
      const details = { name, email, reason, link: "", expires: "" };
      await sendOrFail("decline", email, options.adminEmail, details);
      await notify({ type: "declined", name, email, reason });
      return {};
    },

    async join(body): Promise<Credentials> {
      const { requestId, hostId } = await tokens.verify("join", body.token);
      return { ...(await credentials(requestId)), hostId };
    },
  };

  async function sendOrFail(...args: Parameters<typeof send>) {
    try {
      await send(...args);
    } catch (error) {
      console.error("[browsercall] Could not send an email:", error);
      throw new ApiError("email-failed", 502);
    }
  }

  async function readBody(request: Request): Promise<Record<string, unknown>> {
    // Requiring JSON stops other websites from posting here with a visitor's login.
    if (!request.headers.get("content-type")?.startsWith("application/json")) {
      throw new ApiError("invalid-request", 415);
    }
    const text = await request.text();
    if (text.length > MAX_BODY) throw new ApiError("invalid-request", 413);
    try {
      const body: unknown = JSON.parse(text);
      if (body && typeof body === "object" && !Array.isArray(body)) {
        return body as Record<string, unknown>;
      }
    } catch {
      // Falls through to the error below.
    }
    throw new ApiError("invalid-request", 400);
  }

  async function POST(request: Request): Promise<Response> {
    const reply = (body: object, status = 200) =>
      Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
    try {
      if (problem) {
        console.error(`[browsercall] ${problem}`);
        throw new ApiError("not-configured", 500);
      }
      const name = new URL(request.url).pathname.split("/").filter(Boolean).pop() ?? "";
      if (!Object.hasOwn(actions, name)) throw new ApiError("invalid-request", 404);
      return reply(await actions[name]!(await readBody(request), request));
    } catch (error) {
      if (error instanceof ApiError) return reply({ error: error.code }, error.status);
      if (error instanceof LinkError) return reply({ error: error.code }, 401);
      console.error("[browsercall]", error);
      return reply({ error: "not-configured" }, 500);
    }
  }

  return { POST };
}
