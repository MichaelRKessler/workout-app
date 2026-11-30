import assert from "node:assert/strict";
import test from "node:test";
import { parseSiteOrigin, resolveAuthRedirect, trustedSiteOrigins } from "../convex/lib/authRedirect.ts";
import { signInReturnUrl } from "../lib/safeNext.ts";

const prod = {
  siteUrl: "https://repsandsets.vercel.app",
  additionalSiteUrls: "https://spotter.kessler.llc",
};
const dev = { siteUrl: "http://localhost:3000" };

test("both production origins are allowed and keep their path", () => {
  assert.equal(resolveAuthRedirect("https://spotter.kessler.llc/", prod), "https://spotter.kessler.llc/");
  assert.equal(
    resolveAuthRedirect("https://spotter.kessler.llc/history?day=2026-11-30", prod),
    "https://spotter.kessler.llc/history?day=2026-11-30",
  );
  assert.equal(resolveAuthRedirect("https://repsandsets.vercel.app/", prod), "https://repsandsets.vercel.app/");
  assert.equal(resolveAuthRedirect("https://repsandsets.vercel.app", prod), "https://repsandsets.vercel.app/");
  assert.equal(
    resolveAuthRedirect("https://repsandsets.vercel.app/start?action=repeat", prod),
    "https://repsandsets.vercel.app/start?action=repeat",
  );
});

test("relative redirects go to SITE_URL", () => {
  assert.equal(resolveAuthRedirect("/", prod), "https://repsandsets.vercel.app/");
  assert.equal(resolveAuthRedirect("/routines?x=1#a", prod), "https://repsandsets.vercel.app/routines?x=1#a");
  assert.equal(resolveAuthRedirect("?next=1", prod), "https://repsandsets.vercel.app/?next=1");
});

test("a missing redirect goes to SITE_URL", () => {
  assert.equal(resolveAuthRedirect(undefined, prod), "https://repsandsets.vercel.app");
  assert.equal(resolveAuthRedirect("", prod), "https://repsandsets.vercel.app");
});

test("localhost works on a dev deployment, and dev and prod do not trust each other", () => {
  assert.equal(resolveAuthRedirect("http://localhost:3000/history", dev), "http://localhost:3000/history");
  assert.equal(resolveAuthRedirect("/history", dev), "http://localhost:3000/history");
  assert.throws(() => resolveAuthRedirect("http://localhost:3000/", prod));
  assert.throws(() => resolveAuthRedirect("https://spotter.kessler.llc/", dev));
  assert.throws(() => resolveAuthRedirect("https://repsandsets.vercel.app/", dev));
  // Port is part of the origin.
  assert.throws(() => resolveAuthRedirect("http://localhost:3001/", dev));
});

test("untrusted and deceptive hosts are rejected", () => {
  for (const value of [
    "https://evil.example/",
    "https://spotter.kessler.llc.evil.example/",
    "https://repsandsets.vercel.app.evil.example/",
    "https://evil-repsandsets.vercel.app/",
    "https://other-project.vercel.app/",
    "https://evil.example/https://spotter.kessler.llc",
    "https://spotter.kessler.llc@evil.example/",
    "https://user:pass@spotter.kessler.llc/",
    "https://spotter.kessler.llc:8443/",
    "http://spotter.kessler.llc/",
    "https://kessler.llc/",
    "https://xspotter.kessler.llc/",
  ]) {
    assert.throws(() => resolveAuthRedirect(value, prod), undefined, value);
  }
});

test("protocol-relative, backslash and dot-segment tricks are rejected", () => {
  for (const value of [
    "//evil.example/",
    "//spotter.kessler.llc.evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/.//evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
  ]) {
    assert.throws(() => resolveAuthRedirect(value, prod), undefined, JSON.stringify(value));
  }
});

test("unexpected schemes are rejected", () => {
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,hi",
    "ftp://spotter.kessler.llc/",
    "file:///etc/passwd",
    "spotter://open",
    "mailto:a@b.c",
  ]) {
    assert.throws(() => resolveAuthRedirect(value, prod), undefined, value);
  }
});

test("malformed redirects are rejected", () => {
  for (const value of ["https://", "http://[::1", "not a url", "spotter.kessler.llc", "x".repeat(3000)]) {
    assert.throws(() => resolveAuthRedirect(value, prod), undefined, value.slice(0, 40));
  }
});

test("configured origins must be bare https origins (http only for localhost)", () => {
  assert.equal(parseSiteOrigin("https://spotter.kessler.llc/"), "https://spotter.kessler.llc");
  assert.equal(parseSiteOrigin(" http://127.0.0.1:3000 "), "http://127.0.0.1:3000");
  assert.throws(() => parseSiteOrigin("http://spotter.kessler.llc"));
  assert.throws(() => parseSiteOrigin("https://spotter.kessler.llc/app"));
  assert.throws(() => parseSiteOrigin("https://*.vercel.app"));
  assert.throws(() => parseSiteOrigin("spotter.kessler.llc"));
  assert.throws(() => trustedSiteOrigins({ siteUrl: undefined }));
  assert.throws(() => trustedSiteOrigins({ siteUrl: "https://a.example", additionalSiteUrls: "https://b.example/path" }));
  const { primary, all } = trustedSiteOrigins({
    siteUrl: "https://repsandsets.vercel.app/",
    additionalSiteUrls: " https://spotter.kessler.llc , ,https://repsandsets.vercel.app",
  });
  assert.equal(primary, "https://repsandsets.vercel.app");
  assert.deepEqual([...all], ["https://repsandsets.vercel.app", "https://spotter.kessler.llc"]);
});

test("the sign-in page asks to come back to its own origin", () => {
  assert.equal(signInReturnUrl(null, "https://spotter.kessler.llc"), "https://spotter.kessler.llc/");
  assert.equal(
    signInReturnUrl("/start?action=repeat", "https://spotter.kessler.llc"),
    "https://spotter.kessler.llc/start?action=repeat",
  );
  assert.equal(signInReturnUrl("//evil.example", "https://spotter.kessler.llc"), "https://spotter.kessler.llc/");
  assert.equal(signInReturnUrl("https://evil.example/x", "https://repsandsets.vercel.app"), "https://repsandsets.vercel.app/");
  // And what it sends is accepted by the backend for both domains.
  for (const origin of ["https://spotter.kessler.llc", "https://repsandsets.vercel.app"]) {
    const url = signInReturnUrl("/history", origin);
    assert.equal(resolveAuthRedirect(url, prod), `${origin}/history`);
  }
});
