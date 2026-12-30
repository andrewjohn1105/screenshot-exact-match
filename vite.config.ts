// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

import {
  collectProductionPrecacheAssets,
  injectPrecacheManifestIntoSwSource,
} from "./scripts/sw-precache-manifest.mjs";

function computeNitroEtag(content: Buffer): string {
  const hash = crypto.createHash("sha1").update(content).digest("base64").replace(/=+$/, "");
  return `"${content.byteLength.toString(16)}-${hash}"`;
}

function syncServerBundleForPwa(serverEntryPath: string, swOutPath: string): void {
  if (!fs.existsSync(serverEntryPath) || !fs.existsSync(swOutPath)) return;

  const swBytes = fs.readFileSync(swOutPath);
  const swStat = fs.statSync(swOutPath);
  const swEtag = computeNitroEtag(swBytes);
  const swMtime = swStat.mtime.toISOString();

  let serverSource = fs.readFileSync(serverEntryPath, "utf8");

  // 1. Keep Nitro's compiled static metadata for /sw.js identical to the injected file on disk
  const swAssetRegex =
    /("\/sw\.js":\s*\{[\s\S]*?"etag":\s*)"(?:\\.|[^"])*"([\s\S]*?"mtime":\s*)"[^"]*"([\s\S]*?"size":\s*)\d+/;
  if (!swAssetRegex.test(serverSource)) {
    throw new Error(
      `[RailKural PWA] Failed to locate "/sw.js" static metadata entry in ${serverEntryPath}`,
    );
  }
  serverSource = serverSource.replace(
    swAssetRegex,
    `$1${JSON.stringify(swEtag)}$2"${swMtime}"$3${swBytes.byteLength}`,
  );

  // 2. Ensure globalMiddleware runs custom handlers (/sw.js, /audio/TRAN.mp3) BEFORE static_default
  const globalMwRegex = /var globalMiddleware = \[([^\]]+)\]\.filter\(Boolean\);/;
  const match = serverSource.match(globalMwRegex);
  if (!match || !match[1]) {
    throw new Error(
      `[RailKural PWA] Failed to locate globalMiddleware definition in ${serverEntryPath}`,
    );
  }
  const items = match[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const staticEntry = "toEventHandler(static_default)";
  if (items.includes(staticEntry) && items[items.length - 1] !== staticEntry) {
    const reordered = [...items.filter((item) => item !== staticEntry), staticEntry];
    serverSource = serverSource.replace(
      globalMwRegex,
      `var globalMiddleware = [${reordered.join(", ")}].filter(Boolean);`,
    );
  }

  fs.writeFileSync(serverEntryPath, serverSource, "utf8");
}

function railKuralPwaPrecacheModule() {
  return (nitro: {
    options: {
      rootDir: string;
      output: { dir: string; publicDir: string; serverDir?: string };
      handlers: Array<{ handler: string; middleware?: boolean; route?: string; lazy?: boolean }>;
      routeRules?: Record<string, { headers?: Record<string, string> }>;
      publicAssets?: Array<{ dir: string; baseURL?: string }>;
    };
    hooks: {
      hook: (name: string, cb: () => void | Promise<void>) => void;
    };
  }) => {
    nitro.options.routeRules = {
      ...(nitro.options.routeRules ?? {}),
      "/sw.js": {
        ...(nitro.options.routeRules?.["/sw.js"] ?? {}),
        headers: {
          ...(nitro.options.routeRules?.["/sw.js"]?.headers ?? {}),
          "Cache-Control": "no-cache, must-revalidate",
        },
      },
    };

    // Register security headers, /sw.js, and /audio/TRAN.mp3 handlers as global middleware (no `route`),
    // then move Nitro's static_default to the end of globalMiddleware in the compiled bundle.
    const securityHandler = path.resolve(nitro.options.rootDir, "src/nitro-security-headers.ts");
    const swHandler = path.resolve(nitro.options.rootDir, "src/nitro-sw.ts");
    const tranHandler = path.resolve(nitro.options.rootDir, "src/nitro-tran-range.ts");
    const existing = nitro.options.handlers ?? [];
    const toPrepend: Array<{ handler: string; middleware: boolean; lazy: boolean }> = [];
    if (!existing.some((h) => h.handler === securityHandler)) {
      toPrepend.push({ handler: securityHandler, middleware: true, lazy: false });
    }
    if (!existing.some((h) => h.handler === swHandler)) {
      toPrepend.push({ handler: swHandler, middleware: true, lazy: false });
    }
    if (!existing.some((h) => h.handler === tranHandler)) {
      toPrepend.push({ handler: tranHandler, middleware: true, lazy: false });
    }
    if (toPrepend.length > 0) {
      nitro.options.handlers = [...toPrepend, ...existing];
    }

    const writeSwManifest = (isCompiledPhase: boolean) => {
      const publicOutDir = path.resolve(nitro.options.output.publicDir);
      const swOutPath = path.join(publicOutDir, "sw.js");
      const swSrcPath = path.resolve(nitro.options.rootDir, "public/sw.js");
      const templatePath = fs.existsSync(swSrcPath) ? swSrcPath : swOutPath;
      if (!fs.existsSync(templatePath) || !fs.existsSync(publicOutDir)) return;

      const manifest = collectProductionPrecacheAssets(publicOutDir);
      if (manifest.missingRequired.length > 0 && isCompiledPhase) {
        console.warn(
          `[RailKural PWA] Missing required precache assets in ${publicOutDir}: ${manifest.missingRequired.join(", ")}`,
        );
      }

      const swTemplate = fs.readFileSync(templatePath, "utf8");
      const builtSw = injectPrecacheManifestIntoSwSource(swTemplate, manifest);
      fs.mkdirSync(publicOutDir, { recursive: true });
      fs.writeFileSync(swOutPath, builtSw, "utf8");

      if (isCompiledPhase) {
        const serverDir = path.resolve(
          nitro.options.output.serverDir ?? path.join(nitro.options.output.dir, "server"),
        );
        syncServerBundleForPwa(path.join(serverDir, "index.mjs"), swOutPath);
        console.log(
          `[RailKural PWA] Injected precache manifest (${manifest.buildId}): ${manifest.buildAssets.length} assets (${manifest.jsAssets.length} JS, ${manifest.cssAssets.length} CSS, ${manifest.fontAssets.length} fonts).`,
        );
      }
    };

    nitro.hooks.hook("build:before", () => writeSwManifest(false));
    nitro.hooks.hook("compiled", () => writeSwManifest(true));
  };
}

const nitroConfig = {
  preset: "node-server",
  modules: [railKuralPwaPrecacheModule()],
};

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  nitro: nitroConfig as { preset: string },
  vite: {
    server: {
      host: "0.0.0.0",
      port: 3000,
      allowedHosts: true,
    },
  },
});
