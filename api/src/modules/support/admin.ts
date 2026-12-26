import { and, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import {
  auditEvents,
  paymentProviderEvents,
  supportContributions,
  supportRefunds,
} from "@/database/schema";
import type { Database } from "@/database/types";
import { recordAudit } from "@/modules/audit/record";
import { PaystackError, type PaystackVerifier } from "@/modules/payments/paystack";
import { AppError, notFound } from "@/shared/errors";
import { containsPattern, id, parseInput } from "@/shared/validation";

import { syncContributionRefunds, verifyContribution } from "./contributions";

/*
 * Staff view of support contributions (platform.support.manage). Opening a
 * contribution shows the contributor's details and is audited. Totals are
 * per currency and come from verified contributions only: gross is what
 * Paystack confirmed, refunded is what Paystack processed, and refunds
 * still in progress are reported separately, never subtracted.
 */

const STATUS = supportContributions.status.enumValues;

export const contributionListSchema = z.strictObject({
  status: z.array(z.enum(STATUS)).optional(),
  /* Name, email or reference; part of any is enough. */
  search: z.string().trim().max(100).optional(),
  limit: z.int().min(1).max(200).default(100),
  offset: z.int().min(0).default(0),
});

/* Refunds per contribution: processed, and still in progress (never subtracted). */
async function refundTotals(db: Database, contributionIds: string[]) {
  const totals = new Map<string, { refundedMinor: number; pendingRefundMinor: number }>();
  if (contributionIds.length === 0) return totals;
  const rows = await db
    .select({
      contributionId: supportRefunds.contributionId,
      refundedMinor: sql<string>`coalesce(sum(${supportRefunds.amountMinor}) filter (where ${supportRefunds.status} = 'processed'), 0)`,
      pendingRefundMinor: sql<string>`coalesce(sum(${supportRefunds.amountMinor}) filter (where ${supportRefunds.status} in ('pending', 'processing', 'needs_attention')), 0)`,
    })
    .from(supportRefunds)
    .where(inArray(supportRefunds.contributionId, contributionIds))
    .groupBy(supportRefunds.contributionId);
  for (const r of rows) {
    totals.set(r.contributionId, {
      refundedMinor: Number(r.refundedMinor),
      pendingRefundMinor: Number(r.pendingRefundMinor),
    });
  }
  return totals;
}

export async function listContributions(ctx: AdminContext, input: unknown = {}) {
  const filter = parseInput(contributionListSchema, input);
  const term = filter.search ? containsPattern(filter.search) : null;
  return adminRead(ctx, "platform.support.manage", async (db) => {
    const rows = await db
      .select({
        id: supportContributions.id,
        reference: supportContributions.reference,
        fullName: supportContributions.fullName,
        amountMinor: supportContributions.amountMinor,
        currency: supportContributions.currency,
        status: supportContributions.status,
        channel: supportContributions.channel,
        mode: supportContributions.mode,
        createdAt: supportContributions.createdAt,
        paidAt: supportContributions.paidAt,
      })
      .from(supportContributions)
      .where(
        and(
          filter.status?.length ? inArray(supportContributions.status, filter.status) : undefined,
          term
            ? or(
                ilike(supportContributions.fullName, term),
                ilike(supportContributions.email, term),
                ilike(supportContributions.reference, term),
              )
            : undefined,
        ),
      )
      .orderBy(desc(supportContributions.createdAt), desc(supportContributions.id))
      .limit(filter.limit)
      .offset(filter.offset);
    const refunds = await refundTotals(
      db,
      rows.map((r) => r.id),
    );
    return rows.map((r) => ({
      ...r,
      ...(refunds.get(r.id) ?? { refundedMinor: 0, pendingRefundMinor: 0 }),
    }));
  });
}

/*
 * Totals for the Support payments page, in the mode Paystack runs in (test
 * contributions on staging never mix with live ones), per currency.
 */
export async function supportSummary(ctx: AdminContext, mode: "test" | "live" | null) {
  return adminRead(ctx, "platform.support.manage", async (db) => {
    const inMode = mode ? eq(supportContributions.mode, mode) : undefined;
    const money = await db
      .select({
        currency: supportContributions.currency,
        succeeded: count(),
        grossMinor: sql<string>`coalesce(sum(${supportContributions.amountMinor}), 0)`,
      })
      .from(supportContributions)
      .where(and(eq(supportContributions.status, "succeeded"), inMode))
      .groupBy(supportContributions.currency);
    const refunds = await db
      .select({
        currency: supportRefunds.currency,
        refundedMinor: sql<string>`coalesce(sum(${supportRefunds.amountMinor}) filter (where ${supportRefunds.status} = 'processed'), 0)`,
        pendingRefundMinor: sql<string>`coalesce(sum(${supportRefunds.amountMinor}) filter (where ${supportRefunds.status} in ('pending', 'processing', 'needs_attention')), 0)`,
      })
      .from(supportRefunds)
      .innerJoin(supportContributions, eq(supportContributions.id, supportRefunds.contributionId))
      .where(inMode)
      .groupBy(supportRefunds.currency);
    const statuses = await db
      .select({ status: supportContributions.status, total: count() })
      .from(supportContributions)
      .where(inMode)
      .groupBy(supportContributions.status);
    const total = (s: (typeof STATUS)[number]) => statuses.find((r) => r.status === s)?.total ?? 0;
    const currencies = [
      ...new Set([...money.map((m) => m.currency), ...refunds.map((r) => r.currency)]),
    ];
    return {
      mode,
      totals: currencies.sort().map((currency) => {
        const m = money.find((r) => r.currency === currency);
        const r = refunds.find((x) => x.currency === currency);
        const grossMinor = Number(m?.grossMinor ?? 0);
        const refundedMinor = Number(r?.refundedMinor ?? 0);
        return {
          currency,
          succeeded: m?.succeeded ?? 0,
          grossMinor,
          refundedMinor,
          pendingRefundMinor: Number(r?.pendingRefundMinor ?? 0),
          netMinor: grossMinor - refundedMinor,
        };
      }),
      pending: total("initializing") + total("pending") + total("unknown"),
      failed: total("failed"),
      abandoned: total("abandoned"),
      review: total("mismatch"),
    };
  });
}

export async function getContribution(ctx: AdminContext, contributionId: unknown) {
  return adminTransaction(ctx, "platform.support.manage", async (tx, actor) => {
    const key = parseInput(id, contributionId);
    const [row] = await tx
      .select()
      .from(supportContributions)
      .where(eq(supportContributions.id, key));
    if (!row) throw notFound("Contribution");
    await recordAudit(tx, actor, {
      action: "support_contribution.viewed",
      entityType: "support_contribution",
      entityId: key,
    });
    const refunds = await tx
      .select({
        id: supportRefunds.id,
        providerRefundId: supportRefunds.providerRefundId,
        amountMinor: supportRefunds.amountMinor,
        currency: supportRefunds.currency,
        status: supportRefunds.status,
        providerStatus: supportRefunds.providerStatus,
        refundedAt: supportRefunds.refundedAt,
        createdAt: supportRefunds.createdAt,
      })
      .from(supportRefunds)
      .where(eq(supportRefunds.contributionId, key))
      .orderBy(desc(supportRefunds.createdAt));
    // Paystack events naming this contribution (charges and disputes; refund
    // events name only the refund, which appears above and in the history).
    const named = [eq(paymentProviderEvents.reference, row.reference)];
    if (row.providerTransactionId) {
      named.push(eq(paymentProviderEvents.providerTransactionId, row.providerTransactionId));
    }
    const events = await tx
      .select({
        id: paymentProviderEvents.id,
        eventType: paymentProviderEvents.eventType,
        receivedAt: paymentProviderEvents.receivedAt,
        processedAt: paymentProviderEvents.processedAt,
      })
      .from(paymentProviderEvents)
      .where(or(...named))
      .orderBy(desc(paymentProviderEvents.receivedAt))
      .limit(50);
    const history = await tx
      .select({
        id: auditEvents.id,
        occurredAt: auditEvents.occurredAt,
        actorKind: auditEvents.actorKind,
        actorEmail: auditEvents.actorEmail,
        action: auditEvents.action,
        data: auditEvents.data,
      })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.entityType, "support_contribution"),
          eq(auditEvents.entityId, key),
          sql`${auditEvents.action} <> 'support_contribution.viewed'`,
        ),
      )
      .orderBy(desc(auditEvents.occurredAt))
      .limit(100);
    const refundedMinor = refunds
      .filter((r) => r.status === "processed")
      .reduce((s, r) => s + r.amountMinor, 0);
    const pendingRefundMinor = refunds
      .filter(
        (r) =>
          r.status === "pending" || r.status === "processing" || r.status === "needs_attention",
      )
      .reduce((s, r) => s + r.amountMinor, 0);
    return {
      contribution: {
        id: row.id,
        reference: row.reference,
        fullName: row.fullName,
        email: row.email,
        amountMinor: row.amountMinor,
        currency: row.currency,
        status: row.status,
        mode: row.mode,
        channel: row.channel,
        providerTransactionId: row.providerTransactionId,
        providerStatus: row.providerStatus,
        paidAt: row.paidAt,
        lastCheckedAt: row.lastCheckedAt,
        privacyNoticeVersion: row.privacyNoticeVersion,
        consentedAt: row.consentedAt,
        createdAt: row.createdAt,
        refundedMinor,
        pendingRefundMinor,
        netMinor: row.status === "succeeded" ? row.amountMinor - refundedMinor : 0,
      },
      refunds,
      events,
      history,
    };
  });
}

/*
 * Staff "Check with Paystack": verifies an unfinished contribution and
 * records the refunds Paystack holds for a succeeded one. Reads Paystack
 * only; if it cannot be reached, nothing is assumed.
 */
export async function checkContribution(
  ctx: AdminContext,
  paystack: PaystackVerifier | null,
  contributionId: unknown,
  now = new Date(),
) {
  const key = parseInput(id, contributionId);
  return adminRead(ctx, "platform.support.manage", async (db) => {
    if (!paystack) throw new AppError("unavailable", "Paystack is not configured.");
    const [row] = await db
      .select()
      .from(supportContributions)
      .where(eq(supportContributions.id, key));
    if (!row) throw notFound("Contribution");
    try {
      let status = row.status;
      if (status !== "succeeded") status = await verifyContribution(db, paystack, row, now);
      let refunds = 0;
      if (status === "succeeded") {
        const [current] = await db
          .select()
          .from(supportContributions)
          .where(eq(supportContributions.id, key));
        refunds = await syncContributionRefunds(db, paystack, current, now);
      }
      await recordAudit(db, ctx.actor!, {
        action: "support_contribution.checked",
        entityType: "support_contribution",
        entityId: key,
        data: { status, refunds },
      });
      return { status, refunds };
    } catch (error) {
      if (error instanceof PaystackError) {
        throw new AppError(
          "unavailable",
          "Paystack couldn’t be reached. Nothing was changed; try again shortly.",
        );
      }
      throw error;
    }
  });
}
