import { createTransport } from "nodemailer";

export type EmailMessage = {
  to: string;
  replyTo?: string;
  /** Shown as the sender's name. */
  fromName: string;
  subject: string;
  text: string;
  html: string;
};

export type EmailSender = { send: (message: EmailMessage) => Promise<void> };

export type SmtpOptions = {
  user: string;
  pass: string;
  /** Defaults to Gmail. */
  host?: string;
  /** Defaults to 465, which is encrypted from the start. */
  port?: number;
  /** Sender address. Defaults to `user`. It must belong to the same account. */
  from?: string;
  /** Allows unencrypted sending. Only for a local test server. */
  allowInsecure?: boolean;
};

export function smtp(options: SmtpOptions): EmailSender {
  const { user, pass, host = "smtp.gmail.com", port = 465, from = user, allowInsecure } = options;
  const transport = createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: !allowInsecure,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return {
    async send({ fromName, ...message }) {
      await transport.sendMail({ ...message, from: { name: fromName, address: from } });
    },
  };
}

/** Prints emails in the terminal instead of sending them. For development only. */
export function consoleEmail(): EmailSender {
  return {
    async send({ to, subject, text }) {
      console.log(`\n--- Email to ${to}\nSubject: ${subject}\n\n${text}\n---\n`);
    },
  };
}

export type EmailContent = { subject: string; text: string; html?: string };

export type EmailDetails = {
  siteName: string;
  name: string;
  email: string;
  reason: string;
  /** Not present in the decline email. */
  link: string;
  /** How long the link works, for example "30 minutes". */
  expires: string;
};

export type EmailTemplates = Record<
  "request" | "invite" | "decline",
  (details: EmailDetails) => EmailContent
>;

export const defaultEmails: EmailTemplates = {
  request: ({ name, email, reason, siteName, link, expires }) => ({
    subject: `${name} wants to talk`,
    text: [
      `${name} (${email}) asked for a call on ${siteName}.`,
      reason && `Reason: ${reason}`,
      `Accept or decline:\n${link}`,
      `This link works for ${expires}. Don't forward it, because whoever has it can host the call.`,
    ].filter(Boolean).join("\n\n"),
  }),
  invite: ({ name, siteName, link, expires }) => ({
    subject: `Your call with ${siteName} is ready`,
    text: [
      `Hi ${name},`,
      `Your call request was accepted. Join in your browser, with nothing to install:\n${link}`,
      `This link works for ${expires}.`,
    ].join("\n\n"),
  }),
  decline: ({ name, siteName }) => ({
    subject: `Your call request to ${siteName}`,
    text: `Hi ${name},\n\nThanks for asking for a call. It isn't possible right now. You can reply to this email instead.`,
  }),
};

/** Simple HTML version of a text email, with links made clickable. */
export function toHtml(text: string): string {
  const escaped = text.replace(
    /[&<>"']/g,
    (character) => `&#${character.charCodeAt(0)};`,
  );
  const linked = escaped.replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`);
  return `<div style="font:16px/1.5 sans-serif;white-space:pre-line">${linked}</div>`;
}
