import { describe, expect, it } from "vitest";

import { loadConfig } from "@/config/env";

/* Configurations that would start but fail later are refused at start-up. */
const base = {
  DATABASE_URL: "postgresql://user:pg-secret@localhost/huzali_dev",
  RATE_LIMIT_SECRET: "0123456789abcdef0123456789abcdef",
};
const problem = (extra: Record<string, string>) => {
  try {
    loadConfig({ ...base, ...extra });
    return null;
  } catch (error) {
    return (error as Error).message;
  }
};

describe("environment consistency", () => {
  it("accepts matching keys and modes, and keys of an unknown form", () => {
    expect(problem({ PAYSTACK_SECRET_KEY: "sk_test_abc" })).toBeNull();
    expect(problem({ PAYSTACK_SECRET_KEY: "sk_live_abc", PAYSTACK_MODE: "live" })).toBeNull();
    expect(problem({ PAYSTACK_SECRET_KEY: "rk_abc", PAYSTACK_MODE: "live" })).toBeNull();
    expect(problem({ DATABASE_URL: "postgres://u:p@h/db" })).toBeNull();
  });

  it.each([
    ["sk_live_top-secret", "test"],
    ["sk_test_top-secret", "live"],
  ])("refuses a Paystack key from the other mode (%s in %s)", (key, mode) => {
    const message = problem({ PAYSTACK_SECRET_KEY: key, PAYSTACK_MODE: mode });
    expect(message).toContain("PAYSTACK_MODE");
    expect(message).not.toContain("top-secret");
  });

  it("refuses Clerk keys from different kinds of instance", () => {
    const pk = (kind: string) =>
      `pk_${kind}_${Buffer.from("clerk.example.test$").toString("base64")}`;
    const keys = { CLERK_SECRET_KEY: "sk_test_top-secret" };
    expect(problem({ ...keys, CLERK_PUBLISHABLE_KEY: pk("test") })).toBeNull();
    const message = problem({ ...keys, CLERK_PUBLISHABLE_KEY: pk("live") });
    expect(message).toContain("CLERK_PUBLISHABLE_KEY");
    expect(message).not.toContain("top-secret");
  });

  it.each(["not a url", "https://db.example.test/huzali", "mysql://u:pg-secret@h/db"])(
    "refuses a DATABASE_URL that is not PostgreSQL's, without printing it (%s)",
    (url) => {
      const message = problem({ DATABASE_URL: url });
      expect(message).toContain("DATABASE_URL: Must be a postgresql:// URL.");
      expect(message).not.toContain(url);
    },
  );
});
