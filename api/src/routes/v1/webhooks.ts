import type { FastifyInstance } from "fastify";

import type { Database } from "@/database/types";
import type { PaystackClient } from "@/modules/payments/paystack";
import { processEvent, storeEvent } from "@/modules/payments/webhooks";
import { loggableError } from "@/shared/safe-error";

/*
 * Inbound provider webhooks, in their own plugin scope: a raw-body JSON
 * parser (the signature covers the exact bytes), a small body limit, no
 * browser origins and no administrator authentication. Only a valid
 * signature gets an event stored; the reply is sent before processing, and
 * shutdown waits for processing already under way.
 */
const WEBHOOK_BODY_LIMIT = 64 * 1024;

export function webhookRoutes(
  app: FastifyInstance,
  deps: { db: Database; paystack: PaystackClient | null },
) {
  const processing = new Set<Promise<void>>();
  app.addHook("onClose", async () => {
    await Promise.all(processing);
  });

  app.removeAllContentTypeParsers();
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer", bodyLimit: WEBHOOK_BODY_LIMIT },
    (_request, body, done) => done(null, body),
  );

  app.post(
    "/paystack",
    { schema: { hide: true }, bodyLimit: WEBHOOK_BODY_LIMIT },
    async (request, reply) => {
      const { paystack, db } = deps;
      if (!paystack) return reply.code(404).send();
      const raw = request.body;
      // Which of Paystack's two signature headers it sends (names only): shows
      // when moving to the timestamped one is safe (docs/operations.md).
      const signatures = ["paystack-signature", "x-paystack-signature"].filter(
        (name) => name in request.headers,
      );
      if (!Buffer.isBuffer(raw) || !paystack.verifyWebhook(request.headers, raw)) {
        request.log.warn({ webhook: "paystack", signatures }, "webhook signature rejected");
        return reply.code(401).send();
      }
      request.log.info({ webhook: "paystack", signatures }, "webhook accepted");
      let body: unknown;
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch {
        return reply.code(400).send();
      }
      const event = await storeEvent(db, body, raw);
      void reply.code(200).send();
      if (event) {
        // After the reply; failures stay on the event for the reconciliation run.
        const run = new Promise((resolve) => setImmediate(resolve))
          .then(() => processEvent(db, paystack, event))
          .catch((error: unknown) =>
            request.log.error(
              { error: loggableError(error), eventId: event.id },
              "webhook processing failed",
            ),
          )
          .finally(() => processing.delete(run));
        processing.add(run);
      }
      return reply;
    },
  );
}
