import type { ApplicantView, PublicIntake } from "@/lib/admissions";
import type { paths } from "@/lib/api/client";
import type { SupportForm } from "@/lib/support-format";

/*
 * What the simulated Huzali API answers. The answers use the types generated
 * from the API's contract, so `npm run typecheck` fails here when the
 * contract changes.
 *
 * The site asks the API from two places, and both use these answers:
 * its server reads intakes and form settings (see api-server.ts), and the
 * browser sends forms and reads an applicant's own application (see
 * browser-api.ts).
 */
export const API_PORT = 3199;
export const API_URL = `http://localhost:${API_PORT}`;
export const API_PREFIX = "/v1/public/academy/";
export const CHECKOUT_URL = "https://checkout.test/pay";
export const TOKEN = "A".repeat(43);
export const APPLICATION_REFERENCE = "HZ-TEST-0001";
export const CONTRIBUTION_REFERENCE = "HZS-ABCDEFGH12345678";

type Contribution =
  paths["/v1/public/academy/support/contributions/{reference}"]["get"]["responses"][200]["content"]["application/json"]["data"];
type Payment = ApplicantView["payment"];
type Refusal = {
  status: number;
  code: string;
  message: string;
  issues?: { path: string; message: string }[];
};

const fee = { amountMinor: 999900, currency: "KES" };
const privacyNotice = { version: "test", url: "/privacy-notice" };

function intake(
  slug: string,
  name: string,
  availability: PublicIntake["availability"],
  opensOn: string,
  closesOn: string,
): PublicIntake {
  return {
    slug,
    name,
    edition: "Sample Edition",
    location: { name: "Eastleigh", area: null, city: "Nairobi" },
    timeZone: "Africa/Nairobi",
    availability,
    applications: { opensOn, closesOn },
    programmes: [
      {
        slug: "makeup",
        name: "Makeup Artistry",
        summary: "Practical makeup training.",
        registrationFee: fee,
        tuitionFee: null,
      },
      {
        slug: "hair",
        name: "Hair Styling",
        summary: "Hands-on styling.",
        registrationFee: fee,
        tuitionFee: null,
      },
    ],
  };
}

export const intakes = [
  intake("january", "January Intake", "open", "2026-12-14", "2027-01-31"),
  intake("march", "March Intake", "upcoming", "2027-02-01", "2027-02-28"),
  intake("weekend", "Weekend Intake", "full", "2026-12-01", "2027-01-15"),
  intake("october", "October Intake", "closed", "2026-09-01", "2026-09-30"),
];

const supportForm: SupportForm = {
  available: true,
  currency: "KES",
  minimumMinor: 500,
  maximumMinor: 15000000,
  presetAmountsMinor: [50000, 100000, 250000, 500000],
  privacyNotice,
};

export type ApiState = ReturnType<typeof initialState>;

export function initialState() {
  return {
    /* Every request fails, as when the API is unreachable or broken. */
    down: false,
    intakes: intakes as PublicIntake[],
    /* The answer to the next submissions of any form; null accepts them. */
    refuse: null as Refusal | null,
    /* The private application page's access token is no longer accepted. */
    accessExpired: false,
    payment: {
      state: "unpaid",
      canPay: true,
      unavailable: false,
      dueAt: "2027-01-05T09:00:00Z",
    } as Payment,
    /* Payment confirmations that fail before one is answered. */
    failedChecks: 0,
    /* What the first answered confirmation finds. */
    confirmedAs: null as Payment["state"] | null,
    /* Whether starting a payment opens the checkout or is refused. */
    checkout: true,
    contribution: "pending" as Contribution["status"],
  };
}

function application({ payment }: ApiState): ApplicantView {
  const paid = payment.state === "paid";
  return {
    reference: APPLICATION_REFERENCE,
    status: "submitted",
    submittedAt: "2026-12-28T08:00:00Z",
    programme: "Makeup Artistry",
    intake: "January Intake",
    edition: "Sample Edition",
    registrationFee: {
      ...fee,
      dueMinor: paid ? 0 : fee.amountMinor,
      state: paid ? "paid" : "unpaid",
    },
    payment,
  };
}

type Answer = { status: number; body: unknown };

function ok(data: unknown, status = 200): Answer {
  return { status, body: { data } };
}

function refuse({ status, code, message, issues }: Refusal): Answer {
  const details = issues && { issues };
  return {
    status,
    body: { error: { code, message, requestId: "test", details } },
  };
}

/* The API's answer; `path` is what follows /v1/public/academy/. */
export function answer(
  state: ApiState,
  method: string,
  path: string,
  authorization?: string,
): Answer {
  if (state.down)
    return refuse({ status: 503, code: "unavailable", message: "Down." });

  switch (`${method} ${path}`) {
    case "GET intakes":
      return ok(state.intakes);
    case "GET application-form":
      return ok({ available: true, privacyNotice });
    case "GET support/form":
      return ok(supportForm);
    case "POST applications":
      return state.refuse
        ? refuse(state.refuse)
        : ok({ ...application(state), accessToken: TOKEN }, 201);
    case "POST enquiries":
      return state.refuse ? refuse(state.refuse) : ok({ received: true }, 201);
    case "GET applications/current":
      // Only the right token opens an application.
      return state.accessExpired || authorization !== `Bearer ${TOKEN}`
        ? refuse({ status: 401, code: "unauthenticated", message: "No." })
        : ok(application(state));
    case "POST applications/current/payment":
      return state.checkout
        ? ok({ status: "redirect", checkoutUrl: CHECKOUT_URL })
        : refuse({
            status: 503,
            code: "unavailable",
            message: "Online payment is unavailable.",
          });
    case "POST applications/current/payment/check":
      if (state.confirmedAs)
        state.payment = { ...state.payment, state: state.confirmedAs };
      return ok(application(state));
    case "POST support/contributions":
      return state.refuse
        ? refuse(state.refuse)
        : ok(
            {
              reference: CONTRIBUTION_REFERENCE,
              status: "pending",
              checkoutUrl: CHECKOUT_URL,
            },
            201,
          );
    case `GET support/contributions/${CONTRIBUTION_REFERENCE}`:
      return ok({
        reference: CONTRIBUTION_REFERENCE,
        status: state.contribution,
        amountMinor: 100000,
        currency: "KES",
      } satisfies Contribution);
  }

  const slug = path.match(/^intakes\/([^/]+)$/)?.[1];
  const found = slug && state.intakes.find((item) => item.slug === slug);
  return found
    ? ok(found)
    : refuse({ status: 404, code: "not_found", message: "Not found." });
}
