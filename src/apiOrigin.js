export const railwayOrigin = "https://prepx-production-26467cec.up.railway.app";

// Ignore stale Pages settings on both build and request paths.
export function apiOrigin(value) {
  const configured = value?.trim().replace(/\/+$/, "");
  if (!configured) return railwayOrigin;
  const url = new URL(configured);
  if (url.hostname.endsWith(".onvoroa.com")) return railwayOrigin;
  return configured;
}
