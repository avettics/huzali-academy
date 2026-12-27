import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { parseQuery, publicRoute } from "@/http/route";
import {
  getPublicIntake,
  listPublicIntakes,
  listPublicProgrammes,
  PUBLIC_AVAILABILITY,
} from "@/modules/academy/public-intakes";
import {
  applicationForm,
  checkOwnPayment,
  getOwnApplication,
  startOwnPayment,
  submissionSchema,
  submitApplication,
} from "@/modules/admissions/public";
import { bearerToken } from "@/modules/admissions/access-tokens";
import { enquirySchema, submitEnquiry } from "@/modules/enquiries/public";
import { applicationStatus } from "@/database/schema";
import type { Database } from "@/database/types";
import type { PaystackClient } from "@/modules/payments/paystack";
import { notFound } from "@/shared/errors";

/*
 * Public Academy API, used by huzali.academy. No account is needed. Every
 * write and every lookup of an applicant's own record is rate-limited per
 * client (keyed hash of the address) with limits set in the admin portal.
 * Personal details travel only in request bodies, never in URLs.
 */

const fee = z.strictObject({ amountMinor: z.int(), currency: z.string() });
export const publicIntakeSchema = z.strictObject({
  slug: z.string(),
  name: z.string(),
  edition: z.string(),
  location: z.strictObject({ name: z.string(), area: z.string().nullable(), city: z.string() }),
  timeZone: z.string(),
  /* Only with `?include=all`. Absent means open. */
  availability: z.enum(PUBLIC_AVAILABILITY).optional(),
  /* Inclusive calendar dates in the intake's time zone. */
  applications: z.strictObject({ opensOn: z.iso.date(), closesOn: z.iso.date() }),
  programmes: z.array(
    z.strictObject({
      slug: z.string(),
      name: z.string(),
      summary: z.string().nullable(),
      registrationFee: fee,
      tuitionFee: fee.nullable(),
    }),
  ),
});
const intakeQuery = z.object({ include: z.enum(["all"]).optional() });
const includeNote =
  "With `include=all`, also intakes that are not open yet, full or closed, each with its `availability` (`open`, `upcoming`, `full`, `closed`). Draft, suspended and cancelled intakes are never returned. Not cached, since availability changes by date.";
const applicantView = z.strictObject({
  reference: z.string(),
  status: z.enum(applicationStatus.enumValues),
  submittedAt: z.iso.datetime({ offset: true }),
  programme: z.string(),
  intake: z.string(),
  edition: z.string(),
  registrationFee: z
    .strictObject({
      amountMinor: z.int(),
      /* What is still owed now: less than amountMinor after a partial refund. */
      dueMinor: z.int(),
      currency: z.string(),
      state: z.enum(["unpaid", "paid", "waived", "cancelled"]),
    })
    .nullable(),
  payment: z.strictObject({
    state: z.enum(["not_required", "unpaid", "processing", "review", "unsuccessful", "paid"]),
    /* Whether "Pay" can be offered now. */
    canPay: z.boolean(),
    /* Payment would be possible, but online checkout is switched off or paused. */
    unavailable: z.boolean(),
    /* When the registration fee must be paid by, while that matters. */
    dueAt: z.iso.datetime({ offset: true }).nullable(),
  }),
});

export function publicAcademyRoutes(
  app: FastifyInstance,
  db: Database,
  paystack: PaystackClient | null = null,
) {
  const tags = ["Public · Academy"];
  const clientOf = (request: { ip: string }) => request.ip;

  publicRoute(app, {
    method: "GET",
    url: "/intakes",
    tags,
    summary: "List intakes taking applications",
    description:
      "Active intakes only: published, within their application dates, with at least one programme that is open, not full and has a registration fee. Only those programmes are listed. Capacities stay private. " +
      includeNote,
    query: intakeQuery,
    response: z.array(publicIntakeSchema),
    handler: async ({ query, reply }) => {
      reply.header("cache-control", "no-store");
      const { include } = parseQuery(intakeQuery, query);
      return listPublicIntakes(db, { includeUnavailable: include === "all" });
    },
  });

  publicRoute(app, {
    method: "GET",
    url: "/intakes/:slug",
    tags,
    summary: "Get an intake taking applications",
    description:
      "Not found unless the intake is active (see the list), exactly as for an unknown slug. " +
      includeNote,
    query: intakeQuery,
    response: publicIntakeSchema,
    handler: async ({ params, query, reply }) => {
      reply.header("cache-control", "no-store");
      const { include } = parseQuery(intakeQuery, query);
      const intake = await getPublicIntake(db, params.slug, {
        includeUnavailable: include === "all",
      });
      if (!intake) throw notFound("Intake");
      return intake;
    },
  });

  publicRoute(app, {
    method: "GET",
    url: "/programmes",
    tags,
    summary: "List programmes taking applications",
    description: "Programmes offered in active intakes, with those intakes.",
    response: z.array(
      z.strictObject({
        slug: z.string(),
        name: z.string(),
        summary: z.string().nullable(),
        intakes: z.array(z.strictObject({ slug: z.string(), name: z.string() })),
      }),
    ),
    handler: async ({ reply }) => {
      reply.header("cache-control", "public, max-age=60");
      return listPublicProgrammes(db);
    },
  });

  publicRoute(app, {
    method: "GET",
    url: "/application-form",
    tags,
    summary: "Whether online applications are available, and the privacy notice to show",
    response: z.discriminatedUnion("available", [
      z.strictObject({
        available: z.literal(true),
        privacyNotice: z.strictObject({ version: z.string(), url: z.string() }),
      }),
      z.strictObject({ available: z.literal(false), privacyNotice: z.null() }),
    ]),
    handler: async ({ reply }) => {
      reply.header("cache-control", "public, max-age=60");
      return applicationForm(db);
    },
  });

  publicRoute(app, {
    method: "POST",
    url: "/applications",
    tags,
    status: 201,
    summary: "Apply",
    description:
      "Three personal details: full name, phone and email. `programmeSlug` may be omitted when the intake has exactly one programme taking applications. Idempotent through `submissionKey`: resubmitting the same form returns the same application. Returns the applicant's access token (keep it; it is shown once per response) for `Authorization: Bearer`. Refused while no privacy notice is configured.",
    body: submissionSchema,
    response: applicantView.extend({ accessToken: z.string() }),
    handler: async ({ request, reply, body }) => {
      reply.header("cache-control", "no-store");
      return submitApplication({ db, clientId: clientOf(request), paystack }, body);
    },
  });

  publicRoute(app, {
    method: "POST",
    url: "/enquiries",
    tags,
    status: 201,
    summary: "Send a partnership request or a message",
    description:
      "From the Partnerships (`kind: partnership`, organisation required) and Contact (`kind: contact`) pages. Idempotent through `submissionKey`. Refused while no privacy notice is configured; rate limited per client.",
    body: enquirySchema,
    response: z.object({ received: z.literal(true) }),
    handler: async ({ request, reply, body }) => {
      reply.header("cache-control", "no-store");
      return submitEnquiry({ db, clientId: clientOf(request), paystack }, body);
    },
  });

  publicRoute(app, {
    method: "GET",
    url: "/applications/current",
    tags,
    summary: "Get your application",
    description:
      "The application the bearer access token belongs to. An invalid, expired or revoked token gets 401.",
    headers: z.object({ authorization: z.string().optional() }),
    response: applicantView,
    handler: async ({ request, reply }) => {
      reply.header("cache-control", "no-store");
      return getOwnApplication(
        { db, clientId: clientOf(request), paystack },
        bearerToken(request.headers.authorization),
      );
    },
  });

  publicRoute(app, {
    method: "POST",
    url: "/applications/current/payment",
    tags,
    summary: "Pay the registration fee",
    description:
      "Starts (or resumes) Paystack hosted checkout for the bearer's registration fee and returns the checkout address to send the browser to. The amount is the fee charged at application; nothing about money is accepted from the client. At most one checkout is open per fee. 503 while online payment is unavailable; 409 when the application is closed, the payment period has ended or a payment is still being confirmed.",
    headers: z.object({ authorization: z.string().optional() }),
    response: z.discriminatedUnion("status", [
      z.strictObject({ status: z.literal("redirect"), checkoutUrl: z.string() }),
      z.strictObject({ status: z.literal("paid") }),
    ]),
    handler: async ({ request, reply }) => {
      reply.header("cache-control", "no-store");
      return startOwnPayment(
        { db, clientId: clientOf(request), paystack },
        bearerToken(request.headers.authorization),
      );
    },
  });

  publicRoute(app, {
    method: "POST",
    url: "/applications/current/payment/check",
    tags,
    summary: "Check a payment in progress",
    description:
      "Verifies the bearer's payment in progress with Paystack (for example on return from checkout) and returns the application. The return redirect itself is never treated as proof of payment.",
    headers: z.object({ authorization: z.string().optional() }),
    response: applicantView,
    handler: async ({ request, reply }) => {
      reply.header("cache-control", "no-store");
      return checkOwnPayment(
        { db, clientId: clientOf(request), paystack },
        bearerToken(request.headers.authorization),
      );
    },
  });
}
