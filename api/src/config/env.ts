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

    DATABASE_URL: z.string().min(1),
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
    if (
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
  })
  .superRefine((env, ctx) => {
    if (!env.PAYSTACK_API_URL.startsWith("https://")) {
      ctx.addIssue({ code: "custom", path: ["PAYSTACK_API_URL"], message: "Must use https." });
    }
    if (env.PAYSTACK_CHECKOUT_HOSTS.length === 0) {
      ctx.addIssue({ code: "custom", path: ["PAYSTACK_CHECKOUT_HOSTS"], message: "Required." });
    }
  });

export type PaystackConfig = {
  secretKey: string;
  mode: "test" | "live";
  /* Set: the timestamped scheme; null: the secret-key scheme. */
  webhookSecret: string | null;
  apiUrl: string;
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
