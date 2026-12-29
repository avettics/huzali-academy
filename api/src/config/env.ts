import { z } from "zod";

/*
 * Every setting the server reads from its environment, validated once at
 * start-up. Infrastructure and secrets only: operational choices (fees,
 * dates, limits) live in the database and are managed from the admin portal.
 */
const url = z.url().transform((value) => value.replace(/\/+$/, ""));
const flag = z
  .enum(["true", "false", "1", "0"])
  .transform((value) => value === "true" || value === "1");

/*
 * Paystack settings, shared by the API and the maintenance job so both apply
 * exactly the same rules to a key.
 */
const paystackFields = {
  /*
   * Paystack (hosted checkout). Online payment is off until a secret key
   * is set. PAYSTACK_MODE says which Paystack mode the key belongs to;
   * verified transactions from the other mode are never accepted.
   * PAYSTACK_WEBHOOK_SECRET, when set, selects Paystack's timestamped
   * "paystack-signature" scheme; otherwise webhooks are checked with the
   * "x-paystack-signature" scheme keyed by the secret key.
   */
  PAYSTACK_SECRET_KEY: z.string().min(1).optional(),
  PAYSTACK_MODE: z.enum(["test", "live"]).default("test"),
  PAYSTACK_WEBHOOK_SECRET: z.string().min(1).optional(),
  PAYSTACK_API_URL: url.default("https://api.paystack.co"),
  /* Hosts a returned checkout address may point at (comma-separated). */
  PAYSTACK_CHECKOUT_HOSTS: z
    .string()
    .default("checkout.paystack.com")
    .transform((value) =>
      value
        .split(",")
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean),
    ),
  /* A production build may use test mode only when this says so (staging). */
  PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION: flag.optional(),
};

type PaystackEnv = {
  NODE_ENV: "development" | "test" | "production";
  PAYSTACK_SECRET_KEY?: string;
  PAYSTACK_MODE: "test" | "live";
  PAYSTACK_API_URL: string;
  PAYSTACK_CHECKOUT_HOSTS: string[];
  PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION?: boolean;
};

function checkPaystack(env: PaystackEnv, ctx: z.RefinementCtx) {
  if (
    env.NODE_ENV === "production" &&
    env.PAYSTACK_SECRET_KEY &&
    env.PAYSTACK_MODE === "test" &&
    !env.PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["PAYSTACK_MODE"],
      message: "Test mode in production needs PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION=true.",
    });
  }
  // Paystack keys name their mode. A key from the other mode would start
  // checkouts whose payments are then refused as a mode mismatch.
  const keyMode = /^sk_(test|live)_/.exec(env.PAYSTACK_SECRET_KEY ?? "")?.[1];
  if (keyMode && keyMode !== env.PAYSTACK_MODE) {
    ctx.addIssue({
      code: "custom",
      path: ["PAYSTACK_MODE"],
      message: "Does not match the mode of PAYSTACK_SECRET_KEY.",
    });
  }
  if (!env.PAYSTACK_API_URL.startsWith("https://")) {
    ctx.addIssue({ code: "custom", path: ["PAYSTACK_API_URL"], message: "Must use https." });
  }
  if (env.PAYSTACK_CHECKOUT_HOSTS.length === 0) {
    ctx.addIssue({ code: "custom", path: ["PAYSTACK_CHECKOUT_HOSTS"], message: "Required." });
  }
}

/* Only the scheme and shape are checked; the value is never put in an error. */
const isPostgresUrl = (value: string) =>
  URL.canParse(value) && /^postgres(ql)?:$/.test(new URL(value).protocol);

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().min(1).default("0.0.0.0"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    /* Number of proxies in front of the server (1 on most platforms), so the
       client address used for rate limiting is the real one. */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),

    DATABASE_URL: z.string().min(1).refine(isPostgresUrl, "Must be a postgresql:// URL."),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),

    /* Clerk (administrator identity). Required in production. */
    CLERK_SECRET_KEY: z.string().optional(),
    CLERK_PUBLISHABLE_KEY: z.string().optional(),
    /* Optional PEM public key: verifies session tokens without a network call. */
    CLERK_JWT_KEY: z.string().optional(),

    RATE_LIMIT_SECRET: z.string().min(32),

    ACADEMY_URL: url.default("http://localhost:3000"),
    ADMIN_URL: url.default("http://localhost:3001"),
    API_URL: url.default("http://localhost:4000"),

    /* Interactive API docs at /docs. Defaults to off in production. */
    API_DOCS: flag.optional(),

    ...paystackFields,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== "production") return;
    for (const key of ["CLERK_SECRET_KEY", "CLERK_PUBLISHABLE_KEY"] as const) {
      if (!env[key])
        ctx.addIssue({ code: "custom", path: [key], message: "Required in production." });
    }
    for (const key of ["ACADEMY_URL", "ADMIN_URL", "API_URL"] as const) {
      if (!env[key].startsWith("https://")) {
        ctx.addIssue({ code: "custom", path: [key], message: "Must use https in production." });
      }
    }
  })
  .superRefine((env, ctx) => {
    // Keys from two Clerk instances would refuse every administrator.
    const kinds = [env.CLERK_SECRET_KEY, env.CLERK_PUBLISHABLE_KEY].map(
      (key) => /^[sp]k_(test|live)_/.exec(key ?? "")?.[1],
    );
    if (kinds[0] && kinds[1] && kinds[0] !== kinds[1]) {
      ctx.addIssue({
        code: "custom",
        path: ["CLERK_PUBLISHABLE_KEY"],
        message: "Is not from the same kind of Clerk instance as CLERK_SECRET_KEY.",
      });
    }
  })
  .superRefine((env, ctx) => checkPaystack(env, ctx));

/*
 * What reading from Paystack needs: verifying transactions and looking up
 * refunds and disputes. The maintenance job gets only this, so it cannot
 * start a checkout.
 */
export type PaystackVerifyConfig = {
  secretKey: string;
  mode: "test" | "live";
  apiUrl: string;
};

/* The API's full Paystack settings: verification plus hosted checkout and webhooks. */
export type PaystackConfig = PaystackVerifyConfig & {
  /* Set: the timestamped scheme; null: the secret-key scheme. */
  webhookSecret: string | null;
  checkoutHosts: string[];
  /* Where Paystack returns the applicant after checkout. */
  callbackUrl: string;
};

export type Env = z.output<typeof schema>;

/* The Clerk frontend API origin, which is the issuer of its session tokens. */
export function clerkIssuer(publishableKey: string): string {
  const encoded = publishableKey.split("_")[2] ?? "";
  const host = Buffer.from(encoded, "base64").toString("utf8").replace(/\$$/, "");
  if (!/^[a-z0-9.-]+$/i.test(host)) throw new Error("CLERK_PUBLISHABLE_KEY is malformed.");
  return `https://${host}`;
}

export type Config = {
  env: Env["NODE_ENV"];
  host: string;
  port: number;
  logLevel: Env["LOG_LEVEL"];
  trustProxyHops: number;
  databaseUrl: string;
  databasePoolMax: number;
  clerk: { secretKey: string; jwtKey?: string; issuer: string } | null;
  rateLimitSecret: string;
  academyUrl: string;
  adminUrl: string;
  apiUrl: string;
  apiDocs: boolean;
  /* Null until a Paystack secret key is configured: online payment is off. */
  paystack: PaystackConfig | null;
};

/* Parses the environment. Errors name the variables, never their values. */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n  ${problems.join("\n  ")}`);
  }
  const env = parsed.data;
  const clerk =
    env.CLERK_SECRET_KEY && env.CLERK_PUBLISHABLE_KEY
      ? {
          secretKey: env.CLERK_SECRET_KEY,
          jwtKey: env.CLERK_JWT_KEY || undefined,
          issuer: clerkIssuer(env.CLERK_PUBLISHABLE_KEY),
        }
      : null;
  return {
    env: env.NODE_ENV,
    host: env.HOST,
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    trustProxyHops: env.TRUST_PROXY_HOPS,
    databaseUrl: env.DATABASE_URL,
    databasePoolMax: env.DATABASE_POOL_MAX,
    clerk,
    rateLimitSecret: env.RATE_LIMIT_SECRET,
    academyUrl: env.ACADEMY_URL,
    adminUrl: env.ADMIN_URL,
    apiUrl: env.API_URL,
    apiDocs: env.API_DOCS ?? env.NODE_ENV !== "production",
    paystack: env.PAYSTACK_SECRET_KEY
      ? {
          secretKey: env.PAYSTACK_SECRET_KEY,
          mode: env.PAYSTACK_MODE,
          webhookSecret: env.PAYSTACK_WEBHOOK_SECRET ?? null,
          apiUrl: env.PAYSTACK_API_URL,
          checkoutHosts: env.PAYSTACK_CHECKOUT_HOSTS,
          callbackUrl: `${env.ACADEMY_URL}/apply/application`,
        }
      : null,
  };
}

/*
 * The scheduled maintenance job's settings: only what it uses. It never
 * serves HTTP, verifies administrators or starts a checkout, so Clerk, the
 * rate-limit secret (pruning goes by age) and the site addresses are not
 * required. The
 * Paystack rules are the API's own (checkPaystack), so a key the API
 * would refuse is refused here too.
 */
const maintenanceSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    /* The DIRECT (non-pooled) connection: the run lock is a session lock,
       which a transaction-mode pooler would not hold. DATABASE_URL_UNPOOLED
       wins when both are set (local development). */
    DATABASE_URL: z.string().min(1).optional(),
    DATABASE_URL_UNPOOLED: z.string().min(1).optional(),
    /* Watchdog. Leave unset in production: 480 s, inside a 10-minute schedule. */
    MAINTENANCE_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(540).default(480),
    ...paystackFields,
  })
  .superRefine((env, ctx) => {
    checkPaystack(env, ctx);
    const databaseUrl = env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL;
    if (!databaseUrl) {
      ctx.addIssue({ code: "custom", path: ["DATABASE_URL"], message: "Required." });
    } else {
      let host = "";
      try {
        host = new URL(databaseUrl).hostname;
      } catch {
        ctx.addIssue({ code: "custom", path: ["DATABASE_URL"], message: "Not a valid URL." });
      }
      if (host.includes("-pooler.")) {
        ctx.addIssue({
          code: "custom",
          path: ["DATABASE_URL"],
          message: "Use the direct (non-pooled) connection; the run lock needs a session.",
        });
      }
    }
  });

export type MaintenanceConfig = {
  env: "development" | "test" | "production";
  databaseUrl: string;
  timeoutMs: number;
  /*
   * Null until a Paystack key is configured: the payment steps are skipped.
   * Verification settings only: maintenance never starts a checkout, so it
   * needs no return address (ACADEMY_URL) or checkout hosts.
   */
  paystack: PaystackVerifyConfig | null;
};

/* Parses the maintenance job's environment. Errors name variables, never values. */
export function loadMaintenanceConfig(source: NodeJS.ProcessEnv = process.env): MaintenanceConfig {
  const parsed = maintenanceSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid maintenance configuration:\n  ${problems.join("\n  ")}`);
  }
  const env = parsed.data;
  return {
    env: env.NODE_ENV,
    databaseUrl: (env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL)!,
    timeoutMs: env.MAINTENANCE_TIMEOUT_SECONDS * 1000,
    paystack: env.PAYSTACK_SECRET_KEY
      ? {
          secretKey: env.PAYSTACK_SECRET_KEY,
          mode: env.PAYSTACK_MODE,
          apiUrl: env.PAYSTACK_API_URL,
        }
      : null,
  };
}
