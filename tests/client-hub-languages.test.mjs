import test from "node:test";
import assert from "node:assert/strict";
import { clientHubLanguages, clientHubLanguage, splitTranslationText, translationBatches } from "../client-hub-languages.mjs";
import { createClientTranslationHandler } from "../netlify/functions/hmp-client-translation.mts";

globalThis.Netlify = { env: { get: (name) => ({
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
  GROQ_API_KEY: "test-provider-key",
})[name] } };

test("the hub and form selectors offer all fourteen language codes", () => {
  assert.equal(clientHubLanguages.length, 14);
  assert.equal(new Set(clientHubLanguages.map(([code]) => code)).size, 14);
  assert.equal(clientHubLanguage("ar-EG")[2], "العربية المصرية");
  assert.equal(clientHubLanguage("unsupported")[0], "en");
});

test("long documents split into bounded translation requests", () => {
  assert.equal(clientHubLanguages[0][0], "en");
  assert.deepEqual(clientHubLanguages.slice(1).map(([, name]) => name), clientHubLanguages.slice(1).map(([, name]) => name).sort((a, b) => a.localeCompare(b, "en")));
  assert.equal(splitTranslationText("word ".repeat(700)).join(""), "word ".repeat(700));
  assert.ok(splitTranslationText("word ".repeat(700)).every((part) => part.length <= 2400));
  const batches = translationBatches(Array.from({ length: 100 }, () => ({ textContent: "x".repeat(200) })));
  assert.ok(batches.length > 1);
  assert.ok(batches.every((batch) => batch.length <= 35 && batch.reduce((n, node) => n + node.textContent.length, 0) <= 7000));
});

test("translation retries one temporary provider failure", async () => {
  let calls = 0;
  const handler = createClientTranslationHandler({
    databaseFactory: () => ({ rpc: async () => ({ data: { status: "Sent", expires_at: "2099-01-01T00:00:00Z" }, error: null }) }),
    fetchFn: async () => ++calls === 1 ? Response.json({}, { status: 503 }) : Response.json({ choices: [{ message: { content: JSON.stringify({ translations: ["Condiciones de pago"] }) } }] }),
  });
  const response = await handler(new Request("https://hmpeds.com/api/hmp-client-translation", {
    method: "POST", headers: { origin: "https://hmpeds.com", authorization: `Bearer ${"e".repeat(43)}`, "content-type": "application/json" },
    body: JSON.stringify({ documentType: "agreement", language: "es", texts: ["Payment terms"] }),
  }));
  assert.equal(response.status, 200);
  assert.equal(calls, 2);
});

test("agreement translation requires a current private link before sending any content to the provider", async () => {
  let providerCalls = 0;
  const databaseFactory = () => ({ rpc: async () => ({ data: { status: "Sent", expires_at: "2000-01-01T00:00:00Z" }, error: null }) });
  const handler = createClientTranslationHandler({ databaseFactory, fetchFn: async () => { providerCalls++; return Response.json({}); } });
  const response = await handler(new Request("https://hmpeds.com/api/hmp-client-translation", {
    method: "POST", headers: { origin: "https://hmpeds.com", authorization: `Bearer ${"a".repeat(43)}`, "content-type": "application/json" },
    body: JSON.stringify({ documentType: "agreement", language: "fr", texts: ["Payment terms"] }),
  }));
  assert.equal(response.status, 401);
  assert.equal(providerCalls, 0);
});

test("a valid private form can receive a reference translation without changing its source", async () => {
  let submitted;
  const databaseFactory = () => ({ rpc: async () => ({ data: { status: "Sent", expires_at: "2099-01-01T00:00:00Z" }, error: null }) });
  const handler = createClientTranslationHandler({ databaseFactory, fetchFn: async (_url, options) => {
    submitted = JSON.parse(options.body);
    return Response.json({ choices: [{ message: { content: JSON.stringify({ translations: ["Condiciones de pago"] }) } }] });
  } });
  const response = await handler(new Request("https://hmpeds.com/api/hmp-client-translation", {
    method: "POST", headers: { origin: "https://hmpeds.com", authorization: `Bearer ${"b".repeat(43)}`, "content-type": "application/json" },
    body: JSON.stringify({ documentType: "agreement", language: "es", texts: ["Payment terms"] }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { translations: ["Condiciones de pago"] });
  assert.equal(submitted.messages[1].content, '{"texts":["Payment terms"]}');
  assert.equal(submitted.model, "qwen/qwen3.8-27b");
  assert.equal(submitted.reasoning_effort, "none");
  assert.equal(submitted.response_format.type, "json_schema");
  assert.equal(submitted.response_format.json_schema.strict, true);
});

test("the provider cannot rewrite protected amounts or times", async () => {
  let submitted;
  const handler = createClientTranslationHandler({
    databaseFactory: () => ({ rpc: async () => ({ data: { status: "Sent", expires_at: "2099-01-01T00:00:00Z" }, error: null }) }),
    fetchFn: async (_url, options) => {
      submitted = JSON.parse(options.body);
      const {texts} = JSON.parse(submitted.messages[1].content);
      const translations = texts.map(text => text
        .replace("Balance ", "الرصيد ")
        .replace("Event starts at ", "تبدأ الفعالية الساعة ")
        .replace("$6,000", "6,000 دولار")
        .replace("6:30pm", "6:30 مساءً"));
      return Response.json({ choices: [{ message: { content: JSON.stringify({ translations }) } }] });
    },
  });
  const response = await handler(new Request("https://hmpeds.com/api/hmp-client-translation", {
    method: "POST", headers: { origin: "https://hmpeds.com", authorization: `Bearer ${"g".repeat(43)}`, "content-type": "application/json" },
    body: JSON.stringify({ documentType: "agreement", language: "ar-EG", texts: ["Balance $6,000", "Event starts at 6:30pm"] }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { translations: ["الرصيد $6,000", "تبدأ الفعالية الساعة 6:30pm"] });
  const submittedTexts = JSON.parse(submitted.messages[1].content).texts;
  assert.ok(submittedTexts.every(text => !text.includes("$6,000") && !text.includes("6:30pm")));
  assert.ok(submittedTexts.every(text => /__HMP_KEEP_[A-Z]+__/.test(text)));
});

test("translation rejects a changed payment amount", async () => {
  const handler = createClientTranslationHandler({
    databaseFactory: () => ({ rpc: async () => ({ data: { status: "Sent", expires_at: "2099-01-01T00:00:00Z" }, error: null }) }),
    fetchFn: async () => Response.json({ choices: [{ message: { content: JSON.stringify({ translations: ["Total: $900.00"] }) } }] }),
  });
  const response = await handler(new Request("https://hmpeds.com/api/hmp-client-translation", {
    method: "POST", headers: { origin: "https://hmpeds.com", authorization: `Bearer ${"c".repeat(43)}`, "content-type": "application/json" },
    body: JSON.stringify({ documentType: "agreement", language: "fr", texts: ["Total: $500.00"] }),
  }));
  assert.equal(response.status, 502);
});

test("website relays translations to seating with a signed server request when its own provider key is absent", async () => {
  const previous = globalThis.Netlify;
  globalThis.Netlify = { env: { get: (name) => ({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
  })[name] } };
  try {
    let relay;
    const handler = createClientTranslationHandler({
      databaseFactory: () => ({ rpc: async () => ({ data: { status: "Sent", expires_at: "2099-01-01T00:00:00Z" }, error: null }) }),
      fetchFn: async (url, options) => {
        relay = { url, options };
        return Response.json({ translations: ["Condiciones de pago"] });
      },
    });
    const response = await handler(new Request("https://hmpeds.com/api/hmp-client-translation", {
      method: "POST", headers: { origin: "https://hmpeds.com", authorization: `Bearer ${"d".repeat(43)}`, "content-type": "application/json" },
      body: JSON.stringify({ documentType: "agreement", language: "es", texts: ["Payment terms"] }),
    }));
    assert.equal(response.status, 200);
    assert.equal(relay.url, "https://seating.hmpeds.com/api/hmp-internal-translate");
    assert.deepEqual(JSON.parse(relay.options.body), { language: "es", texts: ["Payment terms"] });
    assert.match(relay.options.headers["X-HMP-Signature"], /^[0-9a-f]{64}$/);
  } finally {
    globalThis.Netlify = previous;
  }
});

test("the private link translates fixed sign-in labels before PIN verification but rejects arbitrary text", async () => {
  let calls = 0;
  const databaseFactory = () => ({ from: () => ({
    select(){ return this; }, eq(){ return this; },
    async maybeSingle(){ return {data:{id:"conversation-id",token_expires_at:"2099-01-01T00:00:00Z",revoked_at:null}}; },
  }) });
  const handler = createClientTranslationHandler({databaseFactory,fetchFn: async () => {
    calls++;
    return Response.json({choices:[{message:{content:JSON.stringify({translations:["مرحبا"]})}}]});
  }});
  const request = (texts) => new Request("https://hmpeds.com/api/hmp-client-translation", {
    method:"POST",headers:{origin:"https://hmpeds.com",authorization:`Bearer ${"f".repeat(43)}`,"content-type":"application/json"},
    body:JSON.stringify({language:"ar-EG",publicUi:true,texts}),
  });
  assert.equal((await handler(request(["Welcome back"]))).status,200);
  assert.equal(calls,1);
  assert.equal((await handler(request(["Some text could not be translated. Please retry."]))).status,200);
  assert.equal(calls,2);
  assert.equal((await handler(request(["Translate this private message"]))).status,400);
  assert.equal(calls,2);
});
