// A local email server. Tests read what was sent at http://localhost:HTTP_PORT.
import { createServer } from "node:http";
import { simpleParser } from "mailparser";
import { SMTPServer } from "smtp-server";

const mails: { to: string; subject: string; text: string }[] = [];

new SMTPServer({
  authOptional: false,
  allowInsecureAuth: true,
  disabledCommands: ["STARTTLS"],
  onAuth: ({ username, password }, _session, done) =>
    username === "owner@example.com" && password === "app-password"
      ? done(null, { user: username })
      : done(new Error("Wrong login")),
  async onData(stream, _session, done) {
    const mail = await simpleParser(stream);
    const to = Array.isArray(mail.to) ? mail.to[0] : mail.to;
    mails.push({ to: to?.text ?? "", subject: mail.subject ?? "", text: mail.text ?? "" });
    done();
  },
}).listen(Number(process.env.SMTP_PORT));

createServer((_request, response) => {
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify(mails));
}).listen(Number(process.env.HTTP_PORT));
