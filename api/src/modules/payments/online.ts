import { randomBytes } from "node:crypto";

import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

import {
  applications,
  feeObligations,
  intakeOfferings,
  intakes,
  paymentAttempts,
  payments,
  reconciliationIssues,
} from "@/database/schema";
import type { Database } from "@/database/types";
import { recordAudit, type AuditActor } from "@/modules/audit/record";
import { allocatePayment, amountDue } from "@/modules/finance/obligations";
import { getSetting } from "@/modules/settings/settings";
import { AppError, conflict, isAppError, translateDbErrors } from "@/shared/errors";

import { holdBlocksPayment, paymentHold, type PaymentHold } from "./hold";
import {
  PaystackError,
  type PaystackClient,
  type PaystackVerifier,
  type VerifiedTransaction,
} from "./paystack";

/*
 * Online payment of an application's registration fee through Paystack
 * hosted checkout.
 *
 * A payment becomes real only when Paystack's verify endpoint reports a
 * successful transaction for our reference, for exactly the amount and
 * currency we asked for, in the mode we run in. Redirects, webhooks and
 * anything the applicant says only prompt a verification. Money that
 * arrives in any unexpected way is still recorded, with an issue for staff,
 * never discarded.
 */

type Attempt = typeof paymentAttempts.$inferSelect;
type ApplicationRow = typeof applications.$inferSelect;

export const OPEN_ATTEMPT_STATUSES = ["initializing", "pending", "unknown"] as const;
/* Application statuses that may still pay their registration fee. */
export const PAYABLE_APPLICATION_STATUSES: string[] = [
  "submitted",
  "under_review",
  "waitlisted",
  "accepted",
];

/* A checkout created this recently is offered again instead of making a new one. */
export const CHECKOUT_REUSE_MS = 30 * 60_000;
/* An attempt unresolved for this long is abandoned (unless Paystack reports success). */
export const GIVE_UP_MS = 48 * 3_600_000;
/* An attempt Paystack never heard of is abandoned after this long. */
export const NOT_FOUND_GRACE_MS = 30 * 60_000;
/*
 * A checkout Paystack reported as abandoned or failed may still be paid
 * later: the payer can return to the same page or retry another card or
 * phone. Such attempts stay watched until this long after creation.
 */
const WATCHED_ATTEMPT_STATUSES = ["abandoned", "failed"] as const;

export const nextCheck = (now: Date, checks: number) =>
  new Date(now.getTime() + Math.min(5 * 60_000 * 2 ** Math.min(checks, 10), 6 * 3_600_000));

/* Our transaction reference: letters, digits and "-" only (Paystack allows -, ., =). */
function newPaymentReference(applicationReference: string) {
  const suffix = randomBytes(8).toString("hex").toUpperCase();
  return `${applicationReference.replace(/[^A-Za-z0-9]/g, "")}-${suffix}`;
}

/* Paystack's channel name as our payment method. */
function methodFor(channel: string | null) {
  switch (channel) {
    case "card":
      return "card" as const;
    case "mobile_money":
      return "mobile_money" as const;
    case "bank_transfer":
      return "bank_transfer" as const;
    default:
      return "other" as const;
  }
}

const unavailable = (
  message = "Online payment is temporarily unavailable. Please try again later.",
) => new AppError("unavailable", message);

async function registrationObligation(db: Database, applicationId: string) {
  const [obligation] = await db
    .select()
    .from(feeObligations)
    .where(
      and(eq(feeObligations.applicationId, applicationId), eq(feeObligations.kind, "registration")),
    );
  return obligation ?? null;
}

async function latestAttempt(db: Database, applicationId: string) {
  const [attempt] = await db
    .select()
    .from(paymentAttempts)
    .where(eq(paymentAttempts.applicationId, applicationId))
    .orderBy(desc(paymentAttempts.createdAt))
    .limit(1);
  return attempt ?? null;
}

async function openAttempt(db: Database, obligationId: string) {
  const [attempt] = await db
    .select()
    .from(paymentAttempts)
    .where(
      and(
        eq(paymentAttempts.obligationId, obligationId),
        inArray(paymentAttempts.status, [...OPEN_ATTEMPT_STATUSES]),
      ),
    );
  return attempt ?? null;
}

/*
 * When the applicant must have paid by: submission plus the payment window,
 * or, when staff reopened payment after a refund, the reopening plus the
 * window (whichever is later).
 */
export async function paymentDueAt(
  db: Database,
  application: Pick<ApplicationRow, "id" | "submittedAt">,
  hold?: PaymentHold,
) {
  const hours = await getSetting(db, "applications.paymentWindowHours");
  const window = hours * 3_600_000;
  const due = application.submittedAt.getTime() + window;
  const current = hold ?? (await paymentHold(db, application.id));
  return new Date(
    current.state === "reopened" ? Math.max(due, current.reopenedAt.getTime() + window) : due,
  );
}

/* Whether the intake and programme still accept payment (not closed or suspended by staff). */
async function offeringTakesPayment(db: Database, offeringId: string) {
  const [row] = await db
    .select({ intake: intakes.status, offering: intakeOfferings.status })
    .from(intakeOfferings)
    .innerJoin(intakes, eq(intakes.id, intakeOfferings.intakeId))
    .where(eq(intakeOfferings.id, offeringId));
  return row?.intake === "published" && row.offering === "open";
}

export type PaymentState =
  "not_required" | "unpaid" | "processing" | "review" | "unsuccessful" | "paid";

/* What the applicant sees about paying: where things stand and whether they can pay now. */
export async function applicantPayment(
  db: Database,
  application: ApplicationRow,
  paystack: PaystackClient | null,
  now = new Date(),
) {
  const obligation = await registrationObligation(db, application.id);
  const hold = await paymentHold(db, application.id);
  const dueAt = await paymentDueAt(db, application, hold);
  if (!obligation || obligation.status !== "outstanding") {
    return {
      state: (obligation?.status === "settled" ? "paid" : "not_required") as PaymentState,
      canPay: false,
      unavailable: false,
      dueAt: null,
    };
  }
  const attempt = await latestAttempt(db, application.id);
  // The fee is outstanding here: a succeeded attempt means it was refunded.
  const state: PaymentState = holdBlocksPayment(hold)
    ? "review"
    : !attempt
      ? "unpaid"
      : (OPEN_ATTEMPT_STATUSES as readonly string[]).includes(attempt.status)
        ? "processing"
        : attempt.status === "mismatch"
          ? "review"
          : attempt.status === "succeeded"
            ? "unpaid"
            : "unsuccessful";
  const eligible =
    PAYABLE_APPLICATION_STATUSES.includes(application.status) &&
    application.redactedAt === null &&
    state !== "review" &&
    now < dueAt &&
    (await offeringTakesPayment(db, application.offeringId));
  const offline = !paystack || (await getSetting(db, "payments.checkoutPaused"));
  return {
    state,
    canPay: eligible && !offline,
    /* Payment would be possible but the provider is switched off or paused. */
    unavailable: eligible && offline,
    dueAt: PAYABLE_APPLICATION_STATUSES.includes(application.status) ? dueAt.toISOString() : null,
  };
}

/* Opens an issue for staff (once per kind and attempt). */
async function raiseIssue(
  tx: Database,
  attempt: Attempt,
  kind: typeof reconciliationIssues.$inferInsert.kind,
  details: Record<string, unknown>,
  paymentId: string | null = null,
) {
  const [issue] = await tx
    .insert(reconciliationIssues)
    .values({
      kind,
      applicationId: attempt.applicationId,
      paymentAttemptId: attempt.id,
      paymentId,
      details,
    })
    .onConflictDoNothing()
    .returning({ id: reconciliationIssues.id });
  if (issue) {
    await recordAudit(tx, "system", {
      action: "reconciliation_issue.opened",
      entityType: "reconciliation_issue",
      entityId: issue.id,
      data: { kind, paymentAttemptId: attempt.id, paymentId },
    });
  }
}

/*
 * Applies a verified successful transaction: records the payment and
 * allocates it, once. Runs in one transaction under a lock on the attempt,
 * so repeated or concurrent verifications change nothing.
 */
async function applySuccess(
  db: Database,
  attemptId: string,
  transaction: VerifiedTransaction,
  mode: "test" | "live",
  now: Date,
) {
  return db.transaction(async (tx) => {
    const [attempt] = await tx
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.id, attemptId))
      .for("update");
    if (attempt.status === "succeeded") return attempt.status;

    const details = {
      expected: { amountMinor: attempt.amountMinor, currency: attempt.currency, mode },
      reported: {
        amountMinor: transaction.amountMinor,
        currency: transaction.currency,
        mode: transaction.domain,
        transactionId: transaction.id,
      },
    };
    const mismatch =
      transaction.domain !== mode
        ? ("mode_mismatch" as const)
        : transaction.currency !== attempt.currency
          ? ("currency_mismatch" as const)
          : transaction.amountMinor !== attempt.amountMinor
            ? ("amount_mismatch" as const)
            : null;
    if (mismatch || transaction.reference !== attempt.reference) {
      await tx
        .update(paymentAttempts)
        .set({
          status: "mismatch",
          providerStatus: transaction.status,
          channel: transaction.channel,
          resolvedAt: now,
          lastCheckedAt: now,
          nextCheckAt: null,
        })
        .where(eq(paymentAttempts.id, attempt.id));
      await raiseIssue(tx, attempt, mismatch ?? "amount_mismatch", details);
      return "mismatch" as const;
    }

    const [application] = await tx
      .select()
      .from(applications)
      .where(eq(applications.id, attempt.applicationId))
      .for("update");
    const [payment] = await tx
      .insert(payments)
      .values({
        applicationId: attempt.applicationId,
        amountMinor: transaction.amountMinor,
        currency: transaction.currency,
        method: methodFor(transaction.channel),
        providerReference: attempt.reference,
        source: "provider",
        status: "confirmed",
        provider: "paystack",
        providerTransactionId: transaction.id,
        paymentAttemptId: attempt.id,
        receivedAt: transaction.paidAt ?? now,
        verifiedAt: now,
      })
      .returning();
    const allocations = await allocatePayment(tx, payment.id);
    await tx
      .update(paymentAttempts)
      .set({
        status: "succeeded",
        providerTransactionId: transaction.id,
        providerStatus: transaction.status,
        channel: transaction.channel,
        resolvedAt: now,
        lastCheckedAt: now,
        nextCheckAt: null,
      })
      .where(eq(paymentAttempts.id, attempt.id));
    await recordAudit(tx, "system", {
      action: "payment.received",
      entityType: "payment",
      entityId: payment.id,
      data: {
        applicationId: attempt.applicationId,
        paymentAttemptId: attempt.id,
        provider: "paystack",
        method: payment.method,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        allocations,
      },
    });

    const closed =
      !PAYABLE_APPLICATION_STATUSES.includes(application.status) ||
      !(await offeringTakesPayment(tx, application.offeringId));
    if (closed) {
      await raiseIssue(
        tx,
        attempt,
        "paid_after_close",
        { applicationStatus: application.status, allocated: allocations.length > 0 },
        payment.id,
      );
    } else if (allocations.length === 0) {
      await raiseIssue(
        tx,
        attempt,
        "duplicate_success",
        { transactionId: transaction.id },
        payment.id,
      );
    }
    return "succeeded" as const;
  });
}

async function markAttempt(db: Database, attempt: Attempt, set: Partial<Attempt>) {
  // Never overwrites a success recorded concurrently.
  await db
    .update(paymentAttempts)
    .set(set)
    .where(and(eq(paymentAttempts.id, attempt.id), sql`${paymentAttempts.status} <> 'succeeded'`));
}

/*
 * Asks Paystack about an attempt and records what it says. Returns the
 * attempt's resulting status. Paystack being unreachable leaves the
 * attempt as it was, to be checked again later.
 */
export async function verifyAttempt(
  db: Database,
  paystack: PaystackVerifier,
  attempt: Attempt,
  now = new Date(),
  /* Rethrow when Paystack cannot be reached, instead of leaving the attempt as it was. */
  { strict = false } = {},
): Promise<Attempt["status"]> {
  if (attempt.status === "succeeded") return attempt.status;
  if (attempt.mode !== paystack.mode) return attempt.status;
  const checks = attempt.checkCount + 1;
  let transaction: VerifiedTransaction | null;
  try {
    transaction = await paystack.verify(attempt.reference);
  } catch (error) {
    if (!(error instanceof PaystackError)) throw error;
    await markAttempt(db, attempt, {
      lastCheckedAt: now,
      checkCount: checks,
      nextCheckAt: nextCheck(now, checks),
    });
    if (strict) throw error;
    return attempt.status;
  }
  const age = now.getTime() - attempt.createdAt.getTime();
  const open = (OPEN_ATTEMPT_STATUSES as readonly string[]).includes(attempt.status);

  if (!transaction) {
    // Paystack has no such transaction: the checkout was never created, or not yet.
    const giveUp = attempt.status === "pending" ? age > GIVE_UP_MS : age > NOT_FOUND_GRACE_MS;
    const status = open && giveUp ? "abandoned" : attempt.status;
    await markAttempt(db, attempt, {
      status,
      lastCheckedAt: now,
      checkCount: checks,
      nextCheckAt: status === "abandoned" || !open ? null : nextCheck(now, checks),
      resolvedAt: status === "abandoned" ? now : attempt.resolvedAt,
    });
    return status;
  }

  if (transaction.status === "success") {
    return applySuccess(db, attempt.id, transaction, paystack.mode, now);
  }

  let status: Attempt["status"] = attempt.status;
  if (transaction.status === "failed" || transaction.status === "reversed") status = "failed";
  else if (open && age > GIVE_UP_MS) status = "abandoned";
  // Paystack reports a checkout opened but never paid as "abandoned" (seen in
  // test mode). Once its link is no longer reused, the applicant may start a
  // fresh checkout; a late payment on the old link is still recorded once.
  else if (open && transaction.status === "abandoned" && age > CHECKOUT_REUSE_MS) {
    status = "abandoned";
  } else if (open) status = "pending";
  const resolved = !(OPEN_ATTEMPT_STATUSES as readonly string[]).includes(status);
  // A checkout that was handed out can still be paid after Paystack reported
  // it abandoned or failed, so it is checked again until the give-up time.
  const watched = resolved && attempt.checkoutUrl !== null && age <= GIVE_UP_MS;
  await markAttempt(db, attempt, {
    status,
    providerStatus: transaction.status,
    channel: transaction.channel,
    lastCheckedAt: now,
    checkCount: checks,
    nextCheckAt: !resolved || watched ? nextCheck(now, checks) : null,
    resolvedAt: resolved ? (attempt.resolvedAt ?? now) : null,
  });
  return status;
}

export type CheckoutResult = { status: "redirect"; checkoutUrl: string } | { status: "paid" };

/*
 * Starts (or resumes) hosted checkout for an application's registration
 * fee. The amount is what is still owed on the fee charged at application
 * (all of it, unless part was paid and refunded), never from the browser. At most one attempt is open per fee: an open attempt is
 * reused while fresh, otherwise verified with Paystack before a new one is
 * made, so an applicant cannot be charged twice by retrying.
 */
export async function startCheckout(
  db: Database,
  paystack: PaystackClient | null,
  application: ApplicationRow,
  now = new Date(),
): Promise<CheckoutResult> {
  const obligation = await registrationObligation(db, application.id);
  if (obligation?.status === "settled") return { status: "paid" };
  if (!obligation || obligation.status !== "outstanding") {
    throw conflict("There is no registration fee to pay for this application.", {
      reason: "nothing_to_pay",
    });
  }
  // Only what is still owed is charged: after a partial refund, the refunded part.
  const dueMinor = await amountDue(db, obligation);
  if (dueMinor <= 0) {
    throw conflict("There is no registration fee to pay for this application.", {
      reason: "nothing_to_pay",
    });
  }
  if (!PAYABLE_APPLICATION_STATUSES.includes(application.status)) {
    throw conflict("This application is closed, so it can no longer be paid for.", {
      reason: "closed",
    });
  }
  if (!paystack || (await getSetting(db, "payments.checkoutPaused"))) throw unavailable();

  const existing = await openAttempt(db, obligation.id);
  if (existing) {
    const fresh = now.getTime() - existing.createdAt.getTime() < CHECKOUT_REUSE_MS;
    if (existing.status === "pending" && existing.checkoutUrl && fresh) {
      return { status: "redirect", checkoutUrl: existing.checkoutUrl };
    }
    const status = await verifyAttempt(db, paystack, existing, now);
    if (status === "succeeded") return { status: "paid" };
    if ((OPEN_ATTEMPT_STATUSES as readonly string[]).includes(status)) {
      throw conflict(
        "We are still confirming your last payment attempt. Please check again in a few minutes.",
        { reason: "payment_processing" },
      );
    }
    if (status === "mismatch") {
      throw conflict("The Academy is reviewing your payment and will contact you.", {
        reason: "payment_review",
      });
    }
  }

  // Earlier checkouts for this fee that may still be paid are confirmed with
  // Paystack first. If Paystack cannot be reached, no new checkout is made.
  const watched = await db
    .select()
    .from(paymentAttempts)
    .where(
      and(
        eq(paymentAttempts.obligationId, obligation.id),
        inArray(paymentAttempts.status, [...WATCHED_ATTEMPT_STATUSES]),
        isNotNull(paymentAttempts.nextCheckAt),
        eq(paymentAttempts.mode, paystack.mode),
      ),
    );
  for (const earlier of watched) {
    let status: Attempt["status"];
    try {
      status = await verifyAttempt(db, paystack, earlier, now, { strict: true });
    } catch (error) {
      if (!(error instanceof PaystackError)) throw error;
      throw unavailable(
        "We couldn't confirm your earlier payment attempt just now. Nothing new has been charged. Please try again shortly.",
      );
    }
    if (status === "succeeded") return { status: "paid" };
  }

  const [review] = await db
    .select({ id: paymentAttempts.id })
    .from(paymentAttempts)
    .where(
      and(eq(paymentAttempts.obligationId, obligation.id), eq(paymentAttempts.status, "mismatch")),
    )
    .limit(1);
  const hold = await paymentHold(db, application.id);
  if (review || holdBlocksPayment(hold)) {
    throw conflict("The Academy is reviewing your payment and will contact you.", {
      reason: "payment_review",
    });
  }

  if (now >= (await paymentDueAt(db, application, hold))) {
    throw conflict("The time to pay the registration fee for this application has ended.", {
      reason: "payment_window_ended",
    });
  }
  if (!(await offeringTakesPayment(db, application.offeringId))) {
    throw conflict(
      "This programme is not taking payments at the moment. Please contact the Academy.",
      {
        reason: "closed",
      },
    );
  }

  let attempt: Attempt;
  try {
    [attempt] = await translateDbErrors(() =>
      db
        .insert(paymentAttempts)
        .values({
          applicationId: application.id,
          obligationId: obligation.id,
          provider: "paystack",
          mode: paystack.mode,
          reference: newPaymentReference(application.reference),
          amountMinor: dueMinor,
          currency: obligation.currency,
          nextCheckAt: new Date(now.getTime() + 5 * 60_000),
          createdAt: now,
          updatedAt: now,
        })
        .returning(),
    );
  } catch (error) {
    if (
      isAppError(error, "conflict") &&
      error.details?.constraint === "payment_attempts_one_open_per_obligation"
    ) {
      throw conflict("A payment is already being started. Please wait a moment and try again.", {
        reason: "payment_processing",
      });
    }
    throw error;
  }

  const channels = await getSetting(db, "payments.checkoutChannels");
  try {
    const result = await paystack.initialize({
      email: application.email!,
      amountMinor: attempt.amountMinor,
      currency: attempt.currency,
      reference: attempt.reference,
      channels,
      metadata: { applicationReference: application.reference, paymentAttemptId: attempt.id },
    });
    if (result.reference !== attempt.reference || !paystack.isCheckoutUrl(result.checkoutUrl)) {
      // A checkout may exist but we will not send anyone to an unexpected address.
      await markAttempt(db, attempt, { status: "unknown", nextCheckAt: nextCheck(now, 0) });
      throw unavailable();
    }
    await markAttempt(db, attempt, { status: "pending", checkoutUrl: result.checkoutUrl });
    return { status: "redirect", checkoutUrl: result.checkoutUrl };
  } catch (error) {
    if (!(error instanceof PaystackError)) throw error;
    if (error.kind === "rejected") {
      await markAttempt(db, attempt, { status: "failed", resolvedAt: now, nextCheckAt: null });
    } else {
      await markAttempt(db, attempt, {
        status: "unknown",
        nextCheckAt: new Date(now.getTime() + 2 * 60_000),
      });
    }
    throw unavailable(
      "We couldn't start the payment just now. Nothing has been charged. Please try again shortly.",
    );
  }
}

/* Verifies the application's open attempt, if any (the applicant returning from checkout). */
export async function refreshPayment(
  db: Database,
  paystack: PaystackVerifier | null,
  applicationId: string,
  now = new Date(),
) {
  if (!paystack) return;
  const [attempt] = await db
    .select()
    .from(paymentAttempts)
    .where(
      and(
        eq(paymentAttempts.applicationId, applicationId),
        inArray(paymentAttempts.status, [...OPEN_ATTEMPT_STATUSES]),
      ),
    );
  if (attempt) await verifyAttempt(db, paystack, attempt, now);
}

/* Open attempts due a check, oldest first. */
export async function verifyDueAttempts(
  db: Database,
  paystack: PaystackVerifier,
  now = new Date(),
  batch = 50,
) {
  const due = await db
    .select()
    .from(paymentAttempts)
    .where(
      and(
        eq(paymentAttempts.mode, paystack.mode),
        or(
          and(
            inArray(paymentAttempts.status, [...OPEN_ATTEMPT_STATUSES]),
            or(isNull(paymentAttempts.nextCheckAt), lte(paymentAttempts.nextCheckAt, now)),
          ),
          // Abandoned or failed checkouts still watched for a late payment.
          and(
            inArray(paymentAttempts.status, [...WATCHED_ATTEMPT_STATUSES]),
            lte(paymentAttempts.nextCheckAt, now),
          ),
        ),
      ),
    )
    .orderBy(asc(paymentAttempts.nextCheckAt))
    .limit(batch);
  let checked = 0;
  for (const attempt of due) {
    await verifyAttempt(db, paystack, attempt, now);
    checked++;
  }
  return checked;
}

/*
 * Lapses submitted applications whose payment window has ended without
 * payment. An application with a payment still being resolved is checked
 * with Paystack first and left alone while anything is unresolved; after
 * a refund, staff decide (see ./hold.ts). The
 * unpaid fee is cancelled; the applicant may apply again.
 */
export async function lapseUnpaidApplications(
  db: Database,
  paystack: PaystackVerifier | null,
  now = new Date(),
  batch = 100,
) {
  const hours = await getSetting(db, "applications.paymentWindowHours");
  const cutoff = new Date(now.getTime() - hours * 3_600_000);
  const candidates = await db
    .select({ id: applications.id })
    .from(applications)
    .innerJoin(
      feeObligations,
      and(
        eq(feeObligations.applicationId, applications.id),
        eq(feeObligations.kind, "registration"),
        eq(feeObligations.status, "outstanding"),
      ),
    )
    .where(
      and(
        eq(applications.status, "submitted"),
        isNull(applications.redactedAt),
        lte(applications.submittedAt, cutoff),
      ),
    )
    .orderBy(asc(applications.submittedAt))
    .limit(batch);

  let lapsed = 0;
  for (const { id } of candidates) {
    await refreshPayment(db, paystack, id, now);
    const done = await db.transaction(async (tx) => {
      const [application] = await tx
        .select()
        .from(applications)
        .where(eq(applications.id, id))
        .for("update");
      if (application.status !== "submitted") return false;
      const [obligation] = await tx
        .select()
        .from(feeObligations)
        .where(and(eq(feeObligations.applicationId, id), eq(feeObligations.kind, "registration")))
        .for("update");
      if (obligation?.status !== "outstanding") return false;
      const [unresolved] = await tx
        .select({ id: paymentAttempts.id })
        .from(paymentAttempts)
        .where(
          and(
            eq(paymentAttempts.applicationId, id),
            inArray(paymentAttempts.status, [...OPEN_ATTEMPT_STATUSES, "mismatch"]),
          ),
        )
        .limit(1);
      if (unresolved) return false;
      // After a refund, staff decide: never lapsed while the refund is under
      // review or referred to admissions, and only after the new window
      // when payment was reopened.
      const hold = await paymentHold(tx, id);
      if (holdBlocksPayment(hold)) return false;
      if (now < (await paymentDueAt(tx, application, hold))) return false;
      await tx
        .update(applications)
        .set({ status: "lapsed", statusChangedAt: now })
        .where(eq(applications.id, id));
      await tx
        .update(feeObligations)
        .set({ status: "cancelled" })
        .where(eq(feeObligations.id, obligation.id));
      await recordAudit(tx, "system", {
        action: "application.lapsed",
        entityType: "application",
        entityId: id,
        data: { paymentWindowHours: hours },
      });
      return true;
    });
    if (done) lapsed++;
  }
  return lapsed;
}

/* An administrator's "Re-check with Paystack". */
export async function recheckAttempt(
  db: Database,
  paystack: PaystackVerifier | null,
  attempt: Attempt,
  actor: AuditActor,
  now = new Date(),
) {
  if (!paystack) throw unavailable("Paystack is not configured on this server.");
  if (attempt.mode !== paystack.mode) {
    throw conflict(
      `This attempt was made in ${attempt.mode} mode; the server is in ${paystack.mode} mode.`,
    );
  }
  const before = attempt.status;
  const after = await verifyAttempt(db, paystack, attempt, now);
  await db.transaction((tx) =>
    recordAudit(tx, actor, {
      action: "payment_attempt.rechecked",
      entityType: "payment_attempt",
      entityId: attempt.id,
      data: { before, after },
    }),
  );
  return after;
}
