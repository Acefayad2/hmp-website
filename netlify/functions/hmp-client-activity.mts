import type { Config } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";
import { getUser } from "./_admin-verification.mts";

const json = (body: unknown, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const createClientActivityHandler = ({ getUserFn = getUser, databaseFactory = createClient } = {}) => async (request: Request) => {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const email = (await getUserFn(request))?.email?.toLowerCase();
  const allowed = (Netlify.env.get("HMP_ADMIN_EMAILS") || "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  if (!email || !allowed.includes(email)) return json({ error: "Unauthorized" }, 401);
  const conversationId = new URL(request.url).searchParams.get("conversationId") || "";
  if (!uuid.test(conversationId)) return json({ error: "Invalid client event" }, 400);
  const url = Netlify.env.get("SUPABASE_URL"), key = Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json({ error: "Activity unavailable" }, 503);
  const db = databaseFactory(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.from("hmp_admin_notifications")
    .select("id,kind,created_at")
    .eq("conversation_id", conversationId)
    .eq("kind", "client_signin")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) return json({ error: "Client Hub activity could not be loaded" }, 502);
  return json({ activity: (data || []).map((row) => ({ id: row.id, at: row.created_at, title: "Client Hub sign-in", detail: "Client signed in to this event hub" })) });
};

export default createClientActivityHandler();
export const config: Config = { path: "/api/hmp-client-activity" };
