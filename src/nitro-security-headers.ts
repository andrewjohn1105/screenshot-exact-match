import { defineEventHandler } from "h3";

import {
  buildSecurityHeaders,
  extractSecurityHeaderOptions,
} from "./lib/railkural/request-security";

export default defineEventHandler((event) => {
  const targetUrl = event.url ?? event.req.url;
  const options = extractSecurityHeaderOptions(targetUrl, (name) => event.req.headers.get(name));
  const headers = buildSecurityHeaders(options);

  for (const [key, value] of Object.entries(headers)) {
    event.res.headers.set(key, value);
  }
});
