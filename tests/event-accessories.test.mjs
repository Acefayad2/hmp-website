import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

test("Event Accessories is removed from public and inquiry surfaces", () => {
  for (const file of ["index.html", "inquiry.html", "admin.html", "service-option.js", "review-request-schema.mjs", "seo-schema.js", "sitemap.xml"]) {
    assert.doesNotMatch(read(file), /Event Accessories|event accessories|celebration-accessories/i, file);
  }
  assert.doesNotMatch(read("scripts/build-admin.mjs"), /celebration-accessories/i);
});

test("removed service directory and legacy accessory URLs redirect to the homepage services section", () => {
  const redirects = read("netlify.toml");
  assert.match(redirects, /from = "\/celebration-accessories"\s+to = "\/#services"\s+status = 301/);
  assert.match(redirects, /from = "\/celebration-accessories\.html"\s+to = "\/#services"\s+status = 301/);
  assert.match(redirects, /from = "\/services\/celebration-accessories\/\*"\s+to = "\/#services"\s+status = 301/);
  assert.match(redirects, /from = "\/services"\s+to = "\/#services"\s+status = 301/);
  assert.match(redirects, /from = "\/services\.html"\s+to = "\/#services"\s+status = 301/);
  assert.ok(redirects.indexOf('/services/celebration-accessories/*') < redirects.indexOf('/services/:category/:offering'));
});

test("Our Moments stays out of public navigation and build until launch", () => {
  for (const file of ["index.html", "about.html", "guest-seating.html", "money-table.html", "inquiry.html", "service-option.html", "privacy.html", "404.html"]) {
    const nav = read(file).match(/<nav\b[^>]*aria-label="Main navigation"[^>]*>[\s\S]*?<\/nav>/)?.[0] || "";
    assert.doesNotMatch(nav, /Our Moments|href=["']\/blog(?:\.html)?["']/i, file);
    assert.ok(nav.includes("Inquire"), `${file} must link to Inquire`);
  }
  const redirects = read("netlify.toml");
  for (const path of ["/blog", "/blog.html"]) {
    assert.ok(redirects.includes(`from = "${path}"\n  to = "/"\n  status = 302\n  force = true`));
  }
  assert.doesNotMatch(read("scripts/build-admin.mjs"), /"blog\.(?:html|css|js)"/);
  assert.doesNotMatch(read("sitemap.xml"), /hmpeds\.com\/blog/);
});
