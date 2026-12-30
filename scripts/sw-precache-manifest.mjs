import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const MANIFEST_START_MARKER = "/* __RAILKURAL_BUILD_MANIFEST_START__ */";
export const MANIFEST_END_MARKER = "/* __RAILKURAL_BUILD_MANIFEST_END__ */";

export const REQUIRED_STATIC_PRECACHE_ASSETS = [
  "/manifest.webmanifest",
  "/favicon.svg",
  "/favicon.png",
  "/pwa-192x192.png",
  "/pwa-512x512.png",
  "/pwa-maskable-512x512.png",
  "/apple-touch-icon.png",
  "/audio/TRAN.mp3",
  "/assets/aistudio/RailKural__Voice_of_Every_Station_eceaa4a9.png",
];

function walkFiles(dir, rootDir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, rootDir, out);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, fullPath).split(path.sep).join("/");
      out.push({ fullPath, webPath: `/${rel}` });
    }
  }
  return out;
}

function isExcludedAdminBundle(webPath) {
  return /^\/assets\/admin(?:[-._]|$)/i.test(webPath);
}

/**
 * Discovers production static assets from the built public output directory
 * (`.output/public`) so the service worker precaches actual Vite-hashed JS/CSS
 * bundles, the official logo, favicon, PWA icons, local fonts, and TRAN.mp3.
 */
export function collectProductionPrecacheAssets(publicOutDir) {
  const allFiles = walkFiles(publicOutDir, publicOutDir);
  const byWebPath = new Map();
  for (const item of allFiles) {
    byWebPath.set(item.webPath, item.fullPath);
  }

  const assetSet = new Set();
  const jsAssets = [];
  const cssAssets = [];
  const fontAssets = [];

  for (const webPath of byWebPath.keys()) {
    if (webPath.startsWith("/assets/") && /\.(?:js|mjs|css)$/i.test(webPath)) {
      if (isExcludedAdminBundle(webPath)) continue;
      assetSet.add(webPath);
      if (/\.css$/i.test(webPath)) cssAssets.push(webPath);
      else jsAssets.push(webPath);
      continue;
    }

    if (webPath.startsWith("/fonts/") && /\.(?:woff2|woff|ttf|otf)$/i.test(webPath)) {
      assetSet.add(webPath);
      fontAssets.push(webPath);
    }
  }

  for (const requiredPath of REQUIRED_STATIC_PRECACHE_ASSETS) {
    if (byWebPath.has(requiredPath)) {
      assetSet.add(requiredPath);
    }
  }

  const buildAssets = Array.from(assetSet).sort();

  const hash = crypto.createHash("sha256");
  for (const webPath of buildAssets) {
    const fullPath = byWebPath.get(webPath);
    const stat = fs.statSync(fullPath);
    hash.update(`${webPath}:${stat.size}:`);
    // Hash file contents for small/medium assets so identical names with changed content bust BUILD_ID
    if (stat.size <= 2 * 1024 * 1024) {
      hash.update(fs.readFileSync(fullPath));
    }
    hash.update("\n");
  }
  const buildId = hash.digest("hex").slice(0, 12);

  return {
    buildId,
    buildAssets,
    jsAssets: jsAssets.sort(),
    cssAssets: cssAssets.sort(),
    fontAssets: fontAssets.sort(),
    missingRequired: REQUIRED_STATIC_PRECACHE_ASSETS.filter((p) => !byWebPath.has(p)),
  };
}

export function injectPrecacheManifestIntoSwSource(swSource, manifest) {
  const startIdx = swSource.indexOf(MANIFEST_START_MARKER);
  const endIdx = swSource.indexOf(MANIFEST_END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(
      "Service worker manifest markers are missing in public/sw.js; cannot inject production precache manifest.",
    );
  }

  const replacement = [
    MANIFEST_START_MARKER,
    `const BUILD_ID = ${JSON.stringify(manifest.buildId)};`,
    `const PRECACHE_BUILD_ASSETS = ${JSON.stringify(manifest.buildAssets, null, 2)};`,
    MANIFEST_END_MARKER,
  ].join("\n");

  return (
    swSource.slice(0, startIdx) + replacement + swSource.slice(endIdx + MANIFEST_END_MARKER.length)
  );
}
