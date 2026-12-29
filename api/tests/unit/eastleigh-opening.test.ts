import { describe, expect, it } from "vitest";

import { enrollmentState } from "@/modules/academy/availability";

/*
 * The approved Eastleigh intake: applications open on 1 January 2027 and
 * close on 31 January 2027, both days included, in Nairobi (UTC+3). The
 * exact seconds on either side of each boundary are pinned here.
 */
const at = (iso: string) =>
  enrollmentState(
    {
      status: "published",
      timeZone: "Africa/Nairobi",
      opensOn: "2027-01-01",
      closesOn: "2027-01-31",
      limits: [],
    },
    new Date(iso),
  );

describe("Eastleigh intake, 1 to 31 January 2027", () => {
  it.each([
    ["the last second of 2026 in Nairobi", "2026-12-31T23:59:59.999+03:00", "not_yet_open"],
    ["midnight in Nairobi (21:00 UTC the day before)", "2026-12-31T21:00:00Z", "open"],
    ["the first moment of 2027 in Nairobi", "2027-01-01T00:00:00+03:00", "open"],
    ["the last second of 31 January in Nairobi", "2027-01-31T23:59:59.999+03:00", "open"],
    ["the first moment of February in Nairobi", "2027-02-01T00:00:00+03:00", "closed"],
  ])("%s", (_name, instant, state) => {
    expect(at(instant)).toBe(state);
  });
});
