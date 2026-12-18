import {test,expect} from "@playwright/test";
test.skip(!process.env.HMP_TEST_SOURCE,"This isolated editor test imports source modules; run with HMP_TEST_SOURCE=1.");

test("Admin creates a reusable document and starts a client agreement",async({page})=>{
  const templates=[];
  await page.route("**/api/hmp-document-templates",async route=>{
    if (route.request().method()==="GET") return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({templates})});
    const body=route.request().postDataJSON();
    const saved={id:"11111111-1111-4111-8111-111111111111",title:body.title,snapshot:body,updated_at:"2026-12-18T12:00:00Z"};
    templates.splice(0,templates.length,saved);
    return route.fulfill({status:201,contentType:"application/json",body:JSON.stringify({template:saved})});
  });
  await page.goto("/agreement.html");
  await page.setContent('<button id="create-document-template-button">Create document template</button><div id="document-template-list"></div>');
  await page.evaluate(async()=>{const module=await import("/src/document-creation-center.js");module.mountDocumentCreationCenter(template=>{window.selectedTemplate=template;});await module.loadDocumentTemplates();});
  await page.getByRole("button",{name:"Create document template"}).click();
  const dialog=page.locator("#document-creation-dialog");
  await expect(dialog).toBeVisible();
  await dialog.locator('[name="documentTitle"]').fill("Event design agreement");
  await dialog.locator('[name="fieldLabel"]').fill("Service description");
  await dialog.getByRole("button",{name:"Add field"}).click();
  await dialog.locator('[data-agreement-editor="0"]').fill("HMP provides {{docFieldValue1}}.");
  await dialog.getByRole("button",{name:"Save reusable template"}).click();
  await expect(dialog.getByRole("button",{name:"Create client agreement"})).toBeVisible();
  await dialog.getByRole("button",{name:"Create client agreement"}).click();
  expect(await page.evaluate(()=>window.selectedTemplate.snapshot.adminFields[0].label)).toBe("Service description");
});
