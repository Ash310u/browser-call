import { cloudflareTurn, consoleEmail, createCallHandler, smtp } from "browsercall/server";

const env = process.env;
const development = env.NODE_ENV === "development";

export const { POST } = createCallHandler({
  // The two fallbacks let the demo start without any setup, on your computer only.
  adminEmail: env.ADMIN_EMAIL || env.SMTP_USER || (development ? "you@example.com" : ""),
  secret: env.CALL_SECRET || (development ? "only-for-development-on-this-computer" : ""),
  callPage: env.CALL_PAGE || "http://localhost:3000/call",
  siteName: "Browser call demo",

  // Without SMTP settings, emails are printed in the terminal.
  email: env.SMTP_USER
    ? smtp({
        user: env.SMTP_USER,
        pass: env.SMTP_PASS ?? "",
        host: env.SMTP_HOST || undefined,
        port: env.SMTP_PORT ? Number(env.SMTP_PORT) : undefined,
        allowInsecure: env.SMTP_INSECURE === "1",
      })
    : consoleEmail(),

  iceServers:
    env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN
      ? cloudflareTurn({ keyId: env.TURN_KEY_ID, apiToken: env.TURN_KEY_API_TOKEN })
      : [],
  turnstile: env.TURNSTILE_SECRET_KEY ? { secretKey: env.TURNSTILE_SECRET_KEY } : undefined,
  relayUrls: env.RELAY_URLS?.split(",").filter(Boolean),

  maxParticipants: env.MAX_PARTICIPANTS ? Number(env.MAX_PARTICIPANTS) : null,
  hostGraceSeconds: env.HOST_GRACE_SECONDS ? Number(env.HOST_GRACE_SECONDS) : undefined,
});
