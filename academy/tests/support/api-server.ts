import { createServer } from "node:http";

import { answer, API_PORT, API_PREFIX, API_URL, initialState } from "./api";

/*
 * The simulated API as the site's own server sees it: one small local
 * server, started before all tests (Playwright's global setup). It is shared
 * by every test, so only server-answers.spec.ts, which runs alone, may
 * change what it says.
 */
type ServerAnswers = Partial<ReturnType<typeof initialState>> & {
  /* Requests wait while true, to look at loading states. */
  hold?: boolean;
};

const CONTROL = "/test/answers";

/* Replaces the answers; without any, back to the usual ones. */
export async function setServerAnswers(answers: ServerAnswers = {}) {
  await fetch(API_URL + CONTROL, {
    method: "PUT",
    body: JSON.stringify(answers),
  });
}

export default async function startApiServer() {
  let current: ServerAnswers = {};
  let waiting: (() => void)[] = [];

  const server = createServer(async (request, response) => {
    if (request.url === CONTROL) {
      let body = "";
      for await (const chunk of request) body += chunk;
      current = JSON.parse(body);
      if (!current.hold) {
        waiting.forEach((release) => release());
        waiting = [];
      }
      return response.end();
    }
    if (current.hold)
      await new Promise<void>((release) => waiting.push(release));
    const { status, body } = answer(
      { ...initialState(), ...current },
      request.method ?? "GET",
      new URL(request.url ?? "/", API_URL).pathname.replace(API_PREFIX, ""),
      request.headers.authorization,
    );
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve, reject) =>
    server.once("error", reject).listen(API_PORT, resolve),
  );
  return () => {
    server.close();
    server.closeAllConnections();
  };
}
