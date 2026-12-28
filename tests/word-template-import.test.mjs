import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {importWordTemplate,wordHtmlToDocument} from "../word-template-import.mjs";
import {templateSnapshot} from "../document-template.mjs";
import {termsHTML} from "../agreement-ui.mjs";

const fixture = new URL("./fixtures/word-template-import.docx",import.meta.url);

test("Word templates import editable text, basic formatting, and assignable fields",async () => {
  const imported = await importWordTemplate(await readFile(fixture),"HMP event agreement.docx");
  assert.equal(imported.title,"HMP event agreement");
  assert.match(imported.pages[0],/HMP provides \{\{docFieldValue1\}\} for \{\{clientName\}\}/);
  assert.equal(imported.adminFields[0].label,"Service");
  assert.ok(imported.pageFormatting[0].some(run => run.bold));
  assert.ok(imported.pageFormatting[0].some(run => run.list === "bullet"));
  assert.match(termsHTML(templateSnapshot(imported,"11111111-1111-4111-8111-111111111111"),{docFieldValue1:"Guest seating"},{}),/Guest seating/);
});

test("Word import rejects invalid files and never retains executable markup",async () => {
  await assert.rejects(importWordTemplate(Buffer.from("not a Word file"),"fake.docx"),/valid .docx/);
  await assert.rejects(importWordTemplate(Buffer.from("PK"),"fake.pdf"),/Choose a .docx/);
  const converted = wordHtmlToDocument('<p>Safe <strong>terms</strong><script>alert(1)</script><a href="javascript:alert(2)">link</a></p>');
  assert.equal(converted.text,"Safe termslink");
  assert.ok(!JSON.stringify(converted).includes("javascript:"));
});
