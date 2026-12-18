import type {Config} from "@netlify/functions";
import {createClient} from "@supabase/supabase-js";
import {getUser} from "./_admin-verification.mts";
import {isSameOriginMutation} from "./_conversation-security.mts";
import {validateDocumentTemplate} from "../../document-template.mjs";

const json = (value:unknown,status=200) => Response.json(value,{status,headers:{"Cache-Control":"no-store"}});
export async function handler(request:Request) {
  if (!["GET","POST"].includes(request.method)) return json({error:"Method not allowed"},405);
  if (request.method === "POST" && !isSameOriginMutation(request)) return json({error:"Invalid request origin"},403);
  const user = await getUser(request);
  const allowed = (Netlify.env.get("HMP_ADMIN_EMAILS") || "").split(",").map(value => value.trim().toLowerCase());
  if (!user?.email || !allowed.includes(user.email.toLowerCase())) return json({error:"Unauthorized"},401);
  const url = Netlify.env.get("SUPABASE_URL"), key = Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json({error:"Document templates are unavailable"},503);
  const db = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  if (request.method === "GET") {
    const {data,error} = await db.from("hmp_document_templates").select("id,title,snapshot,updated_at").order("updated_at",{ascending:false}).limit(100);
    return error ? json({error:"Document templates could not be loaded"},502) : json({templates:data || []});
  }
  try {
    const raw = await request.text();
    if (raw.length > 100000) return json({error:"Document is too large"},413);
    const body = JSON.parse(raw), snapshot = validateDocumentTemplate(body);
    const now = new Date().toISOString();
    if (body.id) {
      if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(body.id)) return json({error:"Invalid template"},400);
      const {data,error} = await db.from("hmp_document_templates").update({title:snapshot.title,snapshot,updated_at:now}).eq("id",body.id).eq("updated_at",body.updatedAt || "").select("id,title,snapshot,updated_at").maybeSingle();
      return error || !data ? json({error:"The template changed. Reopen it before saving."},409) : json({template:data});
    }
    const {data,error} = await db.from("hmp_document_templates").insert({title:snapshot.title,snapshot,created_by:user.email.toLowerCase()}).select("id,title,snapshot,updated_at").single();
    return error ? json({error:"Template could not be saved"},502) : json({template:data},201);
  } catch (error) {return json({error:error.message || "Invalid document"},400);}
}
export default handler;
export const config:Config = {path:"/api/hmp-document-templates"};
