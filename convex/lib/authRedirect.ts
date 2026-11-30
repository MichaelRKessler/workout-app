/**
 * Where Google sign-in may send the browser back to.
 *
 * The site is served from more than one origin (for example
 * https://repsandsets.vercel.app and https://spotter.kessler.llc). Sign-in
 * keeps its one-time verifier in a cookie on the origin that started it, so the
 * OAuth callback has to return to that same origin or the code exchange fails.
 *
 * Trusted origins come from the Convex deployment's environment:
 * - `SITE_URL`: the main origin. Relative redirects and sign-ins without a
 *   `redirectTo` go here.
 * - `ADDITIONAL_SITE_URLS`: optional, comma-separated extra origins, such as
 *   `https://spotter.kessler.llc`.
 *
 * Each deployment trusts only its own list, so a dev deployment
 * (`http://localhost:3000`) never trusts production origins and vice versa.
 * Origins are compared exactly (scheme, host and port) after URL parsing.
 * Anything else throws, which is how Convex Auth's own default rejects a bad
 * `redirectTo`.
 */

const MAX_REDIRECT_LENGTH = 2048;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type AuthRedirectEnv = {
  siteUrl: string | undefined;
  additionalSiteUrls?: string | undefined;
};

/** Parse one configured origin. Throws on anything that is not a bare origin. */
export function parseSiteOrigin(value: string, name = "SITE_URL"): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`${name} entry is not a URL: ${value}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`${name} entry must use https: ${value}`);
  }
  if (url.protocol === "http:" && !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error(`${name} entry must use https unless it is localhost: ${value}`);
  }
  if (!/^(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*|\[[0-9a-f:.]+\])$/.test(url.hostname)) {
    throw new Error(`${name} entry must be one exact host name, not a pattern: ${value}`);
  }
  if (url.username !== "" || url.password !== "") {
    throw new Error(`${name} entry must not contain credentials: ${value}`);
  }
  if ((url.pathname !== "/" && url.pathname !== "") || url.search !== "" || url.hash !== "") {
    throw new Error(`${name} entry must be an origin with no path: ${value}`);
  }
  return url.origin;
}

/** The main origin followed by the additional ones, without duplicates. */
export function trustedSiteOrigins(env: AuthRedirectEnv): { primary: string; all: Set<string> } {
  if (!env.siteUrl || env.siteUrl.trim() === "") {
    throw new Error("Missing environment variable `SITE_URL`");
  }
  const primary = parseSiteOrigin(env.siteUrl, "SITE_URL");
  const all = new Set([primary]);
  for (const entry of (env.additionalSiteUrls ?? "").split(",")) {
    if (entry.trim() !== "") {
      all.add(parseSiteOrigin(entry, "ADDITIONAL_SITE_URLS"));
    }
  }
  return { primary, all };
}

/**
 * The absolute URL to send the browser to after the OAuth callback.
 * `redirectTo` may be a path on the main origin ("/history", "?x=1") or an
 * absolute URL on one of the trusted origins. Throws otherwise.
 */
export function resolveAuthRedirect(redirectTo: string | undefined, env: AuthRedirectEnv): string {
  const { primary, all } = trustedSiteOrigins(env);
  if (redirectTo === undefined || redirectTo === "") {
    return primary;
  }
  if (typeof redirectTo !== "string" || redirectTo.length > MAX_REDIRECT_LENGTH) {
    throw invalid(redirectTo);
  }
  // Browsers drop tabs and newlines and read "\" as "/", which can turn a
  // harmless-looking value into another host. Refuse them outright.
  if (/[\u0000-\u001f\u007f\\]/.test(redirectTo)) {
    throw invalid(redirectTo);
  }

  const isRelative = redirectTo.startsWith("?") || (redirectTo.startsWith("/") && !redirectTo.startsWith("//"));
  let url: URL;
  try {
    url = isRelative ? new URL(redirectTo, `${primary}/`) : new URL(redirectTo);
  } catch {
    throw invalid(redirectTo);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw invalid(redirectTo);
  }
  if (url.username !== "" || url.password !== "") {
    throw invalid(redirectTo);
  }
  if (!all.has(url.origin)) {
    throw invalid(redirectTo);
  }
  // Dot segments collapse during parsing, so "/.//evil.example" can come back
  // as "//evil.example", which a browser would read as another host.
  if (url.pathname.startsWith("//")) {
    throw invalid(redirectTo);
  }
  return url.href;
}

function invalid(redirectTo: unknown): Error {
  return new Error(`Invalid \`redirectTo\` ${String(redirectTo).slice(0, 200)}: not a trusted site origin`);
}
