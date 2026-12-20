import { describe, expect, it } from "vitest";

import { loadConfig, loadMaintenanceConfig } from "@/config/env";

const DIRECT =
  "postgresql://huzali_runtime:s3cret-pw@ep-x.c-1.eu-central-1.aws.neon.tech/huzali_db?sslmode=verify-full";
const POOLED = DIRECT.replace("ep-x.", "ep-x-pooler.");

const errorOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected an error");
};

describe("maintenance configuration", () => {
  it("needs only NODE_ENV and a direct DATABASE_URL in production", () => {
    const config = loadMaintenanceConfig({ NODE_ENV: "production", DATABASE_URL: DIRECT });
    expect(config).toEqual({
      env: "production",
      databaseUrl: DIRECT,
      timeoutMs: 480_000,
      paystack: null,
    });
  });

  it("refuses a pooled connection, naming the variable but never its value", () => {
    const message = errorOf(() =>
      loadMaintenanceConfig({ NODE_ENV: "production", DATABASE_URL: POOLED }),
    );
    expect(message).toContain("DATABASE_URL: Use the direct (non-pooled) connection");
    expect(message).not.toContain("s3cret-pw");
    expect(message).not.toContain("neon.tech");
  });

  it("requires a database URL, and prefers DATABASE_URL_UNPOOLED when both are set", () => {
    expect(errorOf(() => loadMaintenanceConfig({ NODE_ENV: "production" }))).toContain(
      "DATABASE_URL: Required.",
    );
    expect(
      loadMaintenanceConfig({ DATABASE_URL: POOLED, DATABASE_URL_UNPOOLED: DIRECT }).databaseUrl,
    ).toBe(DIRECT);
  });

  it("refuses a malformed database URL without echoing it", () => {
    const message = errorOf(() => loadMaintenanceConfig({ DATABASE_URL: "not a url s3cret-pw" }));
    expect(message).toContain("DATABASE_URL: Not a valid URL.");
    expect(message).not.toContain("s3cret-pw");
  });

  it("applies the API's Paystack rules: a test key in production needs explicit approval", () => {
    const base = {
      NODE_ENV: "production",
      DATABASE_URL: DIRECT,
      PAYSTACK_SECRET_KEY: "sk_test_x",
    };
    expect(errorOf(() => loadMaintenanceConfig(base))).toContain("PAYSTACK_MODE");
    const allowed = loadMaintenanceConfig({
      ...base,
      PAYSTACK_ALLOW_TEST_MODE_IN_PRODUCTION: "true",
    });
    // Verification settings only: no checkout return address or hosts.
    expect(allowed.paystack).toEqual({
      secretKey: "sk_test_x",
      mode: "test",
      apiUrl: "https://api.paystack.co",
    });
    expect(
      errorOf(() => loadMaintenanceConfig({ ...base, PAYSTACK_API_URL: "http://api.paystack.co" })),
    ).toContain("PAYSTACK_API_URL");
  });

  it("never needs ACADEMY_URL, even with a live key, while the API still does", () => {
    const keyed = {
      NODE_ENV: "production",
      DATABASE_URL: DIRECT,
      PAYSTACK_SECRET_KEY: "sk_live_x",
      PAYSTACK_MODE: "live",
    };
    const config = loadMaintenanceConfig(keyed);
    expect(config.paystack).toEqual({
      secretKey: "sk_live_x",
      mode: "live",
      apiUrl: "https://api.paystack.co",
    });
    // An ACADEMY_URL left over in the service's variables is simply ignored.
    expect(
      loadMaintenanceConfig({ ...keyed, ACADEMY_URL: "http://www.huzali.academy" }).paystack,
    ).not.toHaveProperty("callbackUrl");

    // The API's own validation is unchanged: production needs https site
    // addresses, and its Paystack client gets the checkout return address.
    const api = {
      NODE_ENV: "production",
      DATABASE_URL: DIRECT,
      RATE_LIMIT_SECRET: "r".repeat(32),
      CLERK_SECRET_KEY: "sk_live_c",
      CLERK_PUBLISHABLE_KEY: `pk_live_${Buffer.from("clerk.huzali.com$").toString("base64")}`,
      ADMIN_URL: "https://admin.huzali.com",
      API_URL: "https://api.huzali.com",
      PAYSTACK_SECRET_KEY: "sk_live_x",
      PAYSTACK_MODE: "live",
    };
    expect(
      errorOf(() => loadConfig({ ...api, ACADEMY_URL: "http://www.huzali.academy" })),
    ).toContain("ACADEMY_URL");
    expect(
      loadConfig({ ...api, ACADEMY_URL: "https://www.huzali.academy" }).paystack?.callbackUrl,
    ).toBe("https://www.huzali.academy/apply/application");
  });

  it("bounds the watchdog", () => {
    expect(
      loadMaintenanceConfig({ DATABASE_URL: DIRECT, MAINTENANCE_TIMEOUT_SECONDS: "2" }).timeoutMs,
    ).toBe(2000);
    expect(
      errorOf(() =>
        loadMaintenanceConfig({ DATABASE_URL: DIRECT, MAINTENANCE_TIMEOUT_SECONDS: "600" }),
      ),
    ).toContain("MAINTENANCE_TIMEOUT_SECONDS");
  });
});

describe("the API's production configuration is unchanged", () => {
  const api = {
    NODE_ENV: "production",
    DATABASE_URL: POOLED,
    RATE_LIMIT_SECRET: "x".repeat(32),
    CLERK_SECRET_KEY: "sk_live_x",
    CLERK_PUBLISHABLE_KEY: `pk_live_${Buffer.from("clerk.huzali.com$").toString("base64")}`,
    ACADEMY_URL: "https://www.huzali.academy",
    ADMIN_URL: "https://admin.huzali.com",
    API_URL: "https://api.huzali.com",
  };

  it("still accepts the full production set", () => {
    expect(loadConfig(api).clerk?.issuer).toBe("https://clerk.huzali.com");
  });

  it.each([
    ["CLERK_SECRET_KEY", { CLERK_SECRET_KEY: undefined }],
    ["CLERK_PUBLISHABLE_KEY", { CLERK_PUBLISHABLE_KEY: undefined }],
    ["RATE_LIMIT_SECRET", { RATE_LIMIT_SECRET: undefined }],
    ["ACADEMY_URL", { ACADEMY_URL: "http://www.huzali.academy" }],
    ["ADMIN_URL", { ADMIN_URL: "http://admin.huzali.com" }],
    ["API_URL", { API_URL: "http://api.huzali.com" }],
    ["PAYSTACK_MODE", { PAYSTACK_SECRET_KEY: "sk_test_x" }],
    ["PAYSTACK_API_URL", { PAYSTACK_API_URL: "http://api.paystack.co" }],
  ])("still refuses a production start without a valid %s", (name, change) => {
    expect(errorOf(() => loadConfig({ ...api, ...change }))).toContain(name);
  });

  it("ignores maintenance-only settings", () => {
    expect(() =>
      loadConfig({ ...api, MAINTENANCE_TIMEOUT_SECONDS: "1", CLERK_SECRET_KEY: undefined }),
    ).toThrow("CLERK_SECRET_KEY");
  });
});
