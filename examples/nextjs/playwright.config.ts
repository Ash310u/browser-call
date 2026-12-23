import { defineConfig } from "@playwright/test";

const APP = 3210;
const RELAY = 3211;
const SMTP = 3212;
export const MAILBOX = 3213;

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: `http://localhost:${APP}`,
    permissions: ["camera", "microphone"],
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        "--auto-select-desktop-capture-source=Entire screen",
      ],
    },
  },
  webServer: [
    { command: "node e2e/relay.ts", env: { PORT: String(RELAY) }, port: RELAY },
    {
      command: "node e2e/mail.ts",
      env: { SMTP_PORT: String(SMTP), HTTP_PORT: String(MAILBOX) },
      port: MAILBOX,
    },
    {
      command: `next build && next start -p ${APP}`,
      env: {
        ADMIN_EMAIL: "owner@example.com",
        CALL_PAGE: `http://localhost:${APP}/call`,
        CALL_SECRET: "a-secret-that-is-only-used-by-the-tests",
        SMTP_USER: "owner@example.com",
        SMTP_PASS: "app-password",
        SMTP_HOST: "localhost",
        SMTP_PORT: String(SMTP),
        SMTP_INSECURE: "1",
        // PUBLIC_RELAYS=1 tests against the real public relays instead.
        RELAY_URLS: process.env.PUBLIC_RELAYS ? "" : `ws://localhost:${RELAY}`,
        MAX_PARTICIPANTS: "7",
        HOST_GRACE_SECONDS: "25",
        // A developer's own .env.local must not reach the tests.
        TURN_KEY_ID: "",
        TURNSTILE_SECRET_KEY: "",
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: "",
      },
      port: APP,
      timeout: 120_000,
    },
  ],
});
