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

test("Admin imports a Word template and assigns its field to the client",async({page})=>{
  const templates=[];
  await page.route("**/api/hmp-import-word-template",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({snapshot:{
    title:"Imported agreement",pages:["HMP provides {{docFieldValue1}}."],pageFormatting:[[]],
    adminFields:[{id:"docFieldValue1",label:"Service",type:"text",required:false}],clientFields:[],sourceFile:"agreement.docx",
  }})}));
  await page.route("**/api/hmp-document-templates",async route=>{
    if (route.request().method()==="GET") return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({templates})});
    const body=route.request().postDataJSON();
    const saved={id:"11111111-1111-4111-8111-111111111111",title:body.title,snapshot:body,updated_at:"2026-12-18T12:00:00Z"};
    templates.splice(0,templates.length,saved);
    return route.fulfill({status:201,contentType:"application/json",body:JSON.stringify({template:saved})});
  });
  await page.goto("/agreement.html");
  await page.setContent('<button id="create-document-template-button">Create document template</button><button id="import-word-template-button">Import Word template</button><input id="import-word-template-file" type="file"><p id="document-import-status"></p><div id="document-template-list"></div>');
  await page.evaluate(async()=>{const module=await import("/src/document-creation-center.js");module.mountDocumentCreationCenter(template=>{window.selectedTemplate=template;});await module.loadDocumentTemplates();});
  await page.locator("#import-word-template-file").setInputFiles("tests/fixtures/word-template-import.docx");
  const dialog=page.locator("#document-creation-dialog");
  await expect(dialog).toBeVisible();
  await dialog.locator('[data-field-label="docFieldValue1"]').fill("Event service");
  await dialog.locator('[data-field-type="docFieldValue1"]').selectOption("textarea");
  await dialog.getByRole("button",{name:"Assign to client"}).click();
  await dialog.getByRole("button",{name:"Make required"}).click();
  await dialog.getByRole("button",{name:"Save reusable template"}).click();
  await expect(dialog.getByRole("button",{name:"Create client agreement"})).toBeVisible();
  await dialog.getByRole("button",{name:"Create client agreement"}).click();
  expect(await page.evaluate(()=>window.selectedTemplate.snapshot.clientFields[0])).toMatchObject({label:"Event service",type:"textarea",required:true});
});

test("client initials on each Word template page are included in the signing form",async({page})=>{
  await page.goto("/agreement.html");
  await page.setContent('<div id="terms"></div><form id="client-agreement-form"></form>');
  await page.evaluate(async()=>{
    const {termsHTML}=await import("/agreement-ui.mjs");
    const snapshot={pages:["First page","Second page"],pageFormatting:[[],[]],requiresPageInitials:true,
      clientFields:[{id:"docFieldPageInitial1",label:"Page 1 initials",type:"text",required:true},{id:"docFieldPageInitial2",label:"Page 2 initials",type:"text",required:true}]};
    document.querySelector("#terms").innerHTML=termsHTML(snapshot,{}, {}, {initialsFormId:"client-agreement-form"});
  });
  await page.getByRole("textbox",{name:"Page 1 initials"}).fill("AK");
  await page.getByRole("textbox",{name:"Page 2 initials"}).fill("AK");
  expect(await page.evaluate(()=>Object.fromEntries(new FormData(document.querySelector("#client-agreement-form"))))).toEqual({docFieldPageInitial1:"AK",docFieldPageInitial2:"AK"});
});

test("Admin combines saved documents into one packet",async({page})=>{
  const templates=[1,2].map(number=>({id:`00000000-0000-4000-8000-00000000000${number}`,title:`Form ${number}`,snapshot:{
    title:`Form ${number}`,pages:[`Form ${number}: {{docFieldValue1}}`],pageFormatting:[[]],
    adminFields:[{id:"docFieldValue1",label:`HMP detail ${number}`,type:"text",required:true}],clientFields:[],
  },updated_at:"2026-12-18T12:00:00Z"}));
  await page.route("**/api/hmp-document-templates",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({templates})}));
  await page.goto("/agreement.html");
  await page.setContent('<button id="create-document-template-button">Create document template</button><button id="create-document-packet-button">Create document packet</button><div id="document-template-list"></div>');
  await page.evaluate(async()=>{const module=await import("/src/document-creation-center.js");module.mountDocumentCreationCenter(()=>{});await module.loadDocumentTemplates();});
  await page.getByRole("button",{name:"Create document packet"}).click();
  const packet=page.locator("#document-packet-dialog");
  await packet.getByRole("checkbox",{name:"Form 1"}).check();
  await packet.getByRole("checkbox",{name:"Form 2"}).check();
  await packet.locator('[name="packetTitle"]').fill("Combined event packet");
  await packet.getByRole("button",{name:"Move Form 2 up"}).click();
  await packet.getByRole("button",{name:"Open packet in editor"}).click();
  const editor=page.locator("#document-creation-dialog");
  await expect(editor).toBeVisible();
  await expect(editor.locator("[data-agreement-editor]")).toHaveCount(2);
  expect(await editor.locator('[data-agreement-editor="0"]').innerText()).toContain("Form 2");
  await expect(editor.locator("[data-field-label]")).toHaveCount(2);
});
