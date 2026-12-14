import { describe, expect, it } from "vitest";

import { enrollmentState, type AvailabilityInput } from "@/modules/academy/availability";
import { isValidTimeZone, localDate } from "@/shared/dates";

/* The Eastleigh intake as an administrator would configure it (test data only). */
const eastleigh: AvailabilityInput = {
  status: "published",
  timeZone: "Africa/Nairobi",
  opensOn: "2026-12-14",
  closesOn: "2027-01-31",
  limits: [{ capacity: null, enrolled: 0 }],
};
const at = (iso: string) => new Date(iso);

describe("enrollment window in Africa/Nairobi (UTC+3)", () => {
  it.each([
    ["2026-12-13T20:59:59.999Z", "not_yet_open"], // 13 Dec 23:59:59.999 Nairobi
    ["2026-12-13T21:00:00.000Z", "open"], //         14 Dec 00:00 Nairobi
    ["2027-01-15T09:00:00.000Z", "open"],
    ["2027-01-31T20:59:59.999Z", "open"], //         31 Jan 23:59:59.999 Nairobi (inclusive)
    ["2027-01-31T21:00:00.000Z", "closed"], //       1 Feb 00:00 Nairobi
  ])("at %s the state is %s", (instant, state) => {
    expect(enrollmentState(eastleigh, at(instant))).toBe(state);
  });

  it("uses the intake's zone, not the server's or UTC", () => {
    // 14 Dec 00:30 in Nairobi is still 13 Dec in UTC and in New York.
    const instant = at("2026-12-13T21:30:00Z");
    expect(localDate(instant, "UTC")).toBe("2026-12-13");
    expect(enrollmentState(eastleigh, instant)).toBe("open");
    expect(enrollmentState({ ...eastleigh, timeZone: "America/New_York" }, instant)).toBe(
      "not_yet_open",
    );
  });

  it("a one-day window is open for that whole local day only", () => {
    const oneDay = {
      ...eastleigh,
      opensOn: "2027-01-31",
      closesOn: "2027-01-31",
    };
    expect(enrollmentState(oneDay, at("2027-01-30T21:00:00Z"))).toBe("open");
    expect(enrollmentState(oneDay, at("2027-01-30T20:59:59Z"))).toBe("not_yet_open");
    expect(enrollmentState(oneDay, at("2027-01-31T21:00:00Z"))).toBe("closed");
  });
});

describe("status, capacity and restrictions", () => {
  const during = at("2027-01-10T09:00:00Z");

  it.each([
    ["draft", "unavailable"],
    ["cancelled", "unavailable"],
    ["suspended", "suspended"],
    ["closed", "closed"],
    ["published", "open"],
  ] as const)("%s intakes are %s", (status, state) => {
    expect(enrollmentState({ ...eastleigh, status }, during)).toBe(state);
  });

  it("is unavailable without both dates", () => {
    expect(enrollmentState({ ...eastleigh, closesOn: null }, during)).toBe("unavailable");
  });

  it("is full when any limit is reached", () => {
    const limits = (a: [number | null, number], b: [number | null, number]) => [
      { capacity: a[0], enrolled: a[1] },
      { capacity: b[0], enrolled: b[1] },
    ];
    expect(enrollmentState({ ...eastleigh, limits: limits([30, 29], [null, 29]) }, during)).toBe(
      "open",
    );
    expect(enrollmentState({ ...eastleigh, limits: limits([30, 30], [null, 30]) }, during)).toBe(
      "full",
    );
    expect(enrollmentState({ ...eastleigh, limits: limits([30, 12], [12, 12]) }, during)).toBe(
      "full",
    );
  });

  it("a closed programme offering is closed", () => {
    expect(enrollmentState({ ...eastleigh, offeringOpen: false }, during)).toBe("closed");
  });
});

describe("time zones", () => {
  it.each(["Africa/Nairobi", "UTC", "America/Argentina/Buenos_Aires"])("accepts %s", (zone) => {
    expect(isValidTimeZone(zone)).toBe(true);
  });
  it.each(["Mars/Olympus", "", "+03:00", "EAT", "Africa/Nairobi; DROP"])("rejects %j", (zone) => {
    expect(isValidTimeZone(zone)).toBe(false);
  });
});
