// Temporary: proves that only the Admin is checked when only the Admin changes.
import { describe, expect, it } from "vitest";

import { attentionItems, type Overview } from "@/lib/dashboard/attention";

const empty: Overview = { admissions: null, payments: null, intakes: null, enrollments: null, enquiries: null };

describe("attentionItems", () => {
  it.skip("is skipped on purpose", () => {
    expect(1).toBe(2);
  });

  it("lists only what is waiting, most urgent first, and nothing outside the administrator's access", () => {
    expect(attentionItems(undefined)).toEqual([]);
    expect(attentionItems(empty)).toEqual([]);

    const items = attentionItems({
      ...empty,
      payments: {
        lastThirtyDays: [],
        inProgress: 2,
        openIssues: 1,
        cashLastThirtyDays: [],
        outstandingRegistration: [],
      },
      enquiries: { newPartnership: 0, newContact: 3, recent: [] },
      intakes: {
        drafts: 0,
        published: [
          {
            id: "i1",
            name: "A",
            opensOn: null,
            closesOn: null,
            applications: 0,
            capacity: null,
            placesTaken: 0,
            window: "no_dates",
          },
          {
            id: "i2",
            name: "B",
            opensOn: "2026-12-01",
            closesOn: "2027-01-01",
            applications: 0,
            capacity: 20,
            placesTaken: 0,
            window: "open",
          },
        ],
      },
    });
    expect(items.map((i) => [i.key, i.count])).toEqual([
      ["payment-issues", 1],
      ["messages", 3],
      ["undated-intakes", 1],
    ]);
    expect(items[0].urgent).toBe(true);
  });
});
