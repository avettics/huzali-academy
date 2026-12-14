import { describe, expect, it } from "vitest";

import { clerkConfigState } from "@/lib/auth/clerk-config";
import { formatCalendarDate, formatDateTime, formatMoney, formatPhone, humanize } from "@/lib/format";

describe("Clerk configuration guard", () => {
  const local = "http://localhost:3001";
  it("requires both keys on the server", () => {
    expect(clerkConfigState({ siteUrl: local })).toEqual({ ok: false, reason: "missing" });
    expect(clerkConfigState({ publishableKey: "pk_test_x", siteUrl: local })).toEqual({ ok: false, reason: "missing" });
    expect(clerkConfigState({ publishableKey: "pk_test_x", secretKey: "sk_test_x", siteUrl: local })).toEqual({
      ok: true,
    });
  });
  it("refuses production keys on localhost", () => {
    expect(clerkConfigState({ publishableKey: "pk_live_x", secretKey: "sk_live_x", siteUrl: local })).toEqual({
      ok: false,
      reason: "production-key-on-localhost",
    });
    expect(
      clerkConfigState({ publishableKey: "pk_test_x", secretKey: "sk_live_x", siteUrl: "http://127.0.0.1:3001" }),
    ).toMatchObject({
      ok: false,
    });
  });
  it("allows production keys on the production domain", () => {
    expect(
      clerkConfigState({ publishableKey: "pk_live_x", secretKey: "sk_live_x", siteUrl: "https://admin.huzali.com" }),
    ).toEqual({ ok: true });
  });
});

describe("display formats", () => {
  it("formats Kenyan shillings from decimal strings", () => {
    expect(formatMoney("9999.00")).toBe("KSh 9,999.00");
    expect(formatMoney(-50)).toBe("KSh -50.00");
    expect(formatMoney("not-a-number")).toBe("not-a-number");
  });
  it("shows calendar dates without time-zone shifts", () => {
    expect(formatCalendarDate("2027-01-31")).toBe("31 Jan 2027");
    expect(formatCalendarDate(null)).toBe("—");
  });
  it("shows instants in Nairobi time", () => {
    expect(formatDateTime("2026-12-13T21:30:00Z")).toBe("14 Dec 2026, 00:30");
  });
  it("groups Kenyan phone numbers", () => {
    expect(formatPhone("+254712345678")).toBe("+254 712 345 678");
    expect(formatPhone("+447700900000")).toBe("+447700900000");
  });
  it("humanizes status values", () => {
    expect(humanize("under_review")).toBe("Under review");
  });
});
