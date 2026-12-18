import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createClientActivityHandler } from "../netlify/functions/hmp-client-activity.mts";
import { clientActivityItems } from "../client-activity.js";

const conversationId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const env = { HMP_ADMIN_EMAILS: "admin@example.test", SUPABASE_URL: "https://example.test", SUPABASE_SERVICE_ROLE_KEY: "test-only" };
globalThis.Netlify = { env: { get: (key) => env[key] } };

function database() {
  const filters = [];
  const rows = [{ id: otherId, kind: "client_signin", created_at: "2026-12-18T18:00:00Z" }];
  const query = {
    select() { return this; },
    eq(key, value) { filters.push([key, value]); return this; },
    order() { return this; },
    limit() { return Promise.resolve({ data: rows, error: null }); },
  };
  return { filters, from(table) { assert.equal(table, "hmp_admin_notifications"); return query; } };
}

test("Client Hub sign-in history is private and scoped to one event", async () => {
  const db = database();
  const handler = createClientActivityHandler({ getUserFn: async () => ({ email: "admin@example.test" }), databaseFactory: () => db });
  const response = await handler(new Request(`https://hmpeds.com/api/hmp-client-activity?conversationId=${conversationId}`));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(db.filters, [["conversation_id", conversationId], ["kind", "client_signin"]]);
  const { activity } = await response.json();
  assert.equal(activity[0].title, "Client Hub sign-in");
  assert.ok(!JSON.stringify(activity).includes("test-only"));

  const denied = createClientActivityHandler({ getUserFn: async () => ({ email: "client@example.test" }), databaseFactory: () => { throw Error("must not query"); } });
  assert.equal((await denied(new Request(`https://hmpeds.com/api/hmp-client-activity?conversationId=${conversationId}`))).status, 401);
  assert.equal((await handler(new Request("https://hmpeds.com/api/hmp-client-activity?conversationId=invalid"))).status, 400);
});

test("event timeline combines Client Hub sign-ins with messages and Guest Seating actions", () => {
  const thread = { messages: [{ id: "message", sender: "client", createdAt: "2026-12-18T19:00:00Z" }] };
  const seating = [{ id: "guest", at: "2026-12-18T17:00:00Z", title: "Guest updated", detail: "Table 2" }];
  const hub = [{ id: "signin", at: "2026-12-18T18:00:00Z", title: "Client Hub sign-in", detail: "Client signed in" }];
  assert.deepEqual(clientActivityItems(thread, new Map(), seating, hub).map((item) => item.title), ["Client message", "Client Hub sign-in", "Guest updated"]);
});

test("notification migration links existing messages without changing alert delivery state", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261218183507_client_hub_activity_links.sql", import.meta.url), "utf8");
  assert.match(sql, /add column if not exists conversation_id uuid references public\.hmp_client_conversations/);
  assert.match(sql, /notification\.client_message_id = message\.id/);
  assert.doesNotMatch(sql, /email_accepted_at\s*=/);
});
