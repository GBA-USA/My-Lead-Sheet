import { createServer, type IncomingHttpHeaders } from "node:http";

export interface MockMail {
  headers: IncomingHttpHeaders;
  from: string;
  to: string[];
  subject: string;
  text: string;
  /** What the mock answered. Only a 200 is a mail someone would get. */
  status: number;
  receivedAt: number;
  /** When the whole answer was read by a sender still on the line. 0 until then, and for good when the sender hung up. */
  answeredAt: number;
}

const WAIT_MS = 5000;

/** The code in a mail's subject, with its spaces taken out: "493 201 is your ..." is 493201. "" when it starts with none. */
export const codeIn = (mail: Pick<MockMail, "subject">) => /^\d[\d ]*\d/.exec(mail.subject)?.[0].replaceAll(" ", "") ?? "";

/**
 * A stand-in for Resend's send-email route, for checks and local dev only. It never sends a mail and never talks to
 * Resend. Like Resend it refuses a request with no key (401), no User-Agent (403) or a missing field (422).
 */
export async function startMockResend() {
  const mails: MockMail[] = [];
  const state = { delayMs: 0, failStatus: 0 };

  const refusal = (headers: IncomingHttpHeaders, mail: Partial<MockMail>) => {
    if (state.failStatus) return state.failStatus;
    if (!/^Bearer \S+$/.test(headers.authorization ?? "")) return 401;
    if (!headers["user-agent"]) return 403;
    const complete =
      [mail.from, mail.subject, mail.text].every((field) => typeof field === "string" && field) && Array.isArray(mail.to) && mail.to.length > 0;
    return complete ? 0 : 422;
  };

  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    if (request.method !== "POST" || request.url !== "/emails") {
      response.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Partial<MockMail>;
    const status = refusal(request.headers, body) || 200;
    const mail = { ...body, headers: request.headers, status, receivedAt: Date.now(), answeredAt: 0 } as MockMail;
    mails.push(mail);
    if (state.delayMs) await new Promise((done) => setTimeout(done, state.delayMs));
    if (response.destroyed) return;
    response.writeHead(status, { "content-type": "application/json" });
    response.end(
      JSON.stringify(status === 200 ? { id: crypto.randomUUID() } : { statusCode: status, name: "mock_refusal" }),
      () => (mail.answeredAt = Date.now()),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}/emails`;

  const sentTo = (to: string) => mails.filter((mail) => mail.status === 200 && mail.answeredAt > 0 && mail.to.includes(to));
  return {
    url,
    /** Every request, refused ones too, oldest first. */
    mails,
    sentTo,
    /** The latest mail to an address, once at least `count` have come. Waits up to 5 seconds. */
    async mailTo(to: string, count = 1): Promise<MockMail> {
      for (const end = Date.now() + WAIT_MS; ; await new Promise((done) => setTimeout(done, 10))) {
        const sent = sentTo(to);
        if (sent.length >= count) return sent.at(-1)!;
        if (Date.now() > end)
          throw new Error(
            `mock-resend: ${sent.length} of ${count} mails to ${to} came in ${WAIT_MS} ms (answers so far: ${mails.map((mail) => mail.status).join(", ") || "none"})`,
          );
      }
    },
    /** How long each answer is held back. */
    delayMs(ms: number) {
      state.delayMs = ms;
    },
    /** Answers every request with this status. 0 goes back to normal. */
    failWith(status: number) {
      state.failStatus = status;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

if (import.meta.main) {
  const mock = await startMockResend();
  console.log(`Mock Resend at ${mock.url}. Run the Worker with:`);
  console.log(`  --var MAIL_API_URL:${mock.url} --var "MAIL_FROM:Local <local@app.test>" --var RESEND_API_KEY:local-dev-key`);
  let shown = 0;
  setInterval(() => {
    for (; shown < mock.mails.length; shown += 1) console.log(`to ${mock.mails[shown].to.join(", ")}: ${mock.mails[shown].subject}`);
  }, 200);
}
