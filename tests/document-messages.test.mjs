import test from "node:test";
import assert from "node:assert/strict";
import {createSendInvoiceHandler} from "../netlify/functions/hmp-send-invoice.mts";
import {createSendContractHandler} from "../netlify/functions/hmp-send-contract.mts";
import {createShareDocumentHandler} from "../netlify/functions/hmp-share-document.mts";
import {createConversationHandler} from "../netlify/functions/hmp-conversation.mts";
import {createMessagesHandler} from "../netlify/functions/hmp-messages.mts";
import {documentSnapshot,prepareDocumentConversation} from "../netlify/functions/_document-messages.mts";
import {tokenHash} from "../netlify/functions/_conversation-security.mts";
import {serializeProposal} from "../proposal-ui.js";
import {hubMessages} from "../client-hub.js";
const settings={RESEND_API_KEY:"test",HMP_INVOICE_FROM_EMAIL:"sender@example.test",SUPABASE_SERVICE_ROLE_KEY:"test-secret",HMP_ADMIN_EMAILS:"admin@example.test"};
globalThis.Netlify={env:{get:key=>settings[key]}};
const id="11111111-1111-4111-8111-111111111111",inquiryId="22222222-2222-4222-8222-222222222222",conversationId="33333333-3333-4333-8333-333333333333",requestId="44444444-4444-4444-8444-444444444444";
const token="a".repeat(43);
test("Admin can extend a portal without replacing its URL or PIN or clearing revocation",async()=>{
  const db=database();
  const handler=createMessagesHandler({getUserFn:async()=>({email:"admin@example.test"}),databaseFactory:()=>db});
  const before=structuredClone(db.rows.hmp_client_conversations[0]);
  db.rows.hmp_client_conversations[0].token_expires_at="2001-01-01";
  const call=(expirationDate,origin="https://hmpeds.com")=>handler(new Request("https://hmpeds.com/api/hmp-messages",{method:"POST",headers:{Origin:origin},body:JSON.stringify({action:"set-link-expiration",conversationId,expirationDate})}));
  assert.equal((await call("2090-12-31")).status,200);
  const saved=db.rows.hmp_client_conversations[0];
  assert.equal(saved.token_expires_at,"2091-01-01T04:59:59.999Z");
  assert.equal(saved.access_token_hash,before.access_token_hash);assert.equal(saved.token_nonce,before.token_nonce);
  assert.equal((await call("2001-01-01")).status,400);
  assert.equal((await call("2090-12-31","https://evil.test")).status,403);
  saved.revoked_at=new Date().toISOString();
  const revokedAt=saved.revoked_at;
  assert.equal((await call("2090-12-31")).status,200);
  assert.equal(saved.revoked_at,revokedAt);
  const unauthorized=createMessagesHandler({getUserFn:async()=>null,databaseFactory:()=>db});
  assert.equal((await unauthorized(new Request("https://hmpeds.com/api/hmp-messages",{method:"POST",body:JSON.stringify({action:"set-link-expiration",conversationId,expirationDate:"2090-12-31"})}))).status,401);
});
test("event hub honors saved expiry regardless of event age; expired access fails and staff records survive",async()=>{
  const db=database(), client=createConversationHandler({databaseFactory:()=>db});
  db.rows.hmp_client_messages.push({id:"kept",conversation_id:conversationId,body:"Keep signed/payment history",sender:"admin",attachments:[]});
  const call=(method="GET",suffix="",body)=>client(new Request(`https://hmpeds.com/api/hmp-conversation${suffix}`,{method,headers:{Authorization:`Bearer ${token}`,Origin:"https://hmpeds.com"},...(body?{body:JSON.stringify(body)}:{})}));
  const setup=await call("POST","?pin=setup",{pin:"065432",confirmPin:"065432"});
  assert.equal(setup.status,200);
  const cookie=setup.headers.get("set-cookie").split(";")[0];
  db.rows.hmp_admin_inquiries[0].celebration_date="2000-01-01";
  assert.equal((await client(new Request("https://hmpeds.com/api/hmp-conversation",{headers:{Authorization:`Bearer ${token}`,Cookie:cookie}}))).status,200);
  db.rows.hmp_client_conversations[0].token_expires_at="2001-01-01";
  const before=structuredClone(db.rows);
  for(const [method,suffix,body] of [["GET",""],["POST","?pin=setup",{pin:"065432",confirmPin:"065432"}],["POST","",{action:"prepare-upload"}],["POST","",{action:"send",message:"No new writes"}]]){
    const response=await call(method,suffix,body);assert.equal(response.status,401);assert.match((await response.json()).error,/expired/);
  }
  assert.equal((await client(new Request("https://hmpeds.com/api/hmp-conversation",{headers:{Authorization:`Bearer ${token}`,Cookie:cookie}}))).status,401);
  assert.deepEqual(db.rows,before);
  const admin=createMessagesHandler({getUserFn:async()=>({email:"admin@example.test"}),databaseFactory:()=>db});
  const response=await admin(new Request("https://hmpeds.com/api/hmp-messages"));
  assert.equal(response.status,200);assert.equal((await response.json()).threads[0].messages[0].body,"Keep signed/payment history");
});
const record={id,inquiry_id:inquiryId,client_name:"Test <Client>",client_email:"client@example.test",invoice_number:"HMP-101",contract_number:"HMP-C-101",event_date:"2099-10-01",event_name:"Test Event",items:[{description:"Service\nDetails",quantity:1,rate:900,amount:900}],total:900,total_amount:900,scope_of_work:"Services\nMore details",status:"Draft",billing_address:"PRIVATE",created_by:"admin-only",email_message_id:"private-id"};
function database(){
  const rows={hmp_admin_invoices:[structuredClone(record)],hmp_admin_contracts:[structuredClone(record)],hmp_admin_inquiries:[{submission_id:inquiryId,email:record.client_email,client_name:record.client_name,celebration_date:record.event_date,internal_notes:"Private staff note",raw_payload:{"second-location":"Second venue",unrecognized:"Never expose"}}],hmp_client_conversations:[{id:conversationId,inquiry_id:inquiryId,token_nonce:"nonce",access_token_hash:tokenHash(token),token_expires_at:"2099-01-01",revoked_at:null}],hmp_client_messages:[]};
  rows.hmp_client_portal_pins=[];
  return {rows,failSave:false,from(table){
    let filters=[],op="read",payload,options;
    const q={select(){return this;},order(){return this;},limit(){return this;},range(){return this;},eq(k,v){filters.push(r=>r[k]===v);return this;},in(k,v){filters.push(r=>v.includes(r[k]));return this;},
      is(k,v){filters.push(r=>(r[k] ?? null)===v);return this;},
      update(v){op="update";payload=v;return this;},upsert(v,o){op="upsert";payload=v;options=o;return this;},
      execute(single=false){let found=rows[table].filter(r=>filters.every(f=>f(r)));if(op==="update")found.forEach(r=>Object.assign(r,payload));
        if(op==="upsert"){
          const exists=rows[table].find(r=>r[options.onConflict]===payload[options.onConflict]);
          // New hub expiry is generated by the database trigger (covered in the SQL suite).
          if(table==="hmp_client_conversations" && !exists) payload={...payload,token_expires_at:"2099-10-09T03:59:59.999Z",expiration_mode:"event"};
          if(exists)Object.assign(exists,payload);else rows[table].push(structuredClone(payload));found=[exists || payload];
        }
        return {data:single ? found[0] || null : found,error:null};},
      single(){return Promise.resolve(this.execute(true));},maybeSingle(){return Promise.resolve(this.execute(true));},then(a,b){return Promise.resolve(this.execute()).then(a,b);}};return q;
    },async rpc(name,p){
      if(name==="hmp_client_pin_attempt"){
        if(!rows.hmp_client_portal_pins.some(r=>r.id===p.p_id))rows.hmp_client_portal_pins.push({id:p.p_id,pin_hash:null,version:"test-version"});
        return {data:true,error:null};
      }
      assert.ok(["hmp_record_sent_document","hmp_record_shared_document"].includes(name));if(this.failSave)return {error:{code:"test"}};
      if(!rows.hmp_client_messages.some(m=>m.id===p.p_message_id))rows.hmp_client_messages.push({id:p.p_message_id,conversation_id:p.p_conversation_id,sender:"admin",body:name==="hmp_record_shared_document" ? "Document shared" : "Document sent",document:structuredClone(p.p_snapshot),email_notified_at:name==="hmp_record_shared_document" ? null : new Date().toISOString(),created_at:new Date().toISOString()});
      return {error:null};
    }};
}
test("admins can copy an unsent invoice link without emailing or marking it sent",async()=>{
  const db=database();
  const handler=createShareDocumentHandler({getUserFn:async()=>({email:"admin@example.test"}),databaseFactory:()=>db});
  const share=()=>new Request("https://hmpeds.com/api/hmp-documents/share",{method:"POST",headers:{Origin:"https://hmpeds.com"},body:JSON.stringify({kind:"invoice",id})});
  const response=await handler(share());
  assert.equal(response.status,200);
  assert.match((await response.json()).clientUrl,/conversation#token=/);
  assert.equal((await handler(share())).status,200);
  assert.equal(db.rows.hmp_client_messages.length,1);
  assert.equal(db.rows.hmp_client_messages[0].email_notified_at,null);
  assert.equal(db.rows.hmp_admin_invoices[0].status,"Draft");
  assert.equal((await createShareDocumentHandler({getUserFn:async()=>null,databaseFactory:()=>db})(share())).status,401);
  db.rows.hmp_admin_invoices[0].deleted_at=new Date().toISOString();
  assert.equal((await handler(share())).status,409);
});
const req=(body={id,requestId},origin="https://hmpeds.com")=>new Request("https://hmpeds.com/api/send",{method:"POST",headers:{Origin:origin},body:JSON.stringify(body)});
for(const [kind,factory] of [["invoice",createSendInvoiceHandler],["contract",createSendContractHandler]]) {
  test(`${kind} sends a private link and immutable copy visible to both participants; retry adds no duplicate`,async()=>{
    const db=database(),emails=[];
    const h=factory({getUserFn:async()=>({email:"admin@example.test"}),databaseFactory:()=>db,fetchFn:async(_,o)=>{emails.push(o);return Response.json({id:"mail-id"});}});
    assert.equal((await h(req())).status,200);assert.equal((await h(req())).status,200);
    assert.equal(db.rows.hmp_client_messages.length,1);
    const copy=db.rows.hmp_client_messages[0].document;assert.equal(copy.kind,kind);assert.ok(!("billing_address" in copy));assert.ok(!("created_by" in copy));
    db.rows[`hmp_admin_${kind}s`][0].total=1234;assert.equal(copy.total || copy.total_amount,900);
    assert.equal(emails[0].headers["Idempotency-Key"],emails[1].headers["Idempotency-Key"]);
    const mail=JSON.parse(emails[0].body);assert.deepEqual(mail.to,[record.client_email]);assert.match(mail.html,/conversation#token=/);
    const client=createConversationHandler({databaseFactory:()=>db});
    assert.equal((await client(new Request("https://hmpeds.com/api/hmp-conversation",{headers:{Authorization:`Bearer ${token}`}}))).status,401);
    const setup=await client(new Request("https://hmpeds.com/api/hmp-conversation?pin=setup",{method:"POST",headers:{Authorization:`Bearer ${token}`,Origin:"https://hmpeds.com"},body:JSON.stringify({pin:"065432",confirmPin:"065432"})}));
    assert.equal(setup.status,200);
    const clientData=await (await client(new Request("https://hmpeds.com/api/hmp-conversation",{headers:{Authorization:`Bearer ${token}`,Cookie:setup.headers.get("set-cookie").split(";")[0]}}))).json();
    assert.deepEqual(clientData.messages[0].document,copy);
    assert.equal(clientData.inquiry.secondLocation,"Second venue");
    assert.equal(clientData.inquiry.name,record.client_name);
    assert.ok(!("internalNotes" in clientData.inquiry));
    assert.ok(!JSON.stringify(clientData).includes("Never expose"));
    assert.equal((await client(new Request("https://hmpeds.com/api/hmp-conversation",{headers:{Authorization:`Bearer ${"b".repeat(43)}`}}))).status,401);
    const admin=createMessagesHandler({getUserFn:async()=>({email:"admin@example.test"}),databaseFactory:()=>db});
    const adminData=await (await admin(new Request("https://hmpeds.com/api/hmp-messages"))).json();assert.deepEqual(adminData.threads[0].messages[0].document,copy);
  });
  test(`${kind} failures and recipient mismatches cannot expose a document or falsely mark it sent`,async()=>{
    const db=database();let calls=0,failEmail=true;
    const h=factory({getUserFn:async()=>({email:"admin@example.test"}),databaseFactory:()=>db,fetchFn:async()=>{calls++;return Response.json({}, {status:failEmail ? 503 : 200});}});
    assert.equal((await h(req())).status,502);assert.equal(db.rows.hmp_client_messages.length,0);
    assert.equal((await h(req({id,requestId,recipient:"other@example.test"}))).status,409);
    db.rows.hmp_admin_inquiries[0].email="other@example.test";assert.equal((await h(req())).status,409);assert.equal(calls,1);
    db.rows.hmp_admin_inquiries[0].email=record.client_email;db.rows.hmp_client_conversations[0].revoked_at="2026-01-01";
    assert.equal((await h(req())).status,409);assert.equal(calls,1);db.rows.hmp_client_conversations[0].revoked_at=null;
    assert.equal((await h(req(undefined,"https://evil.test"))).status,403);
    const unauthorized=factory({getUserFn:async()=>null,databaseFactory:()=>db});assert.equal((await unauthorized(req())).status,401);
    failEmail=false;db.failSave=true;const response=await h(req());assert.equal(response.status,502);assert.match((await response.json()).error,/Email sent.*Retry/);assert.equal(db.rows.hmp_client_messages.length,0);
    db.failSave=false;assert.equal((await h(req())).status,200);assert.equal(db.rows.hmp_client_messages.length,1);
  });
}
test("standalone documents reuse the exact email/event inquiry or safely create a linked conversation",async()=>{
  const db=database(),unlinked={...record,inquiry_id:null};
  const first=await prepareDocumentConversation(db,"invoice",unlinked,record.client_email,"admin");assert.equal(first.conversation.id,conversationId);
  db.rows.hmp_admin_inquiries=[];db.rows.hmp_client_conversations=[];
  await prepareDocumentConversation(db,"invoice",unlinked,record.client_email,"admin");
  await prepareDocumentConversation(db,"invoice",unlinked,record.client_email,"admin");
  assert.equal(db.rows.hmp_admin_inquiries.length,1);assert.equal(db.rows.hmp_client_conversations.length,1);
  assert.equal(db.rows.hmp_admin_invoices[0].inquiry_id,db.rows.hmp_admin_inquiries[0].submission_id);
});
test("snapshots contain only client-facing document fields, not arbitrary record or line-item metadata",()=>{
  const snapshot=documentSnapshot("invoice",{...record,items:[{...record.items[0],secret:"hidden"}]});
  assert.ok(!JSON.stringify(snapshot).includes("hidden"));assert.ok(!JSON.stringify(snapshot).includes("PRIVATE"));
  assert.equal(snapshot.items[0].description,"Service\nDetails");
});

test("IMG_1965: Admin deletion removes document revisions from the authenticated client API and every hub tab",async()=>{
  for(const kind of ["proposal","invoice","contract","form","receipt"]){
    const db=database();
    const body=kind==="proposal"?serializeProposal({title:"Removed proposal",serviceFee:100}):"Removed document";
    const original={id,conversation_id:conversationId,sender:"admin",body,created_at:"2026-10-01",attachments:[],
      ...(kind!=="proposal"?{document:{kind,id}}:{})};
    const latest={...original,id:requestId,created_at:"2026-10-02",revision_root_id:id,
      ...(kind!=="proposal"?{document:{kind,id:requestId,revisionRootId:id}}:{})};
    const otherEvent={...original,id:"other-event-copy",conversation_id:inquiryId};
    db.rows.hmp_client_messages.push(original,latest,otherEvent);
    const recordsBefore=structuredClone([db.rows.hmp_admin_invoices,db.rows.hmp_admin_contracts]);
    const admin=createMessagesHandler({getUserFn:async()=>({email:"admin@example.test"}),databaseFactory:()=>db});
    const removed=await admin(req({action:"delete-message",conversationId,messageId:requestId}));
    assert.equal(removed.status,200,kind);
    const client=createConversationHandler({databaseFactory:()=>db});
    const setup=await client(new Request("https://hmpeds.com/api/hmp-conversation?pin=setup",{method:"POST",headers:{Authorization:`Bearer ${token}`,Origin:"https://hmpeds.com"},body:JSON.stringify({pin:"065432",confirmPin:"065432"})}));
    assert.equal(setup.status,200);
    const clientRequest=()=>new Request("https://hmpeds.com/api/hmp-conversation",{headers:{Authorization:`Bearer ${token}`,Cookie:setup.headers.get("set-cookie").split(";")[0]}});
    const response=await client(clientRequest());
    assert.equal(response.status,200);
    const data=await response.json();
    assert.deepEqual(data.messages,[],kind);
    for(const tab of ["all","messages","proposals","invoices","contracts","forms","receipts"])
      assert.deepEqual(hubMessages(data.messages,tab),[],`${kind}: ${tab}`);
    assert.equal(db.rows.hmp_client_messages.length,3,"no stored copies erased");
    assert.deepEqual([db.rows.hmp_admin_invoices,db.rows.hmp_admin_contracts],recordsBefore,"billing and signed records untouched");
    assert.equal(otherEvent.deleted_at,undefined,"another event remains untouched");
    // A newly shared copy is the only version returned; never leak deletion markers.
    db.rows.hmp_client_messages.push({...latest,id:"resent",created_at:"2026-10-04",deleted_at:null});
    const resent=await (await client(clientRequest())).json();
    assert.deepEqual(resent.messages.map(message=>message.id),["resent"]);
    assert.equal("deleted_at" in resent.messages[0],false);
  }
});

test("only an authorized same-origin admin can reset a PIN; old sessions stop and messages survive",async()=>{
  const db=database(),mail=[];
  db.rows.hmp_client_messages.push({id:"saved-message",conversation_id:conversationId,body:"Keep this message",sender:"admin",attachments:[]});
  const client=createConversationHandler({databaseFactory:()=>db});
  const clientRequest=(privateToken=token,cookie="",action="",body)=>new Request(`https://hmpeds.com/api/hmp-conversation${action?`?pin=${action}`:""}`,{method:action?"POST":"GET",headers:{Authorization:`Bearer ${privateToken}`,Origin:"https://hmpeds.com",Cookie:cookie},...(body?{body:JSON.stringify(body)}:{})});
  const setup=await client(clientRequest(token,"","setup",{pin:"065432",confirmPin:"065432"}));
  const cookie=setup.headers.get("set-cookie").split(";")[0];
  const request=origin=>req({action:"reset-pin",inquiryId},origin);
  for(const user of [null,{email:"not-admin@example.test"}]){
    const denied=createMessagesHandler({getUserFn:async()=>user,databaseFactory:()=>db});
    assert.equal((await denied(request())).status,401);
  }
  const admin=createMessagesHandler({getUserFn:async()=>({email:"admin@example.test"}),databaseFactory:()=>db,fetchFn:async(_,options)=>{mail.push(JSON.parse(options.body));return Response.json({id:"test-mail"});}});
  assert.equal((await admin(request("https://evil.test"))).status,403);
  assert.equal(db.rows.hmp_client_conversations[0].access_token_hash,tokenHash(token));
  const result=await (await admin(request())).json();
  assert.equal(result.emailed,true);
  assert.equal(mail.length,1);
  assert.equal((await client(clientRequest(token,cookie))).status,401);
  const newToken=result.clientUrl.split("#token=")[1];
  const locked=await client(clientRequest(newToken,cookie));
  assert.equal(locked.status,401);assert.equal((await locked.json()).code,"CLIENT_PIN_SETUP");
  assert.equal(db.rows.hmp_client_messages[0].body,"Keep this message");
});

test("expiration choices persist custom dates; automatic rejects invalid modes and expired renewal sends nothing",async()=>{
  const db=database(),mail=[];
  const h=createMessagesHandler({getUserFn:async()=>({email:"admin@example.test"}),databaseFactory:()=>db,fetchFn:async()=>{mail.push(true);return Response.json({id:"mail"});}});
  const set=(values)=>h(req({action:"set-link-expiration",conversationId,...values}));
  assert.equal((await set({expirationMode:"invalid"})).status,400);
  assert.equal((await set({expirationMode:"custom",expirationDate:"2090-10-02"})).status,200);
  assert.equal(db.rows.hmp_client_conversations[0].expiration_mode,"custom");
  assert.equal(db.rows.hmp_client_conversations[0].token_expires_at,"2090-10-03T03:59:59.999Z");
  assert.equal((await set({expirationMode:"event"})).status,200);
  assert.equal(db.rows.hmp_client_conversations[0].expiration_mode,"event");
  // SQL suite verifies recalculation; this mock checks API validation and no renewal side effects.
  db.rows.hmp_client_conversations[0].token_expires_at="2001-01-01";
  const before=structuredClone(db.rows);
  for (const action of ["create-link","send-link","reset-pin"]) assert.equal((await h(req({action,inquiryId}))).status,409);
  assert.deepEqual(db.rows,before);assert.deepEqual(mail,[]);
});
