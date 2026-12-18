import test from "node:test";
import assert from "node:assert/strict";
import { agreementTemplates, moneyTablePaymentAmounts, requiresSecondRepresentative, secondRepresentativeFields, validateAnswers, agreementTextIssues } from "../agreement-schema.mjs";
import { snapshotFor, completionPayload, publicAgreement, agreementToken, hash, issuedSnapshot, editableSnapshot } from "../netlify/functions/_agreement-forms.mts";
import { createAgreementHandler } from "../netlify/functions/hmp-agreement-forms.mts";
import { fieldsHTML, answersHTML } from "../agreement-ui.mjs";
import { informationTemplates } from "../information-form-schema.mjs";
import {expiryDateAfter,linkExpiration} from "../document-expiry.mjs";
import {validateDocumentTemplate} from "../document-template.mjs";

globalThis.Netlify = {env:{get:name => ({SUPABASE_URL:"https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY:"test-only-secret", HMP_ADMIN_EMAILS:"admin@example.test", RESEND_API_KEY:"test-only-resend", HMP_CONTRACT_FROM_EMAIL:"forms@example.test"})[name]}};
const id = "11111111-1111-4111-8111-111111111111";
test("Money Bank Verification optional information saves and reopens without replacing agreement wording", async () => {
  const rows = [], handler = handlerFor(rows);
  const snapshot = snapshotFor("money-bank-verification");
  const field = snapshot.adminFields.find(field => field.id === "additionalInformation");
  assert.equal(field.required, false);
  assert.match(fieldsHTML([field]), /<textarea[^>]*name="additionalInformation"/);
  assert.doesNotMatch(fieldsHTML([field]), /required/);
  const response = await handler(request("hmp-agreement-forms", "POST", {
    templateId:snapshot.id, clientName:"Test Client", clientEmail:"client@example.test", answers:{additionalInformation:""},
  }));
  assert.equal(response.status, 201);
  const created = (await response.json()).agreement;
  assert.deepEqual(created.snapshot.pages, snapshot.pages);
  assert.equal(created.adminAnswers.additionalInformation, "");
  for (const additionalInformation of ["Bring two envelopes.\nMeet at the money table.", ""]) {
    const row = rows[0];
    const saved = await handler(request("hmp-agreement-forms", "PATCH", {id:row.id, action:"save", updatedAt:row.updated_at,
      clientName:"Test Client", clientEmail:"client@example.test", answers:{additionalInformation}}));
    assert.equal(saved.status, 200);
    const reopened = (await (await handler(request("hmp-agreement-forms?id="+row.id))).json()).agreement;
    assert.equal(reopened.adminAnswers.additionalInformation, additionalInformation);
    assert.deepEqual(reopened.snapshot.pages, snapshot.pages);
    assert.equal(reopened.status, "Draft");
  }
  assert.throws(() => validateAnswers(snapshot.adminFields, {additionalInformation:"x".repeat(5001)}), /too long/);
  assert.match(answersHTML(snapshot.adminFields,{additionalInformation:"<script>example</script>"}), /&lt;script&gt;/);
});

test("existing bank drafts gain optional information without rewriting custom text or issued originals", () => {
  const original = {...rowFor("money-bank-verification"), status:"Draft"};
  original.snapshot.adminFields = [];
  original.snapshot.pages = ["Existing custom bank wording"];
  original.snapshot.pageFormatting = [[{start:0,end:8,bold:true}]];
  const before = structuredClone(original);
  const editable = publicAgreement(original);
  assert.ok(editable.snapshot.adminFields.some(field => field.id === "additionalInformation"));
  assert.deepEqual(editable.snapshot.pages, before.snapshot.pages);
  assert.deepEqual(editable.snapshot.pageFormatting, before.snapshot.pageFormatting);
  assert.deepEqual(original, before);
  for (const status of ["Sent","Completed","Void"]) {
    const locked = {...original,status};
    assert.deepEqual(publicAgreement(locked).snapshot, locked.snapshot);
  }
});
test("intake introductions are optional, bounded, and preserve stored wording unless edited", () => {
  for (const templateId of ["money-changing-details","money-collecting-details"]) {
    const fresh = snapshotFor(templateId);
    assert.equal(fresh.description, "");
    assert.equal(editableSnapshot(fresh, {description:"   "}).description, "");
    const saved = {...fresh, description:"Existing client wording"};
    assert.equal(editableSnapshot(saved, {}).description, "Existing client wording");
    assert.equal(editableSnapshot(saved, {description:""}).description, "");
    assert.equal(saved.description, "Existing client wording");
    assert.equal(editableSnapshot(saved, {description:"Custom greeting"}).description, "Custom greeting");
    assert.throws(() => editableSnapshot(fresh, {description:"a".repeat(5001)}), /5,000/);
  }
});
test("form links honor saved expiration beyond event date and preserve signed originals",async()=>{
  const row={...rowFor(),status:"Completed",admin_answers:{eventDate:"2000-01-01"},signature:{name:"Original"},record_hash:"original"};
  const original=structuredClone(row),handler=handlerFor([row]),token=agreementToken(id,"seed");
  for(const method of ["GET","POST"]){
    const response=await handler(request("hmp-agreement",method,method==="POST"?{}:undefined,token));
    assert.equal(response.status,200);
  }
  assert.equal((await handler(request("hmp-agreement-forms?id="+id))).status,200);
  assert.deepEqual(row,original);
  row.expires_at="2001-01-01";
  assert.equal((await handler(request("hmp-agreement","GET",undefined,token))).status,410);
});

test("custom calendar expiration applies to issued and completed forms without replacing signed content",async()=>{
  const row={...rowFor(),status:"Completed",signature:{name:"Original"},record_hash:"original-hash"};
  const original=structuredClone(row),handler=handlerFor([row]),date=expiryDateAfter(400);
  const response=await handler(request("hmp-agreement-forms","PATCH",{id,action:"access",updatedAt:row.updated_at,expirationDate:date}));
  assert.equal(response.status,200);assert.equal(row.expires_at,linkExpiration(date));
  assert.deepEqual({...row,expires_at:original.expires_at},original);
  assert.equal((await handler(request("hmp-agreement-forms","PATCH",{id,action:"access",updatedAt:row.updated_at,expirationDate:expiryDateAfter(-1)}))).status,400);
  assert.equal((await handlerFor([row],false)(request("hmp-agreement-forms","PATCH",{id,action:"access",expirationDate:date}))).status,401);
});
const inputFor = fields => Object.fromEntries(fields.map(f => [f.id, f.options?.[0] || ({date:"2026-12-01", time:"17:00", "datetime-local":"2026-12-01T17:00", money:"100", number:"2", decimal:"4.5", email:"client@example.test"}[f.type] || "Example value") ]));
const rowFor = (templateId = "guest-seating") => {
  const snapshot = snapshotFor(templateId);
  return {id, template_id:templateId, snapshot, client_name:"Test Client", client_email:"client@example.test", status:"Sent", expires_at:"2099-01-01T00:00:00Z", admin_answers:inputFor(snapshot.adminFields), token_nonce:"seed", token_hash:hash(agreementToken(id,"seed")), updated_at:"2026-09-23T00:00:00Z"};
};
function fakeDatabase(rows) {
  return {async rpc(name,args){
    const {data:source,error}=await this.from().select("*").eq("token_hash",args.p_token_hash).maybeSingle();
    if(error||!source||!["Sent","Completed"].includes(source.status))return {data:null,error};
    const root=source.revision_root_id||source.id;
    const target=rows.filter(r=>(r.id===root||r.revision_root_id===root)&&["Sent","Completed"].includes(r.status)).at(-1);
    if(!target||!(Date.parse(target.expires_at)>Date.now()))return {data:null,error:null};
    if(name==="hmp_resolve_agreement_revision")return {data:structuredClone(target),error:null};
    assert.ok(["hmp_complete_agreement_revision","hmp_save_bank_progress"].includes(name));
    if(target.id!==args.p_expected_id||target.status!=="Sent"||target.updated_at!==args.p_updated_at)return {data:null,error:null};
    // Use the fake query engine so storage-error and token-rotation tests still
    // exercise the conditional write path. Real transaction tests live in SQL.
    const payload=name==="hmp_save_bank_progress" ? {bank_progress:args.p_values,updated_at:new Date().toISOString()} : args.p_payload;
    return this.from().update(payload).eq("id",target.id).eq("token_hash",args.p_token_hash).eq("status","Sent").gt("expires_at",new Date().toISOString()).select("*").maybeSingle();
  },from() {
    let filters = [], operation = "read", payload;
    const query = {
      select(){return this;}, order(){return this;}, limit(){return this;},
      eq(key,value){filters.push(r => r[key] === value); return this;},
      in(key,values){filters.push(r => values.includes(r[key])); return this;},
      gt(key,value){filters.push(r => r[key] > value); return this;},
      insert(value){operation="insert";payload=value;return this;}, update(value){operation="update";payload=value;return this;},
      execute(single=false) {
        let found = rows.filter(row => filters.every(f => f(row)));
        if (operation === "insert") {const row={status:"Draft",client_answers:{},updated_at:new Date().toISOString(), ...payload}; rows.push(row); found=[row];}
        if (operation === "update") found.forEach(row => Object.assign(row,payload));
        return {data:single ? found[0] || null : found, error:null};
      },
      single(){return Promise.resolve(this.execute(true));}, maybeSingle(){return Promise.resolve(this.execute(true));},
      then(resolve,reject){return Promise.resolve(this.execute()).then(resolve,reject);},
    }; return query;
  }};
}
const request = (route, method="GET", body, token) => new Request(`https://hmpeds.com/api/${route}`, {method, headers:{Origin:"https://hmpeds.com", "Content-Type":"application/json", ...(token ? {Authorization:`Bearer ${token}`} : {})}, ...(body ? {body:JSON.stringify(body)} : {})});
function handlerFor(rows, admin=true, send=async()=>new Response("{}",{status:200})) {
  return createAgreementHandler({getUserFn:async()=>admin ? {email:"admin@example.test"} : null, databaseFactory:()=>fakeDatabase(rows), fetchFn:send});
}

test("saved document template creates an isolated agreement with HMP and client fields",async()=>{
  const templateId="22222222-2222-4222-8222-222222222222", updatedAt="2026-12-18T10:00:00Z";
  const snapshot=validateDocumentTemplate({title:"Custom agreement",pages:["Service: {{docFieldValue1}}. Event: {{docFieldValue2}}."],pageFormatting:[[]],
    adminFields:[{id:"docFieldValue1",label:"Service",type:"text",required:true}],
    clientFields:[{id:"docFieldValue2",label:"Event date",type:"date",required:true}]});
  const rows=[{id:templateId,snapshot,updated_at:updatedAt}],handler=handlerFor(rows);
  const body={templateId:"general-agreement",documentTemplateId:templateId,documentTemplateUpdatedAt:updatedAt,
    title:snapshot.title,pages:snapshot.pages,pageFormatting:snapshot.pageFormatting,clientName:"Ada Client",clientEmail:"ada@example.test",answers:{docFieldValue1:"Guest seating"}};
  const created=await handler(request("hmp-agreement-forms","POST",body));
  assert.equal(created.status,201);
  const agreement=(await created.json()).agreement;
  assert.equal(agreement.snapshot.templateId,templateId);
  assert.equal(agreement.adminAnswers.docFieldValue1,"Guest seating");
  assert.equal(agreement.snapshot.clientFields[2].id,"docFieldValue2");
  assert.deepEqual(rows[0].snapshot,snapshot);
  assert.equal((await handler(request("hmp-agreement-forms","POST",{...body,documentTemplateUpdatedAt:"stale"}))).status,409);
});

test("bank progress saves across devices, rejects stale saves/submissions and never completes or emails",async()=>{
  const row=rowFor("money-bank-verification"),original=structuredClone(row),token=agreementToken(id,"seed");
  const handler=handlerFor([row],false,async()=>{throw Error("Must not email a draft");});
  const body={action:"save-progress",agreementId:id,updatedAt:row.updated_at,answers:{actualBank:"250",receivedInitials:"AB",representativeOneSignature:"Do not store"}};
  assert.equal((await handler(request("hmp-agreement","POST",body))).status,401);
  const response=await handler(request("hmp-agreement","POST",body,token));
  assert.equal(response.status,200);
  assert.equal(row.status,"Sent");assert.equal(row.signature,undefined);assert.equal(row.completed_at,undefined);
  assert.deepEqual(row.snapshot,original.snapshot);assert.deepEqual(row.admin_answers,original.admin_answers);
  const reopened=(await (await handler(request("hmp-agreement","GET",undefined,token))).json()).agreement;
  assert.deepEqual(reopened.bankProgress.values,{actualBank:"250",receivedInitials:"AB"});
  assert.equal((await handler(request("hmp-agreement","POST",body,token))).status,409);
  assert.equal((await handler(request("hmp-agreement","POST",{agreementId:id},token))).status,409);
  for(const status of ["Completed","Void"]){row.status=status;assert.ok([409,410].includes((await handler(request("hmp-agreement","POST",{...body,updatedAt:row.updated_at},token))).status));}
});
test("shared progress validates template, field bounds, origin, expiry and storage failure",async()=>{
  const row=rowFor("money-bank-verification"),token=agreementToken(id,"seed"),handler=handlerFor([row]);
  const body={action:"save-progress",agreementId:id,updatedAt:row.updated_at,answers:{actualBank:"a".repeat(5001)}};
  assert.equal((await handler(request("hmp-agreement","POST",body,token))).status,400);
  const foreign=request("hmp-agreement","POST",body,token);foreign.headers.set("Origin","https://evil.example");
  assert.equal((await handler(foreign)).status,403);
  row.snapshot.id="other";assert.equal((await handler(request("hmp-agreement","POST",body,token))).status,409);
  row.snapshot.id="money-bank-verification";row.expires_at="2000-01-01";
  assert.equal((await handler(request("hmp-agreement","POST",body,token))).status,410);
  row.expires_at="2099-01-01";
  const db=fakeDatabase([row]),rpc=db.rpc.bind(db);db.rpc=(name,args)=>name==="hmp_save_bank_progress"?Promise.resolve({error:{message:"offline"}}):rpc(name,args);
  const failing=createAgreementHandler({databaseFactory:()=>db});
  assert.equal((await failing(request("hmp-agreement","POST",{...body,answers:{}},token))).status,502);
});

test("Admin list selects only the metadata needed for unified agreements and rejects guests", async () => {
  let selected = "", reads = 0;
  const db = {from(table) {
    assert.equal(table, "hmp_client_agreements");
    reads++;
    return {select(columns) {selected=columns;return this;}, order(){return this;}, limit(){return Promise.resolve({data:[],error:null});}};
  }};
  const handler=createAgreementHandler({getUserFn:async()=>({email:"admin@example.test"}),databaseFactory:()=>db});
  assert.equal((await handler(request("hmp-agreement-forms"))).status,200);
  for(const field of ["event_date:client_answers->>eventDate","service_fee:admin_answers->>serviceFee","total_due:admin_answers->>totalDue","approval_fee:admin_answers->>approvalFee","customization_fee:admin_answers->>customizationFee"]) assert.ok(selected.includes(field));
  assert.doesNotMatch(selected, /token|signature|\*/);
  const denied=createAgreementHandler({getUserFn:async()=>null,databaseFactory:()=>db});
  assert.equal((await denied(request("hmp-agreement-forms"))).status,401);
  assert.equal(reads,1);
});

const bankBody = row => ({answers:{...inputFor(row.snapshot.clientFields), representativeOneName:"First Signer", representativeOneSignature:"First Signer", representativeTwoName:"", representativeTwoSignature:"", representativeTwoDate:"", attendantName:"HMP Attendant"}, signatureName:"HMP Attendant", consent:true, representativeOneConsent:true, representativeTwoConsent:false});

test("retainer supports every whole percentage from 30 to 100 and rejects other values", () => {
  const fields = snapshotFor("money-collecting-changing").adminFields;
  for (let percent=30; percent<=100; percent++) {
    const answers=validateAnswers(fields,{serviceFee:"1000",retainerPercent:String(percent)},false);
    assert.equal(answers.retainerAmount,(percent*10).toFixed(2));
    assert.equal(answers.finalPaymentAmount,(1000-percent*10).toFixed(2));
  }
  for(const percent of ["29","101","40.5","invalid"]) assert.throws(()=>validateAnswers(fields,{retainerPercent:percent},false));
});

test("customization approval wording is editable and rendered as a single radio choice", async () => {
  const snapshot=snapshotFor("customization-approval"), original=structuredClone(snapshot);
  const approvalWording={label:"Design approval",approve:"I approve <this> design",decline:"Please revise the design"};
  const updated=editableSnapshot(snapshot,{approvalWording});
  const field=updated.clientFields.find(field=>field.id==="customizationApproval");
  assert.equal(field.label,approvalWording.label);
  assert.deepEqual(field.options,[approvalWording.approve,approvalWording.decline]);
  assert.deepEqual(snapshot,original);
  const html=fieldsHTML([field]);
  assert.equal((html.match(/type="radio"/g)||[]).length,2);
  assert.equal((html.match(/name="customizationApproval"/g)||[]).length,2);
  assert.match(html,/&lt;this&gt;/);
  assert.throws(()=>editableSnapshot(snapshot,{approvalWording:{...approvalWording,approve:""}}));
  assert.throws(()=>editableSnapshot(snapshot,{approvalWording:{...approvalWording,decline:approvalWording.approve}}));
  assert.doesNotMatch(snapshot.pages.join("\n"),/☐/);
  const row={...rowFor("customization-approval"),status:"Completed"}, before=structuredClone(row);
  const response=await handlerFor([row])(request("hmp-agreement-forms","PATCH",{id,action:"save",updatedAt:row.updated_at,approvalWording}));
  assert.equal(response.status,409);assert.deepEqual(row,before);
});

test("on-site drawings save, reopen, print and remain immutable with the completed record",async()=>{
  const row=rowFor("money-bank-verification"),h=handlerFor([row]),token=agreementToken(id,"seed");
  const drawing={strokes:[[[10,20],[50,60],[90,20]]],consent:true};
  const body={...bankBody(row),signatureDrawings:{signatureName:drawing,representativeOneSignature:drawing}};
  assert.equal((await h(request("hmp-agreement","POST",body,token))).status,200);
  const saved=structuredClone(row);
  const reopened=await (await h(request("hmp-agreement","GET",undefined,token))).json();
  assert.deepEqual(reopened.agreement.signature.drawings.signatureName.strokes,drawing.strokes);
  assert.equal((await h(request("hmp-agreement","POST",{...body,signatureDrawings:{}},token))).status,200);
  assert.deepEqual(row,saved);
  assert.equal((await h(request("hmp-agreement-forms","PATCH",{id,action:"save",updatedAt:row.updated_at}))).status,409);
});
test("drawing authorization, signer presence and content are validated before persistence",()=>{
  const row=rowFor("money-bank-verification"),body=bankBody(row),strokes=[[[10,20],[50,60]]];
  const before=structuredClone(row);
  for(const drawings of [{signatureName:{strokes,consent:false}},{representativeTwoSignature:{strokes,consent:true}},{other:{strokes,consent:true}},{signatureName:{strokes:"<svg>",consent:true}}]) assert.throws(()=>completionPayload(row,{...body,signatureDrawings:drawings}));
  const typed=completionPayload(row,body),drawn=completionPayload(row,{...body,signatureDrawings:{signatureName:{strokes,consent:true}}});
  assert.notEqual(typed.record_hash,drawn.record_hash);assert.deepEqual(row,before);
});

test("Money Table payment amounts use cents and never accept supplied calculated amounts", () => {
  assert.deepEqual(moneyTablePaymentAmounts("1154.00","50"),{retainerAmount:"577.00",finalPaymentAmount:"577.00"});
  assert.deepEqual(moneyTablePaymentAmounts("1154.00",""),{retainerAmount:"",finalPaymentAmount:""});
  assert.deepEqual(moneyTablePaymentAmounts("1154.00"),{retainerAmount:"346.20",finalPaymentAmount:"807.80"});
  assert.deepEqual(moneyTablePaymentAmounts("0.05"),{retainerAmount:"0.02",finalPaymentAmount:"0.03"});
  assert.deepEqual(moneyTablePaymentAmounts("0"),{retainerAmount:"0.00",finalPaymentAmount:"0.00"});
  for (const value of ["", "-1", "bad", "1.234", "10000001"]) assert.deepEqual(moneyTablePaymentAmounts(value),{retainerAmount:"",finalPaymentAmount:""});
  const fields = snapshotFor("money-collecting").adminFields;
  const answers = validateAnswers(fields,{serviceFee:"1154.00",retainerAmount:"999",finalPaymentAmount:"1"},false);
  assert.equal(answers.retainerAmount,"346.20");
  assert.equal(answers.finalPaymentAmount,"807.80");
  const html = fieldsHTML(fields,answers,"admin-answer",false);
  assert.match(html,/name="retainerAmount"\s+readonly aria-readonly="true"/);
  assert.match(html,/Final payment amount \(USD\) \(calculated\)/);
  assert.match(answersHTML(fields,answers),/\$346\.20/);
  assert.match(answersHTML(fields,answers),/\$807\.80/);
});

test("Money Table blank retainer requires custom terms and never implies no payment", () => {
  const snapshot = snapshotFor("money-collecting-changing");
  const values = {...inputFor(snapshot.adminFields),serviceFee:"1000",retainerPercent:"",customPaymentTerms:"",retainerDue:""};
  assert.throws(() => validateAnswers(snapshot.adminFields,values),/Enter custom payment terms/);
  values.customPaymentTerms="Payment in two installments agreed with the client.";
  const answers=validateAnswers(snapshot.adminFields,values);
  assert.equal(answers.retainerPercent,"");
  assert.equal(answers.retainerAmount,"");
  const issued=issuedSnapshot(snapshot,answers);
  assert.match(issued.pages.join("\n"),/Payment in two installments/);
  assert.doesNotMatch(issued.pages.join("\n"),/30%|50%/);
  const fifty=issuedSnapshot(snapshot,validateAnswers(snapshot.adminFields,{...values,retainerPercent:"50",retainerDue:"2026-11-01"}));
  assert.match(fifty.pages.join("\n"),/50% Non-Refundable Retainer/);
  assert.doesNotMatch(fifty.pages.join("\n"),/30%/);
});

test("old Money Table drafts gain calculated amounts but sent and signed records never change", () => {
  for (const templateId of ["money-collecting","money-collecting-changing"]) for (const status of ["Draft","Sent","Completed"]) {
    const row = {...rowFor(templateId),status};
    row.snapshot.adminFields = row.snapshot.adminFields.filter(field => !field.calculated);
    row.admin_answers = {...row.admin_answers,serviceFee:"1154.00"};
    delete row.admin_answers.retainerAmount; delete row.admin_answers.finalPaymentAmount;
    const original = structuredClone(row), result = publicAgreement(row);
    assert.deepEqual(row,original,"Read must not mutate the stored record");
    assert.deepEqual(result.snapshot.pages,original.snapshot.pages);
    assert.equal(result.adminAnswers.retainerAmount,status === "Draft" ? "346.20" : undefined);
    assert.equal(result.snapshot.adminFields.some(field => field.id === "finalPaymentAmount"),status === "Draft");
  }
});

test("Money Table calculated amounts persist on create, recalculate on save and reach the client on share", async () => {
  const rows = [], handler = handlerFor(rows), templateId="money-collecting-changing";
  const answers = {...inputFor(snapshotFor(templateId).adminFields),serviceFee:"1154.00",retainerAmount:"9999",finalPaymentAmount:"0"};
  const created = await handler(request("hmp-agreement-forms","POST",{templateId,clientName:"Payment Test",clientEmail:"client@example.test",answers}));
  assert.equal(created.status,201);
  const row = rows[0];
  assert.equal(row.admin_answers.retainerAmount,"346.20");
  assert.equal(row.admin_answers.finalPaymentAmount,"807.80");
  const saved = await handler(request("hmp-agreement-forms","PATCH",{id:row.id,action:"save",updatedAt:row.updated_at,clientName:row.client_name,clientEmail:row.client_email,answers:{...answers,serviceFee:"1000.01"}}));
  assert.equal(saved.status,200);
  assert.equal(row.admin_answers.retainerAmount,"300.00");
  assert.equal(row.admin_answers.finalPaymentAmount,"700.01");
  assert.equal((await handler(request("hmp-agreement-forms","PATCH",{id:row.id,action:"share",updatedAt:row.updated_at,hmpConsent:true}))).status,200);
  const client = (await (await handler(request("hmp-agreement","GET",null,agreementToken(row.id,row.token_nonce)))).json()).agreement;
  assert.equal(client.adminAnswers.retainerAmount,"300.00");
  assert.equal(client.adminAnswers.finalPaymentAmount,"700.01");
  assert.match(client.snapshot.pages.join("\n"),/30%/);
});

test("formatting persists through the agreement API and remains locked after sharing", async () => {
  const row = {...rowFor(),status:"Draft"}, handler = handlerFor([row]);
  const pages = row.snapshot.pages;
  const pageFormatting = pages.map((page,i) => i ? [] : [{start:0,end:10,bold:true,align:"center"}]);
  const saved = await handler(request("hmp-agreement-forms","PATCH",{id,action:"save",updatedAt:row.updated_at,clientName:row.client_name,clientEmail:row.client_email,answers:row.admin_answers,pages,pageFormatting}));
  assert.equal(saved.status,200);
  assert.deepEqual(row.snapshot.pageFormatting,pageFormatting);
  const shared = await handler(request("hmp-agreement-forms","PATCH",{id,action:"share",updatedAt:row.updated_at,hmpConsent:true}));
  assert.equal(shared.status,200);
  const client = (await (await handler(request("hmp-agreement","GET",null,agreementToken(id,"seed")))).json()).agreement;
  assert.deepEqual(client.snapshot.pageFormatting,pageFormatting);
  const original = structuredClone(row.snapshot);
  assert.equal((await handler(request("hmp-agreement-forms","PATCH",{id,action:"save",updatedAt:row.updated_at,pages,pageFormatting:pages.map(()=>[])}))).status,409);
  assert.deepEqual(row.snapshot,original);
});

test("bank form can submit without a second representative and reopens unchanged in Admin and client views", async () => {
  const row = rowFor("money-bank-verification"), handler = handlerFor([row]), body = bankBody(row);
  const original = structuredClone(row.snapshot), token = agreementToken(id,"seed");
  assert.equal(requiresSecondRepresentative(row.snapshot, body.answers), false);
  const result = await handler(request("hmp-agreement", "POST", body, token));
  assert.equal(result.status, 200);
  assert.equal(row.signature.representativeOneConsent, true);
  assert.equal(row.signature.representativeTwoConsent, false, "Never claim consent from an absent signer");
  assert.equal(row.signature.name, "HMP Attendant");
  assert.deepEqual(row.snapshot, original);
  for (const response of [await handler(request(`hmp-agreement-forms?id=${id}`)), await handler(request("hmp-agreement","GET",null,token))]) {
    const saved = (await response.json()).agreement;
    assert.equal(saved.clientAnswers.representativeTwoName, "");
    assert.equal(saved.signature.representativeTwoConsent, false);
    const html = answersHTML(saved.snapshot.clientFields, saved.clientAnswers);
    assert.match(html, /First \/ second designated representative initials at receipt/);
    assert.match(html, /First \/ second designated representative initials at reconciliation/);
    assert.match(html, /Second designated representative name<\/dt><dd>Not specified/);
  }
});

test("partial second-representative details cannot submit; errors identify missing fields", () => {
  const row=rowFor("money-bank-verification"), body=bankBody(row);
  for (const field of secondRepresentativeFields) {
    const answers={...body.answers,[field]:field.endsWith("Date") ? "2026-12-01" : "Second Signer"};
    assert.equal(requiresSecondRepresentative(row.snapshot, answers),true);
    assert.throws(()=>completionPayload(row,{...body,answers}),/Second .* required/);
  }
  assert.throws(()=>completionPayload(row,{...body,representativeTwoConsent:true}),/Second designated representative name is required/);
  assert.throws(()=>completionPayload(row,{...body,representativeOneConsent:false}),/first designated representative must consent/);
  assert.throws(()=>completionPayload(row,{...body,signatureName:"Wrong Person"}),/HMP attendant signature must match/);
  const whitespace={...body,answers:{...body.answers,representativeTwoName:"  ",representativeTwoSignature:"  ",representativeTwoDate:"  "}};
  assert.equal(completionPayload(row,whitespace).signature.representativeTwoConsent,false);
});

test("old bank drafts gain optional second signer without rewriting custom terms or issued snapshots", async () => {
  for(const status of ["Draft","Sent","Completed"]) {
    const row={...rowFor("money-bank-verification"),status};
    delete row.snapshot.optionalSecondRepresentative;
    row.snapshot.version="2026-10-12.1";
    row.snapshot.clientFields=row.snapshot.clientFields.map(f=>secondRepresentativeFields.includes(f.id)?{...f,required:true}:f);
    row.snapshot.pages=[...row.snapshot.pages,"Custom wording stays."];
    const original=structuredClone(row),handler=handlerFor([row]);
    const loaded=(await (await handler(request(`hmp-agreement-forms?id=${id}`))).json()).agreement;
    assert.deepEqual(row,original,"GET must not mutate storage");
    assert.deepEqual(loaded.snapshot.pages,original.snapshot.pages);
    if(status==="Draft") {
      assert.equal(loaded.snapshot.optionalSecondRepresentative,true);
      assert.equal(loaded.snapshot.version,"2026-10-16.1");
      assert.ok(loaded.snapshot.clientFields.filter(f=>secondRepresentativeFields.includes(f.id)).every(f=>!f.required));
      assert.equal((await handler(request("hmp-agreement-forms","PATCH",{id,action:"share",updatedAt:row.updated_at}))).status,200);
      assert.equal(row.snapshot.optionalSecondRepresentative,true);
      assert.equal((await handler(request("hmp-agreement","POST",bankBody(row),agreementToken(id,"seed")))).status,200);
    } else {
      assert.deepEqual(loaded.snapshot,original.snapshot);
      if(status==="Sent") {
        assert.equal(requiresSecondRepresentative(row.snapshot,{}),true);
        assert.throws(()=>completionPayload(row,bankBody(row)),/Second designated representative name is required/);
      }
    }
  }
});

test("agreement templates retain sourced terms and approved four-revision limit", () => {
  assert.equal(agreementTemplates.length,11);
  for(const t of agreementTemplates) {
    const s=snapshotFor(t.id);
    assert.ok(s.pages.length >= 1);
    assert.ok(s.pages.join("\n").length > (t.id === "general-agreement" ? 50 : 100));
    assert.equal(new Set([...s.adminFields,...s.clientFields].map(f=>f.id)).size, s.adminFields.length+s.clientFields.length);
    assert.match(s.sourceSha256,/^[a-f0-9]{64}$/);
  }
  const led=snapshotFor("led-customization").pages.join("\n");
  assert.match(led,/Included Revisions: 4 Revisions/);
  assert.doesNotMatch(led,/six\s*\(6\)/);
});
test("flexible agreement requires original wording and allows bounded titled sections", () => {
  const template = snapshotFor("custom-agreement");
  assert.equal(agreementTextIssues(template).length, 1);
  assert.throws(()=>issuedSnapshot(template,{}),/Replace the sample agreement text/);
  const pages = ["Service and partnership terms\n\nThe parties agree to the services described below.", "Additional information\n\nSite access will be arranged in advance."];
  const edited = editableSnapshot(template,{pages, title:"Event partnership agreement", pageFormatting:[[],[]]});
  assert.deepEqual(edited.pages,pages);
  assert.deepEqual(agreementTextIssues(edited),[]);
  assert.equal(issuedSnapshot(edited,{}).pages.length,2);
  assert.throws(()=>editableSnapshot(template,{pages:[]}),/original pages/);
  assert.throws(()=>editableSnapshot(template,{pages:Array(10).fill("Extra section")}),/eight added sections/);
});
test("general agreement starts without preset service or payment fields and requires entered terms", () => {
  const template = snapshotFor("general-agreement");
  assert.deepEqual(template.adminFields, []);
  assert.equal(agreementTextIssues(template).length, 1);
  const edited = editableSnapshot(template, {title:"Partnership Agreement", pages:["Partnership Agreement\n\nThe parties agree to work together on the project."], extraFields:[{id:"extra1",label:"Responsibilities"}]});
  assert.deepEqual(agreementTextIssues(edited), []);
  assert.equal(edited.adminFields[0].label, "Responsibilities");
  assert.equal(issuedSnapshot(edited, {}).title, "Partnership Agreement");
});
test("HMP can add titled detail boxes to an agreement draft and omit empty boxes from the client copy", () => {
  const template = snapshotFor("custom-agreement");
  const extraFields = [{id:"extra1",label:"Partner responsibilities"},{id:"extra3",label:"Venue requirements"}];
  const saved = editableSnapshot(template,{extraFields,answers:{extra1:"Supply staff",extra3:""}});
  assert.deepEqual(saved.adminFields.slice(-2).map(field => field.label),extraFields.map(field => field.label));
  const answers = validateAnswers(saved.adminFields,{extra1:"Supply staff",extra3:""},false);
  const clientCopy = answersHTML(saved.adminFields,answers);
  assert.match(clientCopy,/Partner responsibilities/);
  assert.doesNotMatch(clientCopy,/Venue requirements/);
  const revised = editableSnapshot(saved,{extraFields:[extraFields[1]]});
  assert.deepEqual(revised.adminFields.filter(field => /^extra/.test(field.id)).map(field => field.id),["extra3"]);
  assert.throws(() => editableSnapshot(template,{extraFields:[{id:"extra1",label:""}]}),/enter a unique title/);
  assert.throws(() => editableSnapshot(template,{extraFields:Array(9).fill({id:"extra1",label:"More"})}),/up to eight/);
});
test("new agreement revisions can leave signer name for the client to enter", () => {
  const original = snapshotFor("guest-seating");
  const revised = editableSnapshot(original,{clientEntersSignerName:true});
  assert.equal(revised.clientEntersSignerName,true);
  assert.equal(original.clientEntersSignerName,undefined);
  assert.equal(editableSnapshot(revised,{clientEntersSignerName:false}).clientEntersSignerName,false);
  assert.throws(()=>editableSnapshot(revised,{clientEntersSignerName:"yes"}),/signer name/);
});

test("separate Money Changing terms preserve bank verification without optional commission", () => {
  const snapshot=snapshotFor("money-changing"), original=structuredClone(snapshot);
  const answers=validateAnswers(snapshot.adminFields,{...inputFor(snapshot.adminFields),serviceFee:"1200",serviceHours:"6",retainerPercent:"",customPaymentTerms:"Payment by arrangement.",retainerDue:"",includeCommission:"No",includeTravelFee:"No",includeGrandTotal:"No"});
  const issued=issuedSnapshot(snapshot,answers), text=issued.pages.join("\n");
  assert.equal(issued.pages.length,5);
  assert.match(text,/Money Changing Service Only/);
  assert.match(text,/3 Money Associates/);
  assert.match(text,/3 Money Counting Machines/);
  assert.match(text,/Money Bank Transfer & Verification/);
  assert.match(text,/seven \(7\) days/);
  assert.match(text,/Payment by arrangement/);
  assert.match(text,/\$1200\.00/);
  assert.doesNotMatch(text,/\{\{|INSERT|REMOVE|IF ADDED|10\/06\/2025|1,115|409\.50|30%|Commission on Large Collections/);
  assert.deepEqual(snapshot,original);
});
test("validation covers required data, explicit choices, dates, limits and injection escaping", () => {
  const fields=snapshotFor("guest-seating").clientFields;
  assert.throws(()=>validateAnswers(fields,{}),/required/);
  assert.throws(()=>validateAnswers(fields,{...inputFor(fields),marketingConsent:"maybe"}),/invalid/);
  assert.throws(()=>validateAnswers(fields,{...inputFor(fields),eventDate:"2026-02-30"}),/invalid/);
  assert.throws(()=>validateAnswers(fields,{...inputFor(fields),guestCount:"-1"}),/invalid/);
  assert.throws(()=>validateAnswers(fields,{...inputFor(fields),clientName:"x".repeat(501)}),/too long/);
  assert.doesNotMatch(fieldsHTML(fields,{clientName:'"><script>alert(1)</script>'}), /<script>/);
  assert.doesNotMatch(answersHTML(fields,{clientName:"<img src=x>"}), /<img/);
});
test("new document titles and wording stay in their draft, while money amounts and dated clauses are materialized on issue", () => {
  const template = snapshotFor("money-collecting-changing");
  const edited = editableSnapshot(template, {title:"Client-specific money table agreement", pages:["Custom opening page", ...template.pages.slice(1)]});
  assert.equal(edited.title,"Client-specific money table agreement");
  assert.equal(edited.pages[0],"Custom opening page");
  assert.notEqual(template.pages[0],"Custom opening page");
  const answers = {...inputFor(template.adminFields), agreementDate:"2026-12-01", serviceFee:"1500", serviceHours:"6.5", cancellationDeadline:"2026-11-01", cancellationRefundAmount:"1050", includeCommission:"No", includeTravelFee:"No", includeGrandTotal:"No"};
  assert.equal(validateAnswers(template.adminFields, answers).serviceHours,"6.5");
  assert.throws(()=>validateAnswers(template.adminFields,{...answers,serviceHours:"3.5"}),/at least four hours/);
  const issued = issuedSnapshot(template, answers);
  const text = issued.pages.join("\n");
  assert.match(text,/\$1500\.00/);
  assert.match(text,/6\.5 Service Hours/);
  assert.match(text,/2026-11-01/);
  assert.doesNotMatch(text,/\{\{|2025|IF NOT NEEDED|ONLY KEEP THIS PART|\$585|\$835/);
  assert.equal(issued.optionalClauses,undefined);
  assert.throws(()=>editableSnapshot(template,{pages:["missing"]}),/page/);
});
test("validation returns every missing field with its editable field key", () => {
  const fields = snapshotFor("money-collecting-changing").adminFields;
  assert.throws(() => validateAnswers(fields, {}), error => {
    assert.equal(error.issues.length, fields.filter(field => field.required).length + 1);
    assert.deepEqual(error.issues.map(issue => issue.field), [...fields.filter(field => field.required).map(field => field.id), "retainerDue"]);
    return true;
  });
  assert.doesNotThrow(() => validateAnswers(fields, {}, false));
});

test("filled values left in double braces identify all pages and select exact text", () => {
  const snapshot = snapshotFor("money-collecting-changing");
  const pages = ["Known {{serviceFee}}", "Retainer {{$346.20}} and final {{$807.80}}", "Plain {4}", "Ends {{10:45PM}}", "Before {{10/18/2026}}, then {{$807.80}}"];
  const issues = agreementTextIssues({...snapshot, pages});
  assert.deepEqual(issues.map(issue => issue.pageIndex), [1, 1, 3, 4, 4]);
  assert.equal(pages[1].slice(issues[0].start, issues[0].end), "{{$346.20}}");
  assert.match(issues[0].message, /page 2.*\$346\.20/);
  assert.match(issues[0].help, /remove only its double braces/);
  assert.throws(() => issuedSnapshot({...snapshot, pages}, inputFor(snapshot.adminFields)), error => error.issues.length === 5);
  assert.equal(pages[1], "Retainer {{$346.20}} and final {{$807.80}}", "must not rewrite draft wording");
  for (const text of ["{{typo}}", "{{serviceFee", "orphan }}", "{{{serviceFee}}}"]) {
    assert.ok(agreementTextIssues({...snapshot, pages:[text]}).length, text);
  }
  assert.deepEqual(agreementTextIssues(snapshot), []);
});

test("bad agreement wording cannot issue, email or mutate a draft and returns locations", async () => {
  const row = {...rowFor("money-collecting-changing"), status:"Draft"};
  row.snapshot.pages = row.snapshot.pages.map((page, index) => index === 1 ? `${page}\nFinal payment {{$807.80}}` : page);
  const before = structuredClone(row);
  let sends = 0;
  const handler = handlerFor([row], true, async () => {sends++; return new Response("{}");});
  for (const action of ["send", "share"]) {
    const response = await handler(request("hmp-agreement-forms", "PATCH", {id, action, updatedAt:row.updated_at, hmpConsent:true}));
    assert.equal(response.status, 400);
    const data = await response.json();
    assert.equal(data.issues[0].pageIndex, 1);
    assert.match(data.error, /page 2.*\$807\.80/);
    assert.deepEqual(row, before);
  }
  assert.equal(sends, 0);
});

test("empty and overlong agreement pages identify each page", () => {
  const snapshot = snapshotFor("money-collecting-changing");
  const pages = [...snapshot.pages]; pages[1] = " "; pages[3] = "x".repeat(15001);
  assert.throws(() => editableSnapshot(snapshot, {pages}), error => {
    assert.deepEqual(error.issues.map(issue => issue.pageIndex), [1, 3]);
    assert.match(error.message, /page 2.*enter/);
    assert.match(error.message, /page 4.*15,000/);
    return true;
  });
});

test("on-site bank verification validates all included signatures and never emails the form", async () => {
  const row={...rowFor("money-bank-verification"),status:"Draft"};
  const handler=handlerFor([row]);
  assert.equal((await handler(request("hmp-agreement-forms","PATCH",{id,action:"send",updatedAt:row.updated_at}))).status,400);
  assert.equal((await handler(request("hmp-agreement-forms","PATCH",{id,action:"share",updatedAt:row.updated_at}))).status,200);
  const answers=inputFor(row.snapshot.clientFields);
  answers.representativeOneName="First Signer";answers.representativeOneSignature="First Signer";
  answers.representativeTwoName="Second Signer";answers.representativeTwoSignature="Second Signer";
  answers.attendantName="HMP Attendant";
  const token=agreementToken(id,"seed");
  const submit=body=>handler(request("hmp-agreement","POST",body,token));
  assert.equal((await submit({answers,signatureName:"HMP Attendant",consent:true,representativeOneConsent:true})).status,400);
  assert.equal((await submit({answers:{...answers,representativeTwoSignature:"Someone Else"},signatureName:"HMP Attendant",consent:true,representativeOneConsent:true,representativeTwoConsent:true})).status,400);
  assert.equal((await submit({answers,signatureName:"HMP Attendant",consent:true,representativeOneConsent:true,representativeTwoConsent:true})).status,200);
  assert.equal(row.status,"Completed");
  assert.equal(row.signature.representativeOneConsent,true);
  assert.equal(row.signature.representativeTwoConsent,true);
});
for (const templateId of ["money-collecting", "money-collecting-changing"]) {
  test(`${templateId}: service times survive old draft save, reopen, issue and client completion`, async () => {
    const row = {...rowFor(templateId), status:"Draft"};
    row.snapshot = {...row.snapshot, title:"Custom draft title", adminFields:row.snapshot.adminFields.filter(field => field.id !== "serviceStartTime")};
    row.snapshot.pages = [...row.snapshot.pages];
    row.snapshot.pages[0] += "\nClient-specific wording stays unchanged.";
    delete row.admin_answers.serviceStartTime;
    const original = structuredClone(row.snapshot);
    const handler = handlerFor([row]);
    const reopened = await (await handler(request(`hmp-agreement-forms?id=${id}`))).json();
    const fields = reopened.agreement.snapshot.adminFields;
    const startIndex = fields.findIndex(field => field.id === "serviceStartTime");
    assert.equal(fields[startIndex + 1].id, "serviceEndTime");
    assert.equal(fields[startIndex].type, "time");
    assert.equal(fields[startIndex].required, true);
    assert.deepEqual(row.snapshot, original, "Reading a draft must not write to storage");
    const missing = await handler(request("hmp-agreement-forms", "PATCH", {id, action:"share", updatedAt:row.updated_at, hmpConsent:true}));
    assert.equal(missing.status, 400);
    assert.equal((await missing.json()).error, "Scheduled service start time is required.");
    assert.equal(row.status, "Draft");
    assert.throws(() => validateAnswers(fields, {...row.admin_answers, serviceStartTime:"25:00"}), /Scheduled service start time/);
    // A service may cross midnight; do not assume an end time must be later on the same day.
    const answers = {...row.admin_answers, serviceStartTime:"20:30", serviceEndTime:"00:30"};
    const saved = await handler(request("hmp-agreement-forms", "PATCH", {id, action:"save", updatedAt:row.updated_at, clientName:row.client_name, clientEmail:row.client_email, answers}));
    assert.equal(saved.status, 200);
    assert.equal(row.admin_answers.serviceStartTime, "20:30");
    assert.equal(row.snapshot.adminFields.filter(field => field.id === "serviceStartTime").length, 1);
    assert.equal(row.snapshot.title, original.title);
    assert.deepEqual(row.snapshot.pages, original.pages);
    const loaded = await (await handler(request(`hmp-agreement-forms?id=${id}`))).json();
    assert.equal(loaded.agreement.adminAnswers.serviceStartTime, "20:30");
    assert.match(fieldsHTML(fields, loaded.agreement.adminAnswers), /name="serviceStartTime"[^>]*value="20:30"/);
    const shared = await handler(request("hmp-agreement-forms", "PATCH", {id, action:"share", updatedAt:row.updated_at, hmpConsent:true}));
    assert.equal(shared.status, 200);
    const token = agreementToken(id, "seed");
    const client = await (await handler(request("hmp-agreement", "GET", null, token))).json();
    const details = answersHTML(client.agreement.snapshot.adminFields, client.agreement.adminAnswers);
    assert.match(details, /Scheduled service start time<\/dt><dd>20:30/);
    assert.match(details, /Scheduled service end time<\/dt><dd>00:30/);
    const completed = await handler(request("hmp-agreement", "POST", {answers:inputFor(row.snapshot.clientFields), signatureName:"Test Client", consent:true}, token));
    assert.equal(completed.status, 200);
    assert.equal(row.admin_answers.serviceStartTime, "20:30");
    assert.equal(row.status, "Completed");
    assert.equal((await handler(request("hmp-agreement-forms", "PATCH", {id, action:"save", answers:{serviceStartTime:"10:00"}}))).status, 409);
  });
}
test("older sent and completed money agreements retain their exact snapshots", async () => {
  for (const status of ["Sent", "Completed"]) {
    const row = {...rowFor("money-collecting-changing"), status};
    row.snapshot = {...row.snapshot, adminFields:row.snapshot.adminFields.filter(field => field.id !== "serviceStartTime")};
    delete row.admin_answers.serviceStartTime;
    const original = structuredClone(row);
    const handler = handlerFor([row]);
    for (const response of [await handler(request(`hmp-agreement-forms?id=${id}`)), await handler(request("hmp-agreement", "GET", null, agreementToken(id,"seed")))]) {
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).agreement.snapshot, original.snapshot);
    }
    assert.deepEqual(row, original);
  }
});
test("completion requires consent, validates all answers, stamps signature and hides access secrets", () => {
  const row=rowFor();
  const body={answers:inputFor(row.snapshot.clientFields),signatureName:"Test Client",consent:true};
  assert.throws(()=>completionPayload(row,{...body,consent:false}),/consent/);
  const completed=completionPayload(row,body,"Test browser");
  assert.equal(completed.status,"Completed");
  assert.match(completed.record_hash,/^[a-f0-9]{64}$/);
  assert.equal(completed.signature.consent,row.snapshot.signingConsent);
  assert.throws(()=>completionPayload({...row,status:"Completed"},body),/not open/);
  assert.throws(()=>completionPayload({...row,expires_at:"2000-01-01"},body),/not open/);
  assert.ok(!("token_nonce" in publicAgreement(row)));
  assert.ok(!("token_hash" in publicAgreement(row)));
});
test("unauthorized admins, cross-origin writes and missing or unrelated client tokens are denied", async () => {
  const row=rowFor(), handler=handlerFor([row],false);
  assert.equal((await handler(request("hmp-agreement-forms"))).status,401);
  assert.equal((await handler(request("hmp-agreement"))).status,401);
  assert.equal((await handler(request("hmp-agreement","GET",null,"x".repeat(43)))).status,410);
  assert.equal((await handler(new Request("https://hmpeds.com/api/hmp-agreement",{method:"POST",headers:{Origin:"https://evil.test"}}))).status,403);
});
test("client submission saves once, retries return the same record, admin cannot modify completed form", async () => {
  const row=rowFor(), rows=[row], handler=handlerFor(rows);
  const token=agreementToken(id,"seed");
  const body={answers:inputFor(row.snapshot.clientFields),signatureName:"Test Client",consent:true};
  const res=await handler(request("hmp-agreement","POST",body,token));
  assert.equal(res.status,200); assert.equal(row.status,"Completed");
  const fingerprint=row.record_hash;
  const retry=await handler(request("hmp-agreement","POST",{...body,signatureName:"Different"},token));
  assert.equal(retry.status,200); assert.equal(row.record_hash,fingerprint); assert.equal(row.signature.name,"Test Client");
  assert.equal((await handler(request("hmp-agreement-forms","PATCH",{id,action:"save"}))).status,409);
  assert.equal((await handler(request("hmp-agreement-forms","PATCH",{id,action:"void"}))).status,409);
});
test("all agreement and verification forms can be completed with their full field sets", async () => {
  for(const t of agreementTemplates) {
    const row=rowFor(t.id), handler=handlerFor([row]);
    const answers=inputFor(row.snapshot.clientFields);
    const onSite=t.signatureMode === "on-site-three-signatures";
    if (onSite) {answers.representativeOneName="First Signer";answers.representativeOneSignature="First Signer";answers.representativeTwoName="Second Signer";answers.representativeTwoSignature="Second Signer";answers.attendantName="HMP Attendant";}
    const result=await handler(request("hmp-agreement","POST",{answers,signatureName:onSite ? "HMP Attendant" : "Test Client",consent:true,representativeOneConsent:onSite,representativeTwoConsent:onSite},agreementToken(id,"seed")));
    assert.equal(result.status,200,t.id); assert.equal(Object.keys(row.client_answers).length,row.snapshot.clientFields.length);
  }
});
test("draft creation cannot spoof status, owner, terms or signature; send locks snapshot and reuses email key", async () => {
  const rows=[], mail=[];
  const handler=handlerFor(rows,true,async(url,options)=>{mail.push(options);return new Response("{}",{status:200});});
  const snapshot=snapshotFor("guest-seating");
  let res=await handler(request("hmp-agreement-forms","POST",{templateId:"guest-seating",clientName:"Test",clientEmail:"client@example.test",answers:inputFor(snapshot.adminFields),status:"Completed",created_by:"spoof",snapshot:{pages:["fake"]}}));
  assert.equal(res.status,201); const row=rows[0];
  assert.equal(row.status,"Draft"); assert.equal(row.created_by,"admin@example.test"); assert.deepEqual(row.snapshot.pages,snapshot.pages);
  assert.equal((await handler(request("hmp-agreement-forms","PATCH",{id:row.id,action:"send",updatedAt:row.updated_at}))).status,400);
  res=await handler(request("hmp-agreement-forms","PATCH",{id:row.id,action:"send",updatedAt:row.updated_at,hmpConsent:true}));
  assert.equal(res.status,200); assert.equal(row.status,"Sent"); assert.ok(row.admin_answers.hmpSignedAt);
  assert.equal((await handler(request("hmp-agreement-forms","PATCH",{id:row.id,action:"save"}))).status,409);
  await handler(request("hmp-agreement-forms","PATCH",{id:row.id,action:"send"}));
  assert.equal(mail.length,1,"successful delivery retries must not send duplicate emails");
  assert.equal(mail[0].headers["Idempotency-Key"],`hmp-agreement/${row.id}/${hash(row.token_nonce)}`);
  assert.deepEqual(JSON.parse(mail[0].body).to,["client@example.test"]);
});

test("failed email keeps a recoverable sent record and retries use the same idempotency key", async()=>{
  const row={...rowFor(),status:"Draft"}, mail=[];
  const handler=handlerFor([row],true,async(url,options)=>{mail.push(options);return new Response("{}",{status:mail.length===1?502:200});});
  const first=await handler(request("hmp-agreement-forms","PATCH",{id,action:"send",updatedAt:row.updated_at,hmpConsent:true}));
  assert.equal(first.status,502);assert.equal(row.status,"Sent");
  const failed=await first.json();assert.match(failed.link,/agreement#token=/);
  const retry=await handler(request("hmp-agreement-forms","PATCH",{id,action:"send"}));
  assert.equal(retry.status,200);assert.equal(mail[0].headers["Idempotency-Key"],mail[1].headers["Idempotency-Key"]);
});
test("voided or expired links cannot read or sign and stale drafts cannot overwrite newer edits", async()=>{
  const row=rowFor(), handler=handlerFor([row]);
  await handler(request("hmp-agreement-forms","PATCH",{id,action:"void"}));
  assert.equal((await handler(request("hmp-agreement","GET",null,agreementToken(id,"seed")))).status,410);
  row.status="Sent";row.expires_at="2000-01-01";
  assert.equal((await handler(request("hmp-agreement","GET",null,agreementToken(id,"seed")))).status,410);
  row.status="Draft";
  assert.equal((await handler(request("hmp-agreement-forms","PATCH",{id,action:"save",clientName:"Changed",clientEmail:"client@example.test",answers:{},updatedAt:"old"}))).status,409);
  assert.equal(row.client_name,"Test Client");
});

for (const template of informationTemplates) {
  test(`${template.id}: create, share, validate, submit, reopen and view saved answers in Admin`, async () => {
    const rows = [], mail = [];
    const admin = handlerFor(rows, true, async (...args) => {mail.push(args); return new Response("{}");});
    const client = handlerFor(rows, false);
    const create = await admin(request("hmp-agreement-forms", "POST", {templateId:template.id, clientName:"Test Client", clientEmail:"client@example.test", answers:{eventName:"Test event"}, snapshot:{kind:"contract"}, status:"Completed"}));
    assert.equal(create.status, 201);
    const row = rows[0];
    assert.equal(row.status, "Draft"); assert.equal(row.snapshot.kind, "information");
    const token = agreementToken(row.id, row.token_nonce);
    assert.equal((await client(request("hmp-agreement", "GET", null, token))).status, 410);
    const share = await admin(request("hmp-agreement-forms", "PATCH", {id:row.id, action:"share", updatedAt:row.updated_at}));
    assert.equal(share.status, 200);
    assert.match((await share.json()).link, /https:\/\/hmpeds.com\/agreement#token=/);
    assert.equal(mail.length, 0, "Creating a private link must not email a client");
    assert.equal(row.admin_answers.hmpSignedAt, undefined);
    assert.equal((await client(request("hmp-agreement", "GET", null, token))).status, 200);
    assert.equal((await client(request("hmp-agreement", "POST", {answers:{}}, token))).status, 400);
    assert.equal(row.status, "Sent", "Validation failure must leave form open");
    const detailId = row.snapshot.clientFields.some(field => field.id === "responsibleContact") ? "responsibleContact" : "additionalInformation";
    const answers = {...inputFor(row.snapshot.clientFields), [detailId]:"First line\nSecond line", injectedField:"ignore me"};
    const submit = await client(request("hmp-agreement", "POST", {answers}, token));
    assert.equal(submit.status, 200); assert.equal(row.status, "Completed");
    assert.equal(row.signature, null); assert.equal(row.client_answers.injectedField, undefined);
    assert.equal(row.client_answers[detailId], answers[detailId]);
    const fingerprint = row.record_hash;
    const retry = await client(request("hmp-agreement", "POST", {answers:{[detailId]:"overwritten"}}, token));
    assert.equal(retry.status, 200); assert.equal(row.record_hash, fingerprint);
    for (const response of [await client(request("hmp-agreement", "GET", null, token)), await admin(request(`hmp-agreement-forms?id=${row.id}`))]) {
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.agreement.clientAnswers[detailId], answers[detailId]);
      assert.equal(data.agreement.token_nonce, undefined); assert.equal(data.agreement.token_hash, undefined);
    }
    assert.equal((await admin(request("hmp-agreement-forms", "PATCH", {id:row.id, action:"save"}))).status, 409);
  });
}

test("information email uses native form wording without signing and only sends once", async () => {
  const row = {...rowFor(informationTemplates[0].id), status:"Draft"}, mail = [];
  const handler = handlerFor([row], true, async (_,options) => {mail.push(JSON.parse(options.body)); return new Response("{}");});
  const sent = await handler(request("hmp-agreement-forms", "PATCH", {id,action:"send",updatedAt:row.updated_at}));
  assert.equal(sent.status, 200);
  assert.match(mail[0].html, /Complete your form/);
  assert.doesNotMatch(mail[0].html, /complete, and sign|Complete and sign/);
  await handler(request("hmp-agreement-forms", "PATCH", {id,action:"send"}));
  assert.equal(mail.length, 1);
});

test("agreement link-only activation requires HMP consent and sends no email", async () => {
  const row = {...rowFor(), status:"Draft"};
  assert.equal((await handlerFor([row])(request("hmp-agreement-forms", "PATCH", {id,action:"share",updatedAt:row.updated_at}))).status, 400);
  assert.equal(row.status, "Draft");
  let emails=0;
  const handler=handlerFor([row],true,async()=>{emails++;return new Response("{}",{status:200});});
  const result=await handler(request("hmp-agreement-forms","PATCH",{id,action:"share",updatedAt:row.updated_at,hmpConsent:true}));
  assert.equal(result.status,200);
  assert.match((await result.json()).link,/agreement#token=/);
  assert.equal(row.status,"Sent");
  assert.equal(emails,0);
});

test("information storage failure does not claim completion", async () => {
  const row = rowFor(informationTemplates[0].id);
  const db = fakeDatabase([row]);
  const original = db.from;
  db.from = () => {
    const query = original();
    query.update = () => ({eq(){return this;}, gt(){return this;}, select(){return this;}, maybeSingle:async()=>({error:{message:"unavailable"},data:null})});
    return query;
  };
  const handler = createAgreementHandler({getUserFn:async()=>null,databaseFactory:()=>db});
  const result = await handler(request("hmp-agreement", "POST", {answers:inputFor(row.snapshot.clientFields)}, agreementToken(id,"seed")));
  assert.equal(result.status, 502); assert.equal(row.status, "Sent");
  assert.match((await result.json()).error, /could not be saved/);
});

test("new agreements and information forms expire exactly seven days after activation", async (t) => {
  const now = Date.parse("2026-10-16T18:00:00Z");
  t.mock.timers.enable({apis:["Date"], now});
  for (const template of ["guest-seating", informationTemplates[0].id]) {
    const row = {...rowFor(template), status:"Draft"}, mail = [];
    const handler = handlerFor([row], true, async (_, options) => {mail.push(JSON.parse(options.body)); return new Response("{}");});
    const sent = await handler(request("hmp-agreement-forms", "PATCH", {id, action:"send", updatedAt:row.updated_at, hmpConsent:true}));
    assert.equal(sent.status, 200);
    assert.equal(Date.parse(row.expires_at), now + 7 * 86400000);
    assert.match(mail[0].html, /valid for 7 days/);
    assert.doesNotMatch(mail[0].html, /90 days/);
    const token = agreementToken(id, row.token_nonce);
    t.mock.timers.setTime(now + 7 * 86400000 - 1);
    assert.equal((await handler(request("hmp-agreement", "GET", null, token))).status, 200);
    t.mock.timers.setTime(now + 7 * 86400000);
    assert.equal((await handler(request("hmp-agreement", "GET", null, token))).status, 410);
    assert.equal((await handler(request("hmp-agreement", "POST", {answers:{}}, token))).status, 410);
    t.mock.timers.setTime(now);
  }
});

test("expired forms renew and resend without changing document details; old tokens stay invalid", async () => {
  for (const template of ["guest-seating", informationTemplates[0].id]) {
    const row = {...rowFor(template), expires_at:"2000-01-01T00:00:00Z", email_delivered_at:"1999-12-25T00:00:00Z"};
    const original = structuredClone(row), mail = [];
    const handler = handlerFor([row], true, async (_, options) => {mail.push(options); return new Response("{}");});
    const before = Date.now();
    const result = await handler(request("hmp-agreement-forms", "PATCH", {id, action:"resend", updatedAt:row.updated_at}));
    assert.equal(result.status, 200);
    assert.equal(mail.length, 1);
    assert.ok(Date.parse(row.expires_at) >= before + 7 * 86400000);
    assert.ok(Date.parse(row.expires_at) <= Date.now() + 7 * 86400000);
    assert.deepEqual(row.snapshot, original.snapshot);
    assert.deepEqual(row.admin_answers, original.admin_answers);
    assert.equal(row.sent_at, original.sent_at);
    assert.notEqual(row.token_nonce, original.token_nonce);
    assert.equal((await handler(request("hmp-agreement", "GET", null, agreementToken(id, original.token_nonce)))).status, 410);
    assert.equal((await handler(request("hmp-agreement", "POST", {answers:{}}, agreementToken(id, original.token_nonce)))).status, 410);
    assert.equal((await handler(request("hmp-agreement", "GET", null, agreementToken(id, row.token_nonce)))).status, 200);
    assert.equal((await handler(request("hmp-agreement-forms", "PATCH", {id, action:"resend", updatedAt:original.updated_at}))).status, 409);
    assert.equal(mail.length, 1);
  }
});

test("renewal rejects unauthorized, stale, void, completed and unexpired requests", async () => {
  for (const status of ["Draft", "Void", "Completed", "Sent"]) {
    const row = {...rowFor(), status}, original = structuredClone(row);
    const handler = handlerFor([row]);
    assert.equal((await handler(request("hmp-agreement-forms", "PATCH", {id, action:"resend", updatedAt:row.updated_at}))).status, 409);
    assert.deepEqual(row, original);
  }
  const row = {...rowFor(), expires_at:"2000-01-01T00:00:00Z"}, original = structuredClone(row);
  assert.equal((await handlerFor([row], false)(request("hmp-agreement-forms", "PATCH", {id, action:"renew", updatedAt:row.updated_at}))).status, 401);
  assert.equal((await handlerFor([row])(request("hmp-agreement-forms", "PATCH", {id, action:"renew", updatedAt:"stale"}))).status, 409);
  assert.deepEqual(row, original);
});

test("on-site renewal stays link-only and failed renewed emails can retry without renewing again", async () => {
  const row = {...rowFor("money-bank-verification"), expires_at:"2000-01-01T00:00:00Z"};
  let emails = 0;
  const handler = handlerFor([row], true, async () => {emails++; return new Response("{}");});
  assert.equal((await handler(request("hmp-agreement-forms", "PATCH", {id, action:"resend", updatedAt:row.updated_at}))).status, 400);
  assert.equal((await handler(request("hmp-agreement-forms", "PATCH", {id, action:"renew", updatedAt:row.updated_at}))).status, 200);
  assert.equal(emails, 0);
  const retryRow = {...rowFor(), expires_at:"2000-01-01T00:00:00Z", email_delivered_at:"1999-12-25"}, mail=[];
  const retryHandler = handlerFor([retryRow], true, async (_, options) => {mail.push(options); return new Response("{}", {status:mail.length === 1 ? 502 : 200});});
  const first = await retryHandler(request("hmp-agreement-forms", "PATCH", {id, action:"resend", updatedAt:retryRow.updated_at}));
  assert.equal(first.status, 502);
  assert.ok((await first.json()).link);
  const token = retryRow.token_nonce, expiry = retryRow.expires_at;
  assert.equal((await retryHandler(request("hmp-agreement-forms", "PATCH", {id, action:"send"}))).status, 200);
  assert.equal(retryRow.token_nonce, token); assert.equal(retryRow.expires_at, expiry);
  assert.equal(mail[0].headers["Idempotency-Key"], mail[1].headers["Idempotency-Key"]);
});

test("retrying an existing active link preserves its promised deadline", async () => {
  const row = rowFor(), expiry = row.expires_at, seed = row.token_nonce, mail=[];
  const handler = handlerFor([row], true, async (_, options) => {mail.push(JSON.parse(options.body)); return new Response("{}");});
  assert.equal((await handler(request("hmp-agreement-forms", "PATCH", {id, action:"send"}))).status, 200);
  assert.equal(row.expires_at, expiry); assert.equal(row.token_nonce, seed);
  assert.ok(mail[0].html.includes(new Date(expiry).toLocaleString("en-US", {timeZone:"America/New_York", timeZoneName:"short"})));
});

test("a token rotated between client read and completion cannot submit", async () => {
  const row = rowFor(), db = fakeDatabase([row]), originalFrom = db.from;
  db.from = () => {
    const query = originalFrom(), update = query.update;
    query.update = function (payload) {
      row.token_hash = hash("a-different-token");
      return update.call(this, payload);
    };
    return query;
  };
  const handler = createAgreementHandler({getUserFn:async()=>null, databaseFactory:()=>db});
  const response = await handler(request("hmp-agreement", "POST", {answers:inputFor(row.snapshot.clientFields), signatureName:"Test Client", consent:true}, agreementToken(id,"seed")));
  assert.equal(response.status, 409);
  assert.equal(row.status, "Sent"); assert.equal(row.signature, undefined);
});
