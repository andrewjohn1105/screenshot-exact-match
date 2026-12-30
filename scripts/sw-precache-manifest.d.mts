export interface PrecacheManifestResult {
  buildId: string;
  buildAssets: string[];
  jsAssets: string[];
  cssAssets: string[];
  fontAssets: string[];
  missingRequired: string[];
}

export const MANIFEST_START_MARKER: string;
export const MANIFEST_END_MARKER: string;
export const REQUIRED_STATIC_PRECACHE_ASSETS: string[];

export function collectProductionPrecacheAssets(publicOutDir: string): PrecacheManifestResult;
export function injectPrecacheManifestIntoSwSource(
  swSource: string,
  manifest: Pick<PrecacheManifestResult, "buildId" | "buildAssets">,
): string;
