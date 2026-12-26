import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { adminRoute, csvList, parseQuery } from "@/http/route";
import type { PaystackVerifier } from "@/modules/payments/paystack";
import {
  checkContribution,
  contributionListSchema,
  getContribution,
  listContributions,
  supportSummary,
} from "@/modules/support/admin";
import { supportContributions } from "@/database/schema";

/* Support contributions for staff: /v1/admin/support (platform.support.manage). */
export function adminSupportRoutes(
  app: FastifyInstance,
  deps: { paystack: PaystackVerifier | null },
) {
  const tags = ["Admin · Support"];
  const status = z.enum(supportContributions.status.enumValues);
  const refundStatus = z.enum(["pending", "processing", "needs_attention", "failed", "processed"]);
  const timestamp = z.iso.datetime({ offset: true });
  const query = z.object({
    status: csvList,
    search: z.string().max(100).optional(),
    limit: z.coerce.number().int().optional(),
    offset: z.coerce.number().int().optional(),
  });

  adminRoute(app, {
    method: "GET",
    url: "/summary",
    tags,
    permission: "platform.support.manage",
    summary: "Support contribution totals",
    description:
      "Per currency, for the mode Paystack runs in: gross (verified successful contributions), refunded (processed refunds), refunds still in progress (not subtracted) and net. Counts of contributions pending, failed, abandoned and needing review.",
    response: z.object({
      mode: z.enum(["test", "live"]).nullable(),
      totals: z.array(
        z.object({
          currency: z.string(),
          succeeded: z.int(),
          grossMinor: z.int(),
          refundedMinor: z.int(),
          pendingRefundMinor: z.int(),
          netMinor: z.int(),
        }),
      ),
      pending: z.int(),
      failed: z.int(),
      abandoned: z.int(),
      review: z.int(),
    }),
    handler: ({ ctx }) => supportSummary(ctx, deps.paystack?.mode ?? null),
  });

  adminRoute(app, {
    method: "GET",
    url: "/contributions",
    tags,
    permission: "platform.support.manage",
    summary: "List support contributions, newest first",
    description:
      "Filter by `status` (comma-separated or repeated) and `search` (name, email or reference). No email in the list; open a contribution for the contributor's details.",
    query,
    response: z.array(
      z.object({
        id: z.uuid(),
        reference: z.string(),
        fullName: z.string(),
        amountMinor: z.int(),
        currency: z.string(),
        status,
        channel: z.string().nullable(),
        mode: z.string(),
        createdAt: timestamp,
        paidAt: timestamp.nullable(),
        refundedMinor: z.int(),
        pendingRefundMinor: z.int(),
      }),
    ),
    handler: ({ ctx, query: raw }) =>
      listContributions(
        ctx,
        Object.fromEntries(
          Object.entries(parseQuery(query, raw)).filter(([, v]) => v !== undefined),
        ) as z.input<typeof contributionListSchema>,
      ),
  });

  adminRoute(app, {
    method: "GET",
    url: "/contributions/:contributionId",
    uuidParams: ["contributionId"],
    tags,
    permission: "platform.support.manage",
    summary: "Get a contribution with the contributor's details and history",
    description: "Each view of personal details is recorded in the audit log.",
    response: z.object({
      contribution: z.object({
        id: z.uuid(),
        reference: z.string(),
        fullName: z.string(),
        email: z.string(),
        amountMinor: z.int(),
        currency: z.string(),
        status,
        mode: z.string(),
        channel: z.string().nullable(),
        providerTransactionId: z.string().nullable(),
        providerStatus: z.string().nullable(),
        paidAt: timestamp.nullable(),
        lastCheckedAt: timestamp.nullable(),
        privacyNoticeVersion: z.string(),
        consentedAt: timestamp,
        createdAt: timestamp,
        refundedMinor: z.int(),
        pendingRefundMinor: z.int(),
        netMinor: z.int(),
      }),
      refunds: z.array(
        z.object({
          id: z.uuid(),
          providerRefundId: z.string(),
          amountMinor: z.int(),
          currency: z.string(),
          status: refundStatus,
          providerStatus: z.string(),
          refundedAt: timestamp.nullable(),
          createdAt: timestamp,
        }),
      ),
      events: z.array(
        z.object({
          id: z.uuid(),
          eventType: z.string(),
          receivedAt: timestamp,
          processedAt: timestamp.nullable(),
        }),
      ),
      history: z.array(
        z.object({
          id: z.int(),
          occurredAt: timestamp,
          actorKind: z.string(),
          actorEmail: z.string().nullable(),
          action: z.string(),
          data: z.record(z.string(), z.unknown()),
        }),
      ),
    }),
    handler: ({ ctx, params }) => getContribution(ctx, params.contributionId),
  });

  adminRoute(app, {
    method: "POST",
    url: "/contributions/:contributionId/check",
    uuidParams: ["contributionId"],
    tags,
    permission: "platform.support.manage",
    summary: "Check a contribution with Paystack",
    description:
      "Verifies an unfinished contribution and records the refunds Paystack holds for a succeeded one. 503 if Paystack cannot be reached (nothing changes).",
    response: z.object({ status, refunds: z.int() }),
    handler: ({ ctx, params }) => checkContribution(ctx, deps.paystack, params.contributionId),
  });
}
