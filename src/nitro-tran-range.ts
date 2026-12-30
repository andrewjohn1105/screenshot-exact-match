import fs from "node:fs";
import path from "node:path";
import { defineEventHandler } from "h3";

import { parseSingleByteRange } from "./lib/railkural/byte-range";
import {
  buildSecurityHeaders,
  extractSecurityHeaderOptions,
} from "./lib/railkural/request-security";

const TRAN_PATH = "/audio/TRAN.mp3";
const CANDIDATE_FILES = [
  path.resolve(process.cwd(), ".output/public/audio/TRAN.mp3"),
  path.resolve(process.cwd(), "public/audio/TRAN.mp3"),
];

let cachedBytes: Uint8Array | null = null;

function readTranBytes(): Uint8Array | null {
  if (cachedBytes) return cachedBytes;
  for (const filePath of CANDIDATE_FILES) {
    try {
      if (fs.existsSync(filePath)) {
        const buf = fs.readFileSync(filePath);
        if (buf.byteLength > 0) {
          cachedBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
          return cachedBytes;
        }
      }
    } catch {
      // Try next candidate path
    }
  }
  return null;
}

export default defineEventHandler((event) => {
  const pathname = event.url?.pathname ?? new URL(event.req.url).pathname;
  if (pathname !== TRAN_PATH) return;

  const method = (event.req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return;

  const data = readTranBytes();
  if (!data) return;

  const totalLength = data.byteLength;
  const rangeResult = parseSingleByteRange(event.req.headers.get("range"), totalLength);
  const securityHeaders = buildSecurityHeaders(
    extractSecurityHeaderOptions(event.url ?? event.req.url, (name) => event.req.headers.get(name)),
  );

  if (rangeResult.kind === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      statusText: "Range Not Satisfiable",
      headers: {
        ...securityHeaders,
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes */${totalLength}`,
      },
    });
  }

  if (rangeResult.kind === "partial") {
    const body = method === "HEAD" ? null : data.slice(rangeResult.start, rangeResult.end + 1);
    return new Response(body, {
      status: 206,
      statusText: "Partial Content",
      headers: {
        ...securityHeaders,
        "Content-Type": "audio/mpeg",
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes ${rangeResult.start}-${rangeResult.end}/${totalLength}`,
        "Content-Length": String(rangeResult.length),
        "Cache-Control": "public, max-age=86400",
      },
    });
  }

  return new Response(method === "HEAD" ? null : data.slice(0), {
    status: 200,
    headers: {
      ...securityHeaders,
      "Content-Type": "audio/mpeg",
      "Accept-Ranges": "bytes",
      "Content-Length": String(totalLength),
      "Cache-Control": "public, max-age=86400",
    },
  });
});
