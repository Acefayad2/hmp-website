import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { createHash, createHmac } from "node:crypto";
import source from "./public-language-source.json";

const languages = new Set(["zh-Hans", "hi", "es", "fr", "ar", "bn", "pt", "ru", "ur", "id", "de", "ja", "ar-EG"]);
const pages = source as Record<string, string[]>;
const windows = new Map<string, number[]>();
const reply = (value: unknown, status = 200) => Response.json(value, { status, headers: {
  "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
} });

export default async (request: Request, context: Context) => {
  if (request.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  const origin = request.headers.get("origin");
  try {
    if (!origin || new URL(origin).origin !== new URL(request.url).origin) return reply({ error: "Invalid origin." }, 403);
  } catch { return reply({ error: "Invalid origin." }, 403); }
  if (Number(request.headers.get("content-length") || 0) > 12000) return reply({ error: "Request too large." }, 413);
  let body: { page?: string; language?: string; texts?: unknown };
  try { body = await request.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const page = body.page === "/index.html" ? "/" : body.page || "";
  if (!languages.has(body.language || "") || !pages[page]) return reply({ error: "Unsupported page or language." }, 400);
  const texts = body.texts;
  const allowed = new Set(pages[page]);
  if (!Array.isArray(texts) || texts.length < 1 || texts.length > 35 ||
      texts.some(item => typeof item !== "string" || item.length > 2400 || !allowed.has(item)) ||
      texts.reduce((sum, item) => sum + item.length, 0) > 7000)
    return reply({ error: "Unsupported text." }, 400);
  const key = createHash("sha256").update(JSON.stringify([page, body.language, texts])).digest("hex");
  const store = getStore("hmp-public-translations-v1");
  try {
    const cached = await store.get(key, { type: "json" }) as { translations?: unknown } | null;
    if (Array.isArray(cached?.translations) && cached.translations.length === texts.length) return reply(cached);
  } catch { /* Translation can continue if the cache is temporarily unavailable. */ }
  const ip = context.ip || "unknown";
  const now = Date.now();
  const calls = (windows.get(ip) || []).filter(at => now - at < 60_000);
  if (calls.length >= 20) return reply({ error: "Please wait before requesting more translations." }, 429);
  calls.push(now); windows.set(ip, calls);
  if (windows.size > 1000) for (const [address, times] of windows) {
    if (times.every(at => now - at >= 60_000)) windows.delete(address);
  }
  const secret = Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret) return reply({ error: "Translation is temporarily unavailable." }, 503);
  const payload = JSON.stringify({ language: body.language, texts });
  const timestamp = Date.now().toString();
  const signature = createHmac("sha256", secret).update(`hmp-translation:v1:${timestamp}:${payload}`).digest("hex");
  try {
    const upstream = await fetch("https://seating.hmpeds.com/api/hmp-internal-translate", {
      method: "POST", headers: { "Content-Type": "application/json", "X-HMP-Timestamp": timestamp, "X-HMP-Signature": signature },
      body: payload, signal: AbortSignal.timeout(35_000),
    });
    if (!upstream.ok) return reply({ error: "Translation could not be completed. Please try again." }, 502);
    const result = await upstream.json() as { translations?: unknown };
    if (!Array.isArray(result.translations) || result.translations.length !== texts.length ||
        result.translations.some(item => typeof item !== "string" || item.length > 20000))
      return reply({ error: "Translation could not be completed. Please try again." }, 502);
    try { await store.setJSON(key, result); } catch { /* A cache write must not hide a valid translation. */ }
    return reply(result);
  } catch { return reply({ error: "Translation could not be completed. Please try again." }, 502); }
};

export const config: Config = {
  path: "/api/hmp-public-translation",
  rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 60 },
};
