export type ByteRangeResult =
  | { kind: "none" }
  | { kind: "ignore" }
  | { kind: "unsatisfiable"; totalLength: number }
  | { kind: "partial"; start: number; end: number; length: number; totalLength: number };

const SINGLE_BYTE_RANGE_RE = /^bytes=(\d*)-(\d*)$/i;

/**
 * Parses a single-byte HTTP Range header (RFC 9110 §14.1.2).
 * Multi-range or non-byte ranges return `{ kind: "ignore" }` so callers serve 200 OK.
 * Empty, inverted, or out-of-bounds single ranges return `{ kind: "unsatisfiable" }` (416).
 */
export function parseSingleByteRange(
  rangeHeader: string | null | undefined,
  totalLength: number,
): ByteRangeResult {
  if (!rangeHeader || !rangeHeader.trim()) return { kind: "none" };
  if (!Number.isFinite(totalLength) || totalLength <= 0) {
    return { kind: "unsatisfiable", totalLength: Math.max(0, totalLength) };
  }

  const trimmed = rangeHeader.trim();
  if (trimmed.includes(",")) {
    return { kind: "ignore" };
  }

  const match = SINGLE_BYTE_RANGE_RE.exec(trimmed);
  if (!match) {
    return { kind: "ignore" };
  }

  const startRaw = match[1] ?? "";
  const endRaw = match[2] ?? "";
  if (startRaw === "" && endRaw === "") {
    return { kind: "unsatisfiable", totalLength };
  }

  let start: number;
  let end: number;

  if (startRaw === "") {
    const suffixLength = Number.parseInt(endRaw, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return { kind: "unsatisfiable", totalLength };
    }
    start = Math.max(0, totalLength - suffixLength);
    end = totalLength - 1;
  } else {
    start = Number.parseInt(startRaw, 10);
    if (!Number.isFinite(start) || start < 0 || start >= totalLength) {
      return { kind: "unsatisfiable", totalLength };
    }
    if (endRaw === "") {
      end = totalLength - 1;
    } else {
      const parsedEnd = Number.parseInt(endRaw, 10);
      if (!Number.isFinite(parsedEnd) || parsedEnd < start) {
        return { kind: "unsatisfiable", totalLength };
      }
      end = Math.min(parsedEnd, totalLength - 1);
    }
  }

  return {
    kind: "partial",
    start,
    end,
    length: end - start + 1,
    totalLength,
  };
}
