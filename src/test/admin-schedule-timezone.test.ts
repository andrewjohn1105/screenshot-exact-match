import { describe, expect, it } from "vitest";

import { toDateTimeLocalInputValue } from "@/lib/railkural/admin-types";

describe("toDateTimeLocalInputValue", () => {
  it("formats a stored timestamp in local time and preserves its instant when parsed again", () => {
    const stored = "2026-12-31T04:30:00.000Z";
    const inputValue = toDateTimeLocalInputValue(stored);

    expect(inputValue).toMatch(/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$/);
    expect(new Date(inputValue).getTime()).toBe(
      Math.floor(new Date(stored).getTime() / 60_000) * 60_000,
    );
  });

  it("returns an empty value for missing or invalid timestamps", () => {
    expect(toDateTimeLocalInputValue(null)).toBe("");
    expect(toDateTimeLocalInputValue(undefined)).toBe("");
    expect(toDateTimeLocalInputValue("not-a-date")).toBe("");
  });
});
