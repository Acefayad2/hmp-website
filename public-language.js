import { clientHubLanguages } from "/client-hub-languages.mjs";

const pages = ["index", "about", "services", "guest-seating", "money-table", "celebration-accessories", "inquiry", "privacy", "blog"];
const route = location.pathname.replace(/\/$/, "") || "/";
const slug = route === "/" ? "index" : route.slice(1).replace(/\.html$/, "");
const path = pages.includes(slug) ? (slug === "index" ? "/" : `/${slug}.html`) : null;
if (path) {
  const bar = document.createElement("aside");
  bar.className = "language-assistance";
  bar.setAttribute("aria-label", "Language assistance");
  bar.innerHTML = `<label for="hmp-public-language">Language assistance</label><select id="hmp-public-language" aria-label="Choose website language"></select><span class="language-assistance__status" role="status" aria-live="polite"></span>`;
  const selector = bar.querySelector("select");
  const status = bar.querySelector(".language-assistance__status");
  for (const [code, english, local] of clientHubLanguages) {
    const option = document.createElement("option");
    option.value = code;
    option.textContent = `${local} · ${english}`;
    selector.append(option);
  }
  document.body.prepend(bar);
  const skip = "script, style, noscript, svg, .language-assistance, [translate='no'], [contenteditable], option";
  const entries = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.parentElement || node.parentElement.closest(skip)) continue;
    const text = node.textContent.trim();
    if (!text || text.length > 2400) continue;
    const source = node.textContent;
    entries.push({ source: source.trim(), connected: () => node.isConnected,
      set: value => {
        const leading = source.match(/^\s*/)?.[0] || "";
        const trailing = source.match(/\s*$/)?.[0] || "";
        node.textContent = leading + value + trailing;
      } });
  }
  for (const element of document.body.querySelectorAll("[placeholder], [aria-label], [title], input[type='submit'], input[type='button']")) {
    if (element.closest(skip)) continue;
    for (const name of ["placeholder", "aria-label", "title", "value"]) {
      if (!element.hasAttribute(name) || (name === "value" && !["submit", "button"].includes(element.type))) continue;
      const source = element.getAttribute(name);
      if (!source?.trim() || source.length > 2400) continue;
      entries.push({ source: source.trim(), connected: () => element.isConnected,
        set: value => element.setAttribute(name, value) });
    }
  }
  const batches = [];
  let batch = [], length = 0;
  for (const entry of entries) {
    const size = entry.source.length;
    if (batch.length && (batch.length >= 35 || length + size > 7000)) {
      batches.push(batch); batch = []; length = 0;
    }
    batch.push(entry); length += size;
  }
  if (batch.length) batches.push(batch);
  const sourcePromise = fetch("/public-language-source.json").then(response => {
    if (!response.ok) throw new Error("Language source unavailable");
    return response.json();
  });
  let generation = 0;
  const apply = async (language) => {
    const current = ++generation;
    for (const entry of entries) if (entry.connected()) entry.set(entry.source);
    document.documentElement.lang = language;
    document.documentElement.dir = ["ar", "ar-EG", "ur"].includes(language) ? "rtl" : "ltr";
    if (language === "en") { status.textContent = ""; return; }
    status.textContent = "Translating…";
    let allowed;
    try { allowed = new Set((await sourcePromise)[path === "/index.html" ? "/" : path]); }
    catch { status.textContent = "Translation is temporarily unavailable."; return; }
    const results = await Promise.allSettled(batches.map(async group => {
      const translatable = group.filter(entry => allowed.has(entry.source));
      if (!translatable.length) return;
        const response = await fetch("/api/hmp-public-translation", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ page: path, language, texts: translatable.map(entry => entry.source) }),
        });
        if (!response.ok) throw new Error("Translation unavailable");
        const { translations } = await response.json();
        if (!Array.isArray(translations) || translations.length !== translatable.length) throw new Error("Invalid translation");
        translatable.forEach((entry, index) => {
          if (current !== generation || !entry.connected()) return;
          entry.set(translations[index]);
        });
    }));
    const failures = results.filter(result => result.status === "rejected").length;
    if (current === generation) status.textContent = failures ? "Some text could not be translated. Please try again." : "";
  };
  selector.addEventListener("change", () => {
    try { localStorage.setItem("hmp-public-language", selector.value); } catch {}
    apply(selector.value);
  });
  let saved = "en";
  try { saved = localStorage.getItem("hmp-public-language") || "en"; } catch {}
  if (clientHubLanguages.some(([code]) => code === saved)) { selector.value = saved; apply(saved); }
}
