import test from "node:test";
import assert from "node:assert/strict";
import {validateDocumentTemplate,templateSnapshot} from "../document-template.mjs";
import {termsHTML} from "../agreement-ui.mjs";
import {editableSnapshot} from "../netlify/functions/_agreement-forms.mts";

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
