import test from "node:test";
import assert from "node:assert/strict";
import {combineDocumentTemplates,validateDocumentTemplate,templateSnapshot} from "../document-template.mjs";
import {termsHTML} from "../agreement-ui.mjs";
import {editableSnapshot} from "../netlify/functions/_agreement-forms.mts";
import {validateAnswers} from "../agreement-schema.mjs";

const input = () => ({title:"Custom event agreement",pages:["HMP will serve {{docFieldValue1}} on {{docFieldValue2}}."],pageFormatting:[[]],
  adminFields:[{id:"docFieldValue1",label:"Service",type:"text",required:true}],
  clientFields:[{id:"docFieldValue2",label:"Event date",type:"date",required:true}]});

test("document templates retain separately assigned HMP and client fields through an agreement draft",() => {
  const template = validateDocumentTemplate(input());
  const snapshot = editableSnapshot(templateSnapshot(template,"11111111-1111-4111-8111-111111111111"),{title:template.title,pages:template.pages,pageFormatting:template.pageFormatting});
  assert.equal(snapshot.adminFields[0].label,"Service");
  assert.equal(snapshot.clientFields[2].label,"Event date");
  assert.match(termsHTML(snapshot,{docFieldValue1:"Guest seating"},{docFieldValue2:"2027-01-02"}),/Guest seating on 2027-01-02/);
  assert.match(termsHTML(snapshot,{docFieldValue1:"Guest seating"},{}),/\[Event date\]/);
});

test("document templates reject unknown fields, duplicate IDs, unsafe types and unbounded text",() => {
  assert.throws(() => validateDocumentTemplate({...input(),pages:["{{missing}}"]}),/Unknown document field/);
  assert.throws(() => validateDocumentTemplate({...input(),clientFields:[{...input().clientFields[0],id:"docFieldValue1"}]}),/unique/);
  assert.throws(() => validateDocumentTemplate({...input(),adminFields:[{...input().adminFields[0],type:"file"}]}),/Invalid document field/);
  assert.throws(() => validateDocumentTemplate({...input(),pages:["a".repeat(15001)]}),/sections/);
});

test("each template page requires initials and keeps them on the signed copy",() => {
  const template = templateSnapshot({...input(),pages:["First page", "Second page"],pageFormatting:[[],[]]},"11111111-1111-4111-8111-111111111111");
  assert.deepEqual(template.clientFields.slice(-2).map(field => [field.id,field.required]),[["docFieldPageInitial1",true],["docFieldPageInitial2",true]]);
  const signing = termsHTML(template,{}, {}, {initialsFormId:"client-agreement-form"});
  assert.match(signing,/name="docFieldPageInitial1" form="client-agreement-form"/);
  assert.match(signing,/name="docFieldPageInitial2" form="client-agreement-form"/);
  assert.throws(()=>validateAnswers(template.clientFields,{clientName:"Test Client",email:"test@example.com",docFieldValue2:"2027-01-02"}),/Page 1 initials is required/);
  const signed = termsHTML(template,{}, {docFieldPageInitial1:"TC",docFieldPageInitial2:"TC"});
  assert.match(signed,/Page 1 initials: <strong>TC<\/strong>/);
  assert.match(signed,/Page 2 initials: <strong>TC<\/strong>/);
});

test("a packet combines saved templates without mixing fields or signatures",() => {
  const first = input();
  const second = {...input(),title:"Second form",pages:["Second form: {{docFieldValue1}}"],pageFormatting:[[]],clientFields:[]};
  const packet = combineDocumentTemplates([first,second],"Event packet");
  assert.equal(packet.pages.length,2);
  assert.equal(new Set([...packet.adminFields,...packet.clientFields].map(field => field.id)).size,3);
  assert.notEqual(packet.adminFields[0].id,packet.adminFields[1].id);
  const snapshot = templateSnapshot(packet,"11111111-1111-4111-8111-111111111111");
  assert.equal(snapshot.clientFields.filter(field => field.id.startsWith("docFieldPageInitial")).length,2);
  assert.match(termsHTML(snapshot,{[packet.adminFields[0].id]:"Seating",[packet.adminFields[1].id]:"Lighting"},{}),/Seating/);
  assert.match(termsHTML(snapshot,{[packet.adminFields[0].id]:"Seating",[packet.adminFields[1].id]:"Lighting"},{}),/Lighting/);
  assert.throws(()=>combineDocumentTemplates([first],"Event packet"),/at least two/);
});
