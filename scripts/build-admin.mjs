import { build } from "esbuild";
import { copyFile, mkdir, rm } from "node:fs/promises";

await import("./build-public-language-source.mjs");

const outputDirectory = process.env.HMP_BUILD_DIR || "dist";
await rm(outputDirectory, { recursive: true, force: true });
await mkdir(`${outputDirectory}/assets/brand`, { recursive: true });

const productionFiles = [
  "index.html",
  "blog.html",
  "blog.css",
  "blog.js",
  "identity-landing.js",
  "about.html",
  "services.html",
  "guest-seating.html",
  "money-table.html",
  "inquiry.html",
  "conversation.html",
  "conversation.css",
  "conversation.js",
  "client-hub-languages.mjs",
  "public-language.js",
  "public-language.css",
  "public-language-source.json",
  "client-hub.js",
  "document-versions.mjs",
  "document-expiry.mjs",
  "receipt-template.mjs",
  "invoice-status.mjs",
  "proposal-ui.js",
  "calendar-link.js",
  "calendar-date.mjs",
  "document-message-ui.js",
  "document-message.css",
  "attachment-ui.js",
  "attachment-preview.css",
  "agreement.html",
  "agreement.css",
  "agreement-client.mjs",
  "agreement-draft.mjs",
  "agreement-progress.mjs",
  "signature-pad.mjs",
  "agreement-ui.mjs",
  "agreement-formatting.mjs",
  "text-formatting.mjs",
  "message-formatting.mjs",
  "agreement-schema.mjs",
  "information-form-schema.mjs",
  "information-form-ui.mjs",
  "information-client.mjs",
  "review.html",
  "review-client.mjs",
  "review-request-schema.mjs",
  "service-option.html",
  "service-option.js",
  "seo-schema.js",
  "privacy.html",
  "dashboard.html",
  "dashboard.css",
  "dashboard-search.js",
  "page-search.js",
  "page-search.css",
  "404.html",
  "styles.css",
  "mobile.css",
  "pages.css",
  "brand.css",
  "script.js",
  "hero-slideshow.css",
  "hero-slideshow.js",
  "sitemap.xml",
  "assets/hmp-hero.png",
  "assets/hmp-hero.webp",
  "assets/hmp-hero-no-screen-2026.webp",
  "assets/corporate-gala-hero-2026.webp",
  "assets/corporate-gala-empty-hero-2026.webp",
  "assets/corporate-reception-gallery-2026.webp",
  "assets/gallery-corporate-event-2026.webp",
  "assets/gallery-engagement-party-2026.webp",
  "assets/gallery-graduation-party-2026.webp",
  "assets/hero-wedding-higgsfield.webp",
  "assets/hero-graduation-2027-higgsfield.webp",
  "assets/hero-birthday-higgsfield.webp",
  "assets/hmp-hero-welcome.webp",
  "assets/guest-check-in-kiosks.webp",
  "assets/guest-check-in-desk.webp",
  "assets/guest-check-in-baby-shower.webp",
  "assets/gallery-arrival-v2.webp",
  "assets/gallery-details-v2.webp",
  "assets/gallery-reception-v2.webp",
  "assets/modern-reception.jpg",
  "assets/modern-reception.webp",
  "assets/modern-guest-arrival.jpg",
  "assets/modern-guest-arrival.webp",
  "assets/modern-guest-arrival-no-screen.webp",
  "assets/modern-money-table.jpg",
  "assets/modern-money-table.webp",
  "assets/money-machine-table.webp",
  "assets/brand/hmp-logo-2026.png",
  "assets/brand/hmp-logo-header-2026.png",
  "src/agreement-text-editor.js",
  "src/back-to-top.js",
  "src/rich-text-fields.js",
];

await Promise.all(
  productionFiles.map(async (file) => {
    const destination = `${outputDirectory}/${file}`;
    await mkdir(destination.split("/").slice(0, -1).join("/"), {
      recursive: true,
    });

    // The repository is the source of truth for deploys. Fetching these files
    // from production can silently roll a new deploy back to an older version.
    await copyFile(file, destination);
  }),
);

await Promise.all([
  copyFile("admin.html", `${outputDirectory}/admin.html`),
  copyFile("admin.css", `${outputDirectory}/admin.css`),
  copyFile("robots.txt", `${outputDirectory}/robots.txt`),
]);

await build({
  entryPoints: ["src/admin.js"],
  outfile: `${outputDirectory}/assets/admin.js`,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2022"],
  minify: true,
  sourcemap: false,
});
