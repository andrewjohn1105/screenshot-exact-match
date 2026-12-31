import { describe, expect, it } from "vitest";

import { optionalIsoDateSchema } from "@/lib/railkural/admin-types";

describe("Admin schedule date validation", () => {
  it("rejects calendar dates that JavaScript would otherwise roll into the following month", () => {
    expect(optionalIsoDateSchema.safeParse("2027-02-28T10:00").success).toBe(true);
    expect(optionalIsoDateSchema.safeParse("2027-02-30T10:00").success).toBe(false);
    expect(optionalIsoDateSchema.safeParse("2027-13-01T10:00").success).toBe(false);
    expect(optionalIsoDateSchema.safeParse("not-a-date").success).toBe(false);
    expect(optionalIsoDateSchema.safeParse("").data).toBeNull();
  });
});
