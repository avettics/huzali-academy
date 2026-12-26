import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { Database } from "@/database/types";
import { publicRoute } from "@/http/route";
import type { PaystackClient } from "@/modules/payments/paystack";
import {
  contributionSchema,
  contributionStatus,
  startContribution,
  supportForm,
} from "@/modules/support/contributions";

/*
 * Public Support API (/v1/public/academy/support), used by huzali.academy/support.
 * No account is needed. Starting a contribution and checking one are
 * rate-limited per client. The amount is checked here; Paystack must then
 * confirm exactly that amount before a contribution counts.
 */

const publicState = z.enum(["succeeded", "pending", "failed", "cancelled"]);

export function publicSupportRoutes(
  app: FastifyInstance,
  db: Database,
  paystack: PaystackClient | null = null,
) {
  const tags = ["Public · Support"];
  const clientOf = (request: { ip: string }) => request.ip;

  publicRoute(app, {
    method: "GET",
    url: "/form",
    tags,
    summary: "Whether contributions are open, with the amounts and privacy notice to show",
    description:
      "`available` is false while support is switched off, checkout is paused, Paystack is not configured or no privacy notice is set. Amounts are in minor units (KES cents).",
    response: z.strictObject({
      available: z.boolean(),
      currency: z.string(),
      minimumMinor: z.int(),
      maximumMinor: z.int(),
      presetAmountsMinor: z.array(z.int()),
      message: z.string().nullable(),
      privacyNotice: z.strictObject({ version: z.string(), url: z.string() }).nullable(),
    }),
    handler: async ({ reply }) => {
      reply.header("cache-control", "public, max-age=60");
      return supportForm(db, paystack);
    },
  });

  publicRoute(app, {
    method: "POST",
    url: "/contributions",
    tags,
    status: 201,
    summary: "Start a contribution",
    description:
      "Creates a contribution and returns the Paystack checkout address to send the browser to. Idempotent through `submissionKey`: the same form returns the same contribution (and its checkout while fresh). 503 while contributions are unavailable.",
    body: contributionSchema,
    response: z.strictObject({
      reference: z.string(),
      checkoutUrl: z.string().nullable(),
      status: publicState,
    }),
    handler: async ({ request, reply, body }) => {
      reply.header("cache-control", "no-store");
      return startContribution({ db, clientId: clientOf(request), paystack }, body);
    },
  });

  publicRoute(app, {
    method: "GET",
    url: "/contributions/:reference",
    tags,
    summary: "Check a contribution",
    description:
      "The outcome of a contribution, verified with Paystack while it is open (for example on return from checkout). The return redirect itself is never treated as proof of payment. No personal details.",
    response: z.strictObject({
      reference: z.string(),
      status: publicState,
      amountMinor: z.int(),
      currency: z.string(),
    }),
    handler: async ({ request, reply, params }) => {
      reply.header("cache-control", "no-store");
      return contributionStatus({ db, clientId: clientOf(request), paystack }, params.reference);
    },
  });
}
