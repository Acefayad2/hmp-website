import {agreementRequest,escape} from "../agreement-ui.mjs";
import {agreementEditorHTML,mountAgreementEditors,readAgreementEditor} from "./agreement-text-editor.js";
import {combineDocumentTemplates,validateDocumentTemplate} from "../document-template.mjs";

const endpoint = "/api/hmp-document-templates";
const list = document.querySelector("#document-template-list");
const dialog = document.createElement("dialog");
dialog.className = "agreement-dialog";
dialog.id = "document-creation-dialog";
dialog.setAttribute("aria-labelledby","document-creation-heading");
document.body.append(dialog);
const packetDialog = document.createElement("dialog");
packetDialog.className = "agreement-dialog";
packetDialog.id = "document-packet-dialog";
packetDialog.setAttribute("aria-labelledby","document-packet-heading");
document.body.append(packetDialog);
let templates = [], current = null, busy = false, dirty = false, onUse;
let activeEditor = null;
const empty = () => ({title:"Untitled document",pages:["Document title\n\nWrite your terms here."],pageFormatting:[[]],adminFields:[],clientFields:[]});

function fieldsMarkup(fields, owner) {
  return fields.map(field => `<div class="document-field-row"><label class="agreement-field">Field label<input data-field-label="${escape(field.id)}" data-owner="${owner}" maxlength="120" value="${escape(field.label)}"></label><label class="agreement-field">Field type<select data-field-type="${escape(field.id)}" data-owner="${owner}">${[["text","Short text"],["textarea","Long text"],["email","Email"],["tel","Phone"],["date","Date"],["time","Time"],["number","Number"],["money","Amount"]].map(([type,label]) => `<option value="${type}" ${field.type === type ? "selected" : ""}>${label}</option>`).join("")}</select></label><small>${field.required ? "Required" : "Optional"} · {{${escape(field.id)}}}</small><div class="agreement-actions"><button type="button" class="agreement-button secondary" data-toggle-required="${escape(field.id)}" data-owner="${owner}">${field.required ? "Make optional" : "Make required"}</button><button type="button" class="agreement-button secondary" data-move-field="${escape(field.id)}" data-owner="${owner}">Assign to ${owner === "admin" ? "client" : "HMP"}</button><button type="button" class="agreement-button secondary" data-remove-field="${escape(field.id)}" data-owner="${owner}">Remove</button></div></div>`).join("") || "<p>No fields yet.</p>";
}
function saveEditorState() {
  if (!current) return;
  current.snapshot.title = dialog.querySelector('[name="documentTitle"]').value;
  const pages = [...dialog.querySelectorAll("[data-agreement-editor]")].map(readAgreementEditor);
  current.snapshot.pages = pages.map(page => page.text);
  current.snapshot.pageFormatting = pages.map(page => page.formatting);
}
function render() {
  const value = current.snapshot;
  dialog.innerHTML = `<header><div><p>HMP ADMIN</p><h2 id="document-creation-heading">Word Docs &amp; Templates</h2></div><button class="agreement-button secondary" type="button" id="document-close">Close</button></header>
    <p>Create reusable wording and add fields for HMP or the client. Each client receives a separate agreement copy to complete and sign.</p>
    ${value.sourceFile ? `<p>Imported from ${escape(value.sourceFile)}. Review the wording and fields before saving.</p>` : ""}
    <label class="agreement-field">Template name<input name="documentTitle" maxlength="200" required value="${escape(value.title)}"></label>
    <section class="agreement-panel"><h3>Fill-in fields</h3><p>Add a field, then insert its tag where its value should appear in the document. The signer name and email fields are always included on the client form.</p>
      <h4>HMP fills before sending</h4><div id="document-admin-fields">${fieldsMarkup(value.adminFields,"admin")}</div>
      <h4>Client fills before signing</h4><div id="document-client-fields">${fieldsMarkup(value.clientFields,"client")}</div>
      <div class="agreement-grid"><label class="agreement-field">Field owner<select name="fieldOwner"><option value="admin">HMP</option><option value="client">Client</option></select></label>
      <label class="agreement-field">Field label<input name="fieldLabel" maxlength="120" placeholder="Event date"></label>
      <label class="agreement-field">Field type<select name="fieldType"><option value="text">Short text</option><option value="textarea">Long text</option><option value="email">Email</option><option value="tel">Phone</option><option value="date">Date</option><option value="time">Time</option><option value="number">Number</option><option value="money">Amount</option></select></label>
      <label class="agreement-checkbox"><input name="fieldRequired" type="checkbox"><span>Required before ${value.title ? "sharing or signing" : "continuing"}</span></label></div>
      <button class="agreement-button secondary" type="button" id="document-add-field">Add field</button></section>
    <section class="agreement-panel"><h3>Document wording</h3><p>Select text to format it. Use the field buttons to place a fill-in value at the cursor. You can also type its tag, such as {{docFieldEventDate}}.</p>
      <div id="document-token-buttons">${[{id:"clientName",label:"Signer name"},{id:"email",label:"Client email"},...value.adminFields,...value.clientFields].map(field => `<button class="agreement-button secondary" type="button" data-insert-field="${escape(field.id)}">Insert ${escape(field.label)}</button>`).join(" ")}</div>
      <div id="document-pages">${value.pages.map((_,index) => agreementEditorHTML(index)).join("")}</div>
      <button class="agreement-button secondary" type="button" id="document-add-page">Add section</button>
      <button class="agreement-button secondary" type="button" id="document-remove-page" ${value.pages.length === 1 ? "disabled" : ""}>Remove last section</button></section>
    <div class="agreement-actions"><button class="agreement-button" type="button" id="document-save">Save reusable template</button>${current.id ? '<button class="agreement-button secondary" type="button" id="document-use">Create client agreement</button>' : ""}</div><p class="agreement-status" id="document-status" role="status"></p>`;
  mountAgreementEditors(dialog,value,() => {dirty = true;});
  dialog.querySelectorAll("[data-agreement-editor]").forEach(editor => editor.addEventListener("focus",() => {activeEditor = editor;}));
  dialog.querySelector('[name="documentTitle"]').addEventListener("input",() => {dirty = true;});
  dialog.querySelector("#document-close").onclick = close;
  dialog.querySelector("#document-add-field").onclick = () => {
    const label = dialog.querySelector('[name="fieldLabel"]').value.trim();
    if (!label) {dialog.querySelector("#document-status").textContent="Enter a field label."; return;}
    if (value.adminFields.length + value.clientFields.length >= 30) {dialog.querySelector("#document-status").textContent="This template can have up to 30 fields."; return;}
    saveEditorState();
    const used = new Set([...value.adminFields,...value.clientFields].map(field => field.id));
    let number = 1; while (used.has(`docFieldValue${number}`)) number++;
    value[dialog.querySelector('[name="fieldOwner"]').value === "client" ? "clientFields" : "adminFields"].push({id:`docFieldValue${number}`,label,type:dialog.querySelector('[name="fieldType"]').value,required:dialog.querySelector('[name="fieldRequired"]').checked});
    dirty = true; render();
  };
  dialog.querySelectorAll("[data-remove-field]").forEach(button => button.onclick = () => {
    saveEditorState();
    const key = button.dataset.owner === "client" ? "clientFields" : "adminFields";
    const id = button.dataset.removeField;
    if (value.pages.some(page => page.includes(`{{${id}}}`))) {dialog.querySelector("#document-status").textContent="Remove this field’s tag from the document wording first.";return;}
    value[key] = value[key].filter(field => field.id !== id);
    dirty = true; render();
  });
  dialog.querySelectorAll("[data-field-label], [data-field-type]").forEach(input => input.addEventListener("input",() => {
    const key = input.dataset.owner === "client" ? "clientFields" : "adminFields";
    const field = value[key].find(item => item.id === (input.dataset.fieldLabel || input.dataset.fieldType));
    if (field) {field[input.dataset.fieldLabel ? "label" : "type"] = input.value;dirty = true;}
  }));
  dialog.querySelectorAll("[data-move-field]").forEach(button => button.onclick = () => {
    saveEditorState();
    const from = button.dataset.owner === "client" ? "clientFields" : "adminFields";
    const to = from === "clientFields" ? "adminFields" : "clientFields";
    const field = value[from].find(item => item.id === button.dataset.moveField);
    value[from] = value[from].filter(item => item.id !== button.dataset.moveField);
    value[to].push(field);
    dirty = true; render();
  });
  dialog.querySelectorAll("[data-toggle-required]").forEach(button => button.onclick = () => {
    saveEditorState();
    const key = button.dataset.owner === "client" ? "clientFields" : "adminFields";
    value[key].find(item => item.id === button.dataset.toggleRequired).required = !value[key].find(item => item.id === button.dataset.toggleRequired).required;
    dirty = true; render();
  });
  dialog.querySelector("#document-token-buttons").addEventListener("pointerdown",event => {if (event.target.closest("[data-insert-field]")) event.preventDefault();});
  dialog.querySelectorAll("[data-insert-field]").forEach(button => button.onclick = () => {
    const editor = activeEditor?.isConnected ? activeEditor : dialog.querySelector("[data-agreement-editor]");
    editor.focus(); document.execCommand("insertText",false,`{{${button.dataset.insertField}}}`); dirty = true;
  });
  dialog.querySelector("#document-add-page").onclick = () => {saveEditorState(); value.pages.push("New section\n");value.pageFormatting.push([]);dirty=true;render();};
  dialog.querySelector("#document-remove-page").onclick = () => {saveEditorState();value.pages.pop();value.pageFormatting.pop();dirty=true;render();};
  dialog.querySelector("#document-save").onclick = save;
  dialog.querySelector("#document-use")?.addEventListener("click",() => {if (dirty) {dialog.querySelector("#document-status").textContent="Save this template before creating a client agreement.";return;} onUse(current);dialog.close();});
}
function close() {if (busy || (dirty && !confirm("Discard unsaved document changes?"))) return; dirty=false;dialog.close();}
dialog.addEventListener("cancel",event => {if (busy || (dirty && !confirm("Discard unsaved document changes?"))) event.preventDefault(); else dirty=false;});
async function save() {
  const status = dialog.querySelector("#document-status");
  try {
    saveEditorState();
    const snapshot = validateDocumentTemplate(current.snapshot);
    busy = true; status.textContent="Saving template…";
    const data = await agreementRequest(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...snapshot,id:current.id,updatedAt:current.updatedAt})});
    current = {...data.template,snapshot:data.template.snapshot,updatedAt:data.template.updated_at};
    dirty = false; status.textContent="Template saved. You can now create a client agreement.";
    await loadDocumentTemplates(); render(); dialog.querySelector("#document-status").textContent="Template saved. You can now create a client agreement.";
  } catch(error) {status.textContent=error.message;} finally {busy=false;}
}
export async function loadDocumentTemplates() {
  if (!list) return;
  try {
    const data = await agreementRequest(endpoint);
    templates = data.templates || [];
    list.innerHTML = templates.length ? templates.map(template => `<div class="document-template-item"><strong>${escape(template.title)}</strong><div><button type="button" class="agreement-button secondary" data-edit-template="${escape(template.id)}">Edit template</button><button type="button" class="agreement-button" data-use-template="${escape(template.id)}">Create client agreement</button></div></div>`).join("") : "<p>No reusable documents yet. Create one from scratch above.</p>";
  } catch(error) {list.textContent=`Document templates could not load: ${error.message}`;}
}
function openPacketBuilder() {
  packetDialog.innerHTML = `<header><div><p>HMP ADMIN</p><h2 id="document-packet-heading">Create document packet</h2></div><button class="agreement-button secondary" type="button" id="packet-close">Close</button></header>
    <p>Choose at least two saved templates. The client completes all required fields, initials each page, and signs once at the end. Move templates to set the page order.</p>
    <form id="document-packet-form"><label class="agreement-field">Packet title<input name="packetTitle" maxlength="200" required placeholder="Event agreement packet"></label>
    <div id="document-packet-choices">${templates.map(template => `<div class="document-field-row" data-packet-row="${escape(template.id)}"><label class="agreement-checkbox"><input type="checkbox" value="${escape(template.id)}"><span>${escape(template.title)}</span></label><div class="agreement-actions"><button type="button" class="agreement-button secondary" data-packet-move="up" aria-label="Move ${escape(template.title)} up">↑</button><button type="button" class="agreement-button secondary" data-packet-move="down" aria-label="Move ${escape(template.title)} down">↓</button></div></div>`).join("")}</div>
    <div class="agreement-actions"><button class="agreement-button" type="submit">Open packet in editor</button></div><p id="document-packet-status" class="agreement-status" role="status"></p></form>`;
  packetDialog.querySelector("#packet-close").onclick = () => packetDialog.close();
  packetDialog.querySelectorAll("[data-packet-move]").forEach(button => button.onclick = () => {
    const row = button.closest("[data-packet-row]");
    if (button.dataset.packetMove === "up" && row.previousElementSibling) row.previousElementSibling.before(row);
    if (button.dataset.packetMove === "down" && row.nextElementSibling) row.nextElementSibling.after(row);
  });
  packetDialog.querySelector("#document-packet-form").onsubmit = event => {
    event.preventDefault();
    try {
      const selected = [...packetDialog.querySelectorAll("[data-packet-row]")].filter(row => row.querySelector("input[type=checkbox]").checked)
        .map(row => templates.find(template => template.id === row.dataset.packetRow)?.snapshot);
      const snapshot = combineDocumentTemplates(selected,packetDialog.querySelector('[name="packetTitle"]').value);
      packetDialog.close();current={snapshot};dirty=true;render();dialog.showModal();
      dialog.querySelector("#document-status").textContent="Packet ready to review. Save it as a reusable template before creating a client agreement.";
    } catch(error) {packetDialog.querySelector("#document-packet-status").textContent=error.message;}
  };
  packetDialog.showModal();
}
export function mountDocumentCreationCenter(use) {
  onUse = use;
  document.querySelector("#create-document-template-button")?.addEventListener("click",() => {current={snapshot:empty()};dirty=false;render();dialog.showModal();});
  document.querySelector("#create-document-packet-button")?.addEventListener("click",async () => {if (!templates.length) await loadDocumentTemplates();openPacketBuilder();});
  const importButton = document.querySelector("#import-word-template-button");
  const importFile = document.querySelector("#import-word-template-file");
  const importStatus = document.querySelector("#document-import-status");
  importButton?.addEventListener("click",() => importFile.click());
  importFile?.addEventListener("change",async () => {
    const file = importFile.files?.[0];
    if (!file) return;
    importFile.value = "";
    if (!/\.docx$/i.test(file.name) || file.size > 4_000_000) {importStatus.textContent="Choose a .docx Word document under 4 MB.";return;}
    importButton.disabled = true;importStatus.textContent="Importing Word template…";
    try {
      const form = new FormData();form.set("file",file);
      const {snapshot} = await agreementRequest("/api/hmp-import-word-template",{method:"POST",body:form});
      current={snapshot};dirty=true;render();dialog.showModal();
      dialog.querySelector("#document-status").textContent="Word document imported. Review the wording and field assignments, then save the reusable template.";
      importStatus.textContent="Word document imported into the editor.";
    } catch(error) {importStatus.textContent=error.message;}
    finally {importButton.disabled=false;}
  });
  list?.addEventListener("click",event => {
    const button = event.target.closest("[data-edit-template], [data-use-template]");
    if (!button) return;
    const template = templates.find(item => item.id === (button.dataset.editTemplate || button.dataset.useTemplate));
    if (!template) return;
    if (button.dataset.useTemplate) return onUse(template);
    current={id:template.id,updatedAt:template.updated_at,snapshot:structuredClone(template.snapshot)};dirty=false;render();dialog.showModal();
  });
}
