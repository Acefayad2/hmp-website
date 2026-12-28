import type {Config} from "@netlify/functions";
import {getUser} from "./_admin-verification.mts";
import {isSameOriginMutation} from "./_conversation-security.mts";
import {importWordTemplate} from "../../word-template-import.mjs";

const json = (value:unknown,status=200) => Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});

export default async function handler(request:Request) {
  if (request.method !== "POST") return json({error:"Method not allowed"},405);
  if (!isSameOriginMutation(request)) return json({error:"Invalid request origin"},403);
  const user = await getUser(request);
  const allowed = (Netlify.env.get("HMP_ADMIN_EMAILS") || "").split(",").map(value => value.trim().toLowerCase());
  if (!user?.email || !allowed.includes(user.email.toLowerCase())) return json({error:"Unauthorized"},401);
  if (Number(request.headers.get("content-length") || 0) > 4_100_000) return json({error:"Choose a Word document under 4 MB."},413);
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || !file.name || file.size > 4_000_000) return json({error:"Choose a .docx Word document under 4 MB."},400);
    const snapshot = await importWordTemplate(Buffer.from(await file.arrayBuffer()),file.name);
    return json({snapshot});
  } catch (error) {
    return json({error:error instanceof Error ? error.message : "The Word document could not be imported."},400);
  }
}

export const config:Config = {path:"/api/hmp-import-word-template"};
