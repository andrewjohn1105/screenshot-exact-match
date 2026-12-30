import fs from "node:fs";
import path from "node:path";
import { defineEventHandler } from "h3";

import {
  buildSecurityHeaders,
  extractSecurityHeaderOptions,
} from "./lib/railkural/request-security";

const SW_PATH = "/sw.js";
const CANDIDATE_FILES = [
  path.resolve(process.cwd(), ".output/public/sw.js"),
  path.resolve(process.cwd(), "public/sw.js"),
];

function readSwFile(): Buffer | null {
  for (const filePath of CANDIDATE_FILES) {
    try {
      if (fs.existsSync(filePath)) {
        const buf = fs.readFileSync(filePath);
        if (buf.byteLength > 0) return buf;
      }
    } catch {
      // Try next candidate path
    }
  }
  return null;
}

export default defineEventHandler((event) => {
  const pathname = event.url?.pathname ?? new URL(event.req.url, "http://localhost").pathname;
  if (pathname !== SW_PATH) return;

  const method = (event.req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return;

  const buf = readSwFile();
  if (!buf) return;

  const securityHeaders = buildSecurityHeaders(
    extractSecurityHeaderOptions(event.url ?? event.req.url, (name) => event.req.headers.get(name)),
  );
  const body = method === "HEAD" ? null : new Uint8Array(buf);
  return new Response(body, {
    status: 200,
    headers: {
      ...securityHeaders,
      "Content-Type": "text/javascript; charset=utf-8",
      "Content-Length": String(buf.byteLength),
      "Cache-Control": "no-cache, must-revalidate",
    },
  });
});
