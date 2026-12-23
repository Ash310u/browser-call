#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { smtp, toHtml } from "./email";

const HELP = `Usage:
  npx browsercall secret              Make a value for CALL_SECRET
  npx browsercall test-email [to]     Send a test email, to yourself by default

test-email reads SMTP_USER, SMTP_PASS, SMTP_HOST and SMTP_PORT from .env.local or .env.`;

function explain(error: { code?: string; message: string }, host: string): string {
  switch (error.code) {
    case "EAUTH":
      return host.includes("gmail")
        ? "Gmail refused the login. SMTP_PASS must be an app password, not your normal one. Create it at https://myaccount.google.com/apppasswords (2-Step Verification must be on)."
        : "The email server refused the login. Check SMTP_USER and SMTP_PASS.";
    case "EDNS":
    case "ENOTFOUND":
      return `Could not find ${host}. Check SMTP_HOST.`;
    case "ETIMEDOUT":
    case "ECONNECTION":
    case "ESOCKET":
      return `Could not connect to ${host}. Check SMTP_HOST and SMTP_PORT. Some hosting companies and networks block email ports.`;
    case "EENVELOPE":
      return "The email server refused the sender or receiver address.";
    default:
      return error.message;
  }
}

async function testEmail(to?: string) {
  for (const file of [".env.local", ".env"]) if (existsSync(file)) process.loadEnvFile(file);
  const { SMTP_USER: user, SMTP_PASS: pass, SMTP_HOST, SMTP_PORT } = process.env;
  if (!user || !pass) throw new Error("Set SMTP_USER and SMTP_PASS in .env.local first.");
  const host = SMTP_HOST || "smtp.gmail.com";
  const text = "Your email settings work. Visitors can now request calls.";
  try {
    await smtp({ user, pass, host, port: Number(SMTP_PORT) || 465 }).send({
      to: to ?? user,
      fromName: "browsercall",
      subject: "Test email from browsercall",
      text,
      html: toHtml(text),
    });
  } catch (error) {
    throw new Error(explain(error as { code?: string; message: string }, host));
  }
  console.log(`Sent to ${to ?? user}. If it isn't in the inbox, check spam.`);
}

const [command, argument] = process.argv.slice(2);
try {
  if (command === "secret") console.log(randomBytes(32).toString("base64url"));
  else if (command === "test-email") await testEmail(argument);
  else console.log(HELP);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
