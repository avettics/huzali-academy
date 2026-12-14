import { describe, expect, it } from "vitest";

import { isPermission, PERMISSION_CATALOGUE, PERMISSIONS } from "@/auth/permissions";

import { assertSafeTestServer } from "../support/postgres";

describe("permission catalogue", () => {
  it("names every permission <namespace>.<resource>.<action> in a known namespace", () => {
    for (const key of PERMISSIONS) {
      expect(key).toMatch(/^(academy|platform)\.[a-z]+\.[a-z]+$/);
      expect(PERMISSION_CATALOGUE[key].length).toBeGreaterThan(10);
    }
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
  });

  it("does not recognise the pre-namespacing names", () => {
    for (const legacy of [
      "admins.manage",
      "settings.manage",
      "applicants.read",
      "payments.manage",
      "intakes.publish",
    ]) {
      expect(isPermission(legacy)).toBe(false);
    }
    expect(isPermission("toString")).toBe(false);
  });
});

describe("real-PostgreSQL test guard", () => {
  const server = "postgresql://u:p@ep-x.eu-central-1.aws.neon.tech";
  it("refuses operational databases and accepts a maintenance database", () => {
    expect(() => assertSafeTestServer(`${server}/huzali_academy_db`, [])).toThrow();
    expect(() => assertSafeTestServer(`${server}/neondb`, [`${server}/neondb`])).toThrow();
    expect(() =>
      assertSafeTestServer(`${server}/neondb`, [`${server}/huzali_academy_db`]),
    ).not.toThrow();
  });
});
