import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const normalize = (text) => text.replace(/\s+/g, " ").trim();

test("seating package descriptions match the approved screenshot copy", () => {
  const html = read("guest-seating.html");
  const descriptions = [...html.matchAll(/<a\s+class="price-card"[\s\S]*?<p>([\s\S]*?)<\/p>/g)]
    .map((match) => normalize(match[1]));

  assert.deepEqual(descriptions, [
    "From arrival to seating, our interactive check-in experience guides guests and attendees with ease. They can quickly find their name, confirm their arrival, and display their assigned table number—all within a seamless, sophisticated experience designed to elevate the guest journey.",
    "Simplify on-site registration with an experience that blends innovative technology and refined hospitality. Our in-person registration service allows guests and attendees to register upon arrival through a seamless, organized, and welcoming process.",
    "Designed to make guest arrival effortless. This interactive experience allows guests to quickly find their name, confirm their arrival, and view the event’s floorplan which highlights their exact assigned table and seat —all while creating a seamless, organized, and elevated event experience.",
    "Designed to make guest arrival effortless, this interactive experience allows guests and attendees to register on-site, quickly find their names, confirm their arrival, and view an interactive floor plan highlighting their assigned table and seat—all while creating a seamless, organized, and elevated guest experience.",
  ]);
  assert.equal((html.match(/Starting price \$800/g) || []).length, 2);
  assert.match(html, /Starting price \$1,450/);
  assert.match(html, /Starting price \$1,950/);
});

test("public footers omit admin login and the build does not reinsert it", () => {
  const pages = ["index.html", "about.html", "guest-seating.html", "money-table.html", "inquiry.html", "service-option.html", "privacy.html", "404.html"];
  let footerCount = 0;
  for (const page of pages) {
    const footers = read(page).match(/<footer\b[\s\S]*?<\/footer>/g) || [];
    for (const footer of footers) {
      footerCount += 1;
      assert.doesNotMatch(footer, /Admin login|href=["']\/admin(?:["'/?#]|$)/i, page);
    }
  }
  assert.equal(footerCount, 8);
  assert.doesNotMatch(read("scripts/build-admin.mjs"), /Admin login|withAdminAccess/);
});

test("language assistance is appended to the footer without top positioning", () => {
  const script = read("public-language.js");
  const css = read("public-language.css");
  assert.match(script, /document\.querySelector\("footer"\).*\.append\(bar\)/);
  assert.doesNotMatch(script, /document\.body\.prepend\(bar\)/);
  assert.doesNotMatch(css, /(?:^|\n)\s*(?:top|right|left):/);
  for (const page of ["index.html", "about.html", "guest-seating.html", "money-table.html", "inquiry.html", "service-option.html", "privacy.html"]) {
    assert.match(read(page), /<footer\b[\s\S]*?<\/footer>/, page);
  }
});

test("admin and dashboard routes remain packaged with their existing entry points", () => {
  const build = read("scripts/build-admin.mjs");
  assert.match(build, /copyFile\("admin\.html",/);
  assert.match(build, /entryPoints: \["src\/admin\.js"\]/);
  assert.match(build, /"dashboard\.html"/);
  assert.match(read("dashboard.html"), /href="\/admin"/);
});
