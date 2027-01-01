import { clientHubLanguages } from "/client-hub-languages.mjs";

const assistance = {
  en: ["Language assistance", "Translating…", "Some text could not be translated. Please try again."],
  "zh-Hans": ["语言协助", "正在翻译…", "部分内容无法翻译，请重试。"],
  hi: ["भाषा सहायता", "अनुवाद हो रहा है…", "कुछ पाठ का अनुवाद नहीं हो सका। कृपया फिर प्रयास करें।"],
  es: ["Asistencia lingüística", "Traduciendo…", "No se pudo traducir parte del texto. Inténtelo de nuevo."],
  fr: ["Assistance linguistique", "Traduction en cours…", "Certains textes n’ont pas pu être traduits. Veuillez réessayer."],
  ar: ["المساعدة اللغوية", "جارٍ الترجمة…", "تعذرت ترجمة بعض النصوص. يُرجى المحاولة مرة أخرى."],
  bn: ["ভাষা সহায়তা", "অনুবাদ হচ্ছে…", "কিছু লেখা অনুবাদ করা যায়নি। আবার চেষ্টা করুন।"],
  pt: ["Assistência linguística", "Traduzindo…", "Parte do texto não pôde ser traduzida. Tente novamente."],
  ru: ["Языковая помощь", "Идёт перевод…", "Часть текста не удалось перевести. Повторите попытку."],
  ur: ["زبان کی معاونت", "ترجمہ ہو رہا ہے…", "کچھ متن کا ترجمہ نہیں ہو سکا۔ دوبارہ کوشش کریں۔"],
  id: ["Bantuan bahasa", "Menerjemahkan…", "Sebagian teks tidak dapat diterjemahkan. Coba lagi."],
  de: ["Sprachunterstützung", "Wird übersetzt…", "Ein Teil des Textes konnte nicht übersetzt werden. Bitte erneut versuchen."],
  ja: ["言語サポート", "翻訳中…", "一部のテキストを翻訳できませんでした。もう一度お試しください。"],
  "ar-EG": ["المساعدة اللغوية", "جاري الترجمة…", "في نصوص ما اتترجمتش. حاول تاني."],
};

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
  const label = bar.querySelector("label");
  for (const [code, english, local] of clientHubLanguages) {
    const option = document.createElement("option");
    option.value = code;
    option.textContent = `${local} · ${english}`;
    selector.append(option);
  }
  (document.querySelector("footer") || document.body).append(bar);
  const skip = "script, style, noscript, svg, .language-assistance, [translate='no'], [contenteditable], option";
  const entries = [];
  const seenText = new WeakSet();
  const seenAttributes = new WeakMap();
  const collect = (dynamic = false) => {
    const added = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (seenText.has(node) || !node.parentElement || node.parentElement.closest(skip)) continue;
      const source = node.textContent;
      if (!source.trim() || source.length > 2400) continue;
      seenText.add(node);
      const entry = { source: source.trim(), dynamic, connected: () => node.isConnected,
        set: value => {
          const leading = source.match(/^\s*/)?.[0] || "";
          const trailing = source.match(/\s*$/)?.[0] || "";
          node.textContent = leading + value + trailing;
        } };
      entries.push(entry); added.push(entry);
    }
    for (const element of document.body.querySelectorAll("[placeholder], [aria-label], [title], input[type='submit'], input[type='button']")) {
      if (element.closest(skip)) continue;
      const seen = seenAttributes.get(element) || new Set();
      for (const name of ["placeholder", "aria-label", "title", "value"]) {
        if (seen.has(name) || !element.hasAttribute(name) || (name === "value" && !["submit", "button"].includes(element.type))) continue;
        const source = element.getAttribute(name);
        if (!source?.trim() || source.length > 2400) continue;
        seen.add(name);
        const entry = { source: source.trim(), dynamic, connected: () => element.isConnected,
          set: value => element.setAttribute(name, value) };
        entries.push(entry); added.push(entry);
      }
      seenAttributes.set(element, seen);
    }
    return added;
  };
  collect(path === "/blog.html");
  const makeBatches = (items) => {
    const batches = [];
    let batch = [], length = 0;
    for (const entry of items) {
      if (batch.length && (batch.length >= 35 || length + entry.source.length > 7000)) {
        batches.push(batch); batch = []; length = 0;
      }
      batch.push(entry); length += entry.source.length;
    }
    if (batch.length) batches.push(batch);
    return batches;
  };
  const sourcePromise = fetch("/public-language-source.json").then(response => {
    if (!response.ok) throw new Error("Language source unavailable");
    return response.json();
  });
  let generation = 0;
  const apply = async (language, subset = entries) => {
    const current = subset === entries ? ++generation : generation;
    const copy = assistance[language] || assistance.en;
    label.textContent = copy[0];
    bar.setAttribute("aria-label", copy[0]);
    selector.setAttribute("aria-label", copy[0]);
    if (subset === entries) for (const entry of subset) if (entry.connected()) entry.set(entry.source);
    document.documentElement.lang = language;
    document.documentElement.dir = ["ar", "ar-EG", "ur"].includes(language) ? "rtl" : "ltr";
    if (language === "en") { status.textContent = ""; return; }
    status.textContent = copy[1];
    let allowed;
    try { allowed = new Set((await sourcePromise)[path === "/index.html" ? "/" : path]); }
    catch { status.textContent = copy[2]; return; }
    const results = await Promise.allSettled(makeBatches(subset).map(async group => {
      const translatable = group.filter(entry => allowed.has(entry.source) || (path === "/blog.html" && entry.dynamic));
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
    if (current === generation) status.textContent = failures ? copy[2] : "";
  };
  selector.addEventListener("change", () => {
    try { localStorage.setItem("hmp-public-language", selector.value); } catch {}
    apply(selector.value);
  });
  document.addEventListener("hmp:public-language-content", () => {
    const added = collect(true);
    if (added.length && selector.value !== "en") apply(selector.value, added);
  });
  let saved = "en";
  try { saved = localStorage.getItem("hmp-public-language") || "en"; } catch {}
  if (clientHubLanguages.some(([code]) => code === saved)) { selector.value = saved; apply(saved); }
}
