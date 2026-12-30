import { describe, expect, it } from "vitest";

import { parseRetryAfterSeconds } from "@/lib/railkural/sarvam.server";
import { parseRetryAfterHeader } from "@/lib/railkural/speech-engine";

describe("TTS Retry-After parsing", () => {
  const now = Date.parse("Wed, 21 Oct 2015 07:27:00 GMT");

  it("accepts numeric seconds and clamps the wait to 120 seconds", () => {
    expect(parseRetryAfterSeconds("12", now)).toBe(12);
    expect(parseRetryAfterSeconds("999", now)).toBe(120);
    expect(parseRetryAfterHeader("12", now)).toBe(12);
    expect(parseRetryAfterHeader("999", now)).toBe(120);
  });

  it("accepts HTTP-date values", () => {
    const retryAt = "Wed, 21 Oct 2015 07:27:30 GMT";
    expect(parseRetryAfterSeconds(retryAt, now)).toBe(30);
    expect(parseRetryAfterHeader(retryAt, now)).toBe(30);
  });

  it("uses a short safe default for invalid server values", () => {
    expect(parseRetryAfterSeconds("not-a-date", now)).toBe(5);
    expect(parseRetryAfterHeader("not-a-date", now)).toBeUndefined();
  });

  it("does not return a negative wait for dates in the past", () => {
    const past = "Wed, 21 Oct 2015 07:26:00 GMT";
    expect(parseRetryAfterSeconds(past, now)).toBe(1);
    expect(parseRetryAfterHeader(past, now)).toBe(1);
  });
});
