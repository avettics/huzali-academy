import { describe, expect, it } from "vitest";

import { formatMinor, parseAmountToMinor, sumMinor } from "@/shared/money";

describe("money", () => {
  it.each([
    ["9,999", 999_900],
    ["9999", 999_900],
    ["9999.5", 999_950],
    ["9999.05", 999_905],
    ["0.10", 10],
    ["1,234,567.89", 123_456_789],
  ])("parses %s exactly", (input, minor) => {
    expect(parseAmountToMinor(input)).toBe(minor);
  });

  it("avoids floating-point error", () => {
    expect(parseAmountToMinor("0.1") + parseAmountToMinor("0.2")).toBe(parseAmountToMinor("0.3"));
    expect(sumMinor([10, 20])).toBe(30);
  });

  it.each(["", "-5", "9.999", "1,23", "abc", "1e3", "9 999", "NaN", "99999999999999999999"])(
    "rejects %j",
    (input) => {
      expect(() => parseAmountToMinor(input)).toThrow(RangeError);
    },
  );

  it("formats minor units", () => {
    expect(formatMinor(999_900)).toBe("9999.00");
    expect(formatMinor(5)).toBe("0.05");
    expect(() => formatMinor(-1)).toThrow();
    expect(() => formatMinor(1.5)).toThrow();
  });
});
