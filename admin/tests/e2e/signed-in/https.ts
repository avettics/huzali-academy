import { readFileSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:https";

/*
 * HTTPS in front of the test servers, as in production: the app's content
 * security policy upgrades every request to HTTPS, which Safari applies to
 * localhost as well.
 *
 *   node tests/e2e/signed-in/https.ts <certificate folder> <https port>:<http port> …
 */
const [folder, ...ports] = process.argv.slice(2);
const tls = { key: readFileSync(`${folder}/key.pem`), cert: readFileSync(`${folder}/cert.pem`) };

for (const [from, to] of ports.map((pair) => pair.split(":").map(Number))) {
  createServer(tls, (incoming, outgoing) => {
    const upstream = request(
      {
        host: "127.0.0.1",
        port: to,
        method: incoming.method,
        path: incoming.url,
        headers: { ...incoming.headers, "x-forwarded-proto": "https", "x-forwarded-host": incoming.headers.host },
      },
      (response) => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(outgoing);
      },
    );
    // A connection dropped on one side is dropped on the other.
    upstream.on("error", () => outgoing.destroy());
    outgoing.on("close", () => upstream.destroy());
    incoming.pipe(upstream);
  }).listen(from, "127.0.0.1");
}
