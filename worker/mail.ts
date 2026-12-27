import { hasPepper } from "./auth-password";

export type Mail = { to: string; subject: string; text: string };
export type MailEnv = { RESEND_API_KEY?: string; MAIL_FROM?: string; MAIL_API_URL?: string };

/** The mail service refuses (403) a request with no User-Agent, and a Worker's fetch adds none. */
const USER_AGENT = "rooms-worker/1.0";
const GIVE_UP_MS = 15_000;

/** The sender for this Worker, or null when a var or the secret is missing. It never throws: a failed send is logged with its status only, never the address, the code or the key. */
export function mailer(env: MailEnv): ((mail: Mail) => Promise<void>) | null {
  const { RESEND_API_KEY: key, MAIL_FROM: from, MAIL_API_URL: url } = env;
  if (!key || !from || !url) return null;
  return async (mail) => {
    try {
      const reply = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "User-Agent": USER_AGENT },
        body: JSON.stringify({ from, to: [mail.to], subject: mail.subject, text: mail.text }),
        signal: AbortSignal.timeout(GIVE_UP_MS),
      });
      await reply.body?.cancel();
      if (!reply.ok) console.error("mail-failed", reply.status);
    } catch {
      console.error("mail-failed", "no-answer");
    }
  };
}

/** Whether this server signs people up by email: it can send mail and it can store a password. */
export const mailReady = (env: MailEnv & { PASSWORD_PEPPER?: string }) => mailer(env) !== null && hasPepper(env);

/** The app's name, from the sender's display name (the text before `<`). "" for a bare address. */
const appName = (from: string) => (from.includes("<") ? from.slice(0, from.indexOf("<")).replaceAll('"', "").trim() : "");

/** A code in two halves, as the mail shows it: 493201 is "493 201". */
const spaced = (code: string) => `${code.slice(0, code.length / 2)} ${code.slice(code.length / 2)}`;

const IGNORE = "If you did not ask for this, you can ignore this mail.";

const codeMail = (from: string, to: string, code: string, use: string): Mail => ({
  to,
  subject: [spaced(code), "is your", appName(from), "code"].filter(Boolean).join(" "),
  text: `${spaced(code)}\n\nType this code in ${appName(from) || "the app"} to ${use}. It works for 15 minutes.\n\n${IGNORE}\n`,
});

/** The three mails. Plain text only, and none holds a name, an @name or anything else a player typed. */
export const confirmMail = (from: string, to: string, code: string) => codeMail(from, to, code, "confirm your email address");
export const resetMail = (from: string, to: string, code: string) => codeMail(from, to, code, "set a new password");
export const haveAccountMail = (from: string, to: string): Mail => {
  const where = appName(from) && ` on ${appName(from)}`;
  return {
    to,
    subject: `You already have an account${where}`,
    text: `Someone asked to use this email address for an account${where}. It is already on one, so nothing was changed.\n\nIf that was you, sign in with this email address and your password.\n\n${IGNORE}\n`,
  };
};
