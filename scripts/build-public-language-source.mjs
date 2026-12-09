import { parse } from "parse5";
import { readFile, writeFile } from "node:fs/promises";

const pages = ["index.html", "about.html", "services.html", "guest-seating.html", "money-table.html", "celebration-accessories.html", "inquiry.html", "privacy.html", "blog.html"];
const skip = new Set(["script", "style", "noscript", "svg", "option"]);
const manifest = {};
for (const file of pages) {
  const source = await readFile(file, "utf8");
  const document = parse(source);
  const texts = new Set();
  const walk = (node, hidden = false) => {
    const excluded = hidden || skip.has(node.tagName) || node.attrs?.some(attr => attr.name === "translate" && attr.value === "no");
    if (excluded) return;
    if (node.nodeName === "#text") {
      const value = node.value.trim();
      if (value && value.length <= 2400) texts.add(value);
    }
    for (const attr of node.attrs || []) {
      if (["placeholder", "aria-label", "title"].includes(attr.name) ||
          (attr.name === "value" && node.tagName === "input" && node.attrs.some(item => item.name === "type" && ["submit", "button"].includes(item.value)))) {
        const value = attr.value.trim();
        if (value && value.length <= 2400) texts.add(value);
      }
    }
    for (const child of node.childNodes || []) walk(child, excluded);
  };
  walk(document);
  manifest[file === "index.html" ? "/" : `/${file}`] = [...texts].sort();
}
manifest["/index.html"] = manifest["/"];
const json = JSON.stringify(manifest, null, 2) + "\n";
await Promise.all([
  writeFile("netlify/functions/public-language-source.json", json),
  writeFile("public-language-source.json", json),
]);
