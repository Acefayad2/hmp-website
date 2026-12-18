import { agreementDraftFields, agreementTemplates, newAgreementSnapshot, moneyTablePaymentAmounts, validateAnswers, agreementTextIssues, validationError } from "../agreement-schema.mjs";
import terms from "../data/agreement-terms.json";
import { agreementRequest, answersHTML, completionHTML, escape, fieldsHTML, printAgreement, termsHTML, nativeFormIssues, showFormIssues } from "../agreement-ui.mjs";
import { agreementEditorHTML, mountAgreementEditors, readAgreementEditor } from "./agreement-text-editor.js";
import {mountDocumentVersions} from "./document-versions.js";
import {chooseDocumentSharing, copySharedLink, createInteractionGuard} from "./document-sharing.js";
import {updateAgreementList} from "./agreement-list.js";
import {applyClientProfile, mountClientProfilePicker} from "./client-profile-picker.js";
import {templateSnapshot} from "../document-template.mjs";
import {mountDocumentCreationCenter, loadDocumentTemplates} from "./document-creation-center.js";
export {loadDocumentTemplates};

const $ = selector => document.querySelector(selector);
const endpoint = "/api/hmp-agreement-forms";
let active = null, busy = false, dirty = false, link = "";
const sharingInteraction = createInteractionGuard();
const extraField = field => /^extra[1-8]$/.test(field.id);
function extraFieldsHTML(fields, answers) {
  return fields.map(field => `<div class="agreement-panel" data-extra-field><label class="agreement-field">Box title<input name="extraLabel${field.id}" maxlength="120" required value="${escape(field.label)}"></label><label class="agreement-field">Details<textarea name="${field.id}" rows="3" maxlength="5000">${escape(answers[field.id] || "")}</textarea></label><button class="agreement-button secondary" type="button" data-remove-extra>Remove box</button></div>`).join("");
}
function currentExtraFields() {
  return [...document.querySelectorAll("#agreement-extra-fields [data-extra-field]")].map(row => ({id:row.querySelector('textarea').name, label:row.querySelector('[name^="extraLabel"]').value.trim(), type:"textarea", required:false, hideEmpty:true}));
}
const dialog = document.createElement("dialog");
dialog.className = "agreement-dialog"; dialog.id = "agreement-editor";
dialog.setAttribute("aria-labelledby", "agreement-editor-title");
document.body.append(dialog);
dialog.addEventListener("cancel", event => {
  if (busy || (dirty && !confirm("Discard unsaved changes to this form?"))) event.preventDefault();
});
window.addEventListener("beforeunload", event => { if (dirty) {event.preventDefault(); event.returnValue = "";} });

const templateList = $("#agreement-template-list");
templateList.innerHTML = agreementTemplates.filter(template => !["money-bank-verification", "custom-agreement", "general-agreement"].includes(template.id)).map(template => `<button class="agreement-template" type="button" data-template="${template.id}"><strong>${escape(template.title)}</strong><span>Prepare agreement →</span></button>`).join("");
templateList.addEventListener("click", event => {
  const button = event.target.closest("[data-template]");
  if (!button) return;
  const template = agreementTemplates.find(item => item.id === button.dataset.template);
  startTemplate(template);
});
function startTemplate(template) {
  active = {snapshot:newAgreementSnapshot(template,terms[template.id]), status:"Draft", adminAnswers:{}, clientName:"", clientEmail:"", inquiryId:""};
  link = ""; dirty = false; renderEditor(); dialog.showModal();
}
function startSavedDocument(template) {
  const base = agreementTemplates.find(item => item.id === "general-agreement");
  active = {snapshot:{...newAgreementSnapshot(base,terms[base.id]),...templateSnapshot(template.snapshot,template.id)},documentTemplateId:template.id,documentTemplateUpdatedAt:template.updated_at,
    status:"Draft",adminAnswers:{},clientName:"",clientEmail:"",inquiryId:""};
  link = ""; dirty = false; renderEditor(); dialog.showModal();
}
mountDocumentCreationCenter(startSavedDocument);
$("#create-service-agreement-button").addEventListener("click", () => startTemplate(agreementTemplates.find(item => item.id === "custom-agreement")));
$("#create-general-agreement-button").addEventListener("click", () => startTemplate(agreementTemplates.find(item => item.id === "general-agreement")));
$("#create-bank-verification").addEventListener("click", () => startTemplate(agreementTemplates.find(item => item.id === "money-bank-verification")));

export async function loadAgreementForms() {
  updateAgreementList("agreements", {loading:true, error:""});
  try {
    const data = await agreementRequest(endpoint);
    updateAgreementList("agreements", {rows:data.agreements || [], loading:false});
    void loadDocumentTemplates();
  } catch (error) {
    updateAgreementList("agreements", {loading:false, error:`Template agreements could not be refreshed: ${error.message} Use Refresh to try again.`});
  }
}
export async function loadBankVerificationForms() {
  const message = $("#bank-verification-message");
  try {
    const data = await agreementRequest(endpoint);
    const rows = data.agreements.filter(row => row.template_id === "money-bank-verification");
    $("#bank-verification-list").innerHTML = rows.map(row => `<button class="agreement-row" type="button" data-bank-verification-id="${escape(row.id)}"><span><strong>${escape(row.client_name)}</strong><small>${escape(row.document_title || "Money Bank Verification")}</small></span><span>${escape(row.status)}</span></button>`).join("");
    message.textContent = rows.length ? "Open a record to continue on-site or print a completed copy." : "No on-site verification records yet.";
    message.classList.add("neutral");
  } catch (error) {message.classList.remove("neutral"); message.textContent = error.message;}
}
$("#bank-verification-list").addEventListener("click", event => {
  const button = event.target.closest("[data-bank-verification-id]");
  if (button) openAgreementDraft(button.dataset.bankVerificationId, "#bank-verification-message");
});
export async function openAgreementDraft(id, messageSelector = "#agreement-list-message") {
  if (!id || busy) return;
  try {
    const data = await agreementRequest(`${endpoint}?id=${encodeURIComponent(id)}`);
    active = data.agreement; link = data.link || ""; dirty = false;
    renderEditor(); dialog.showModal(); return true;
  } catch(error) { const message = $(messageSelector); message.classList.remove("neutral"); message.textContent = error.message; return false; }
}
$("#contract-list").addEventListener("click", event => {
  const button = event.target.closest("[data-agreement-id]");
  if (button) openAgreementDraft(button.dataset.agreementId);
});
function renderEditor() {
  const draft = active.status === "Draft";
  dialog.innerHTML = `<header><div><p>CLIENT FORM · ${escape(active.status)}</p><h2 id="agreement-editor-title">${escape(active.snapshot.title)}</h2></div><button class="agreement-button secondary" type="button" id="agreement-close">Close</button></header>
    <form id="agreement-admin-form"><p>Prepare the service details, then send a private form for the client to complete and sign. Sent forms are locked; use Create revision to change terms while preserving the original.</p>
    ${draft ? `<div class="agreement-grid"><label class="agreement-field">Document title<input name="documentTitle" required maxlength="200" value="${escape(active.snapshot.title)}"></label><label class="agreement-field">Client name<input name="clientName" required maxlength="200" value="${escape(active.clientName)}"></label><label class="agreement-field">Client email<input name="clientEmail" type="email" required maxlength="320" value="${escape(active.clientEmail)}"></label></div><label class="agreement-checkbox"><input name="clientEntersSignerName" type="checkbox" ${active.snapshot.clientEntersSignerName ? "checked" : ""}><span>Let the client enter their own signer name. The name field in their form will start blank; their signature is always entered by them.</span></label>${active.snapshot.adminFields.some(field => !extraField(field)) ? `<h3>${["custom-agreement", "general-agreement"].includes(active.snapshot.id) ? "Saved agreement details" : "HMP service details"}</h3><p>All starred fields must be completed before sending. You can save an incomplete draft.</p>` : ""}<div id="agreement-admin-fields" class="agreement-grid">${fieldsHTML(agreementDraftFields(active.snapshot, active.adminAnswers).filter(field => !extraField(field)), active.adminAnswers, "admin-answer", false)}</div><section class="agreement-panel"><h3>Additional detail boxes</h3><p>HMP fills these out before sharing. Give each box a title; empty details stay off the client copy.</p><div id="agreement-extra-fields">${extraFieldsHTML(active.snapshot.adminFields.filter(extraField), active.adminAnswers)}</div><button class="agreement-button secondary" type="button" id="agreement-add-extra">Add box</button></section>` : `<p>For ${escape(active.clientName)} · ${escape(active.clientEmail)}</p>${answersHTML(active.snapshot.adminFields, active.adminAnswers,active.snapshot.answerFormatting)}`}
    ${draft && active.snapshot.id !== "money-bank-verification" ? `<details class="agreement-panel" ${["custom-agreement", "general-agreement"].includes(active.snapshot.id) ? "open" : ""}><summary>Edit agreement wording</summary><p>Changes here affect this draft only. Select text to format it; the toolbar appears while editing. Keep field placeholders such as {{serviceHours}} intact. Sent and signed copies remain unchanged.</p><div id="agreement-editor-pages">${active.snapshot.pages.map((page, i) => agreementEditorHTML(i)).join("")}</div><button class="agreement-button secondary" type="button" id="agreement-add-section">Add titled section</button><button class="agreement-button secondary" type="button" id="agreement-remove-section">Remove last added section</button></details>` : ""}
    ${active.snapshot.id !== "money-bank-verification" ? `<details class="agreement-panel"><summary>Review full agreement text</summary><p>Client answers and HMP service details supply the matching blanks in this agreement. The event date supplied by the client fills event-date placeholders.</p><div id="agreement-live-preview">${termsHTML(active.snapshot)}</div></details>` : ""}
    ${active.status === "Completed" ? completionHTML(active) : ""}
    ${draft && !["client-only", "on-site-three-signatures"].includes(active.snapshot.signatureMode) ? `<label class="agreement-checkbox"><input id="agreement-hmp-consent" type="checkbox"><span>I authorize my typed name as my electronic signature for HMP on this agreement when I send it.</span></label>` : ""}
    <div class="agreement-actions">${draft ? `<button class="agreement-button secondary" type="submit">Save draft</button><button class="agreement-button secondary" type="button" id="agreement-share">${active.snapshot.signatureMode === "on-site-three-signatures" ? "Open on-site signing link" : "Create private link"}</button>${active.snapshot.signatureMode === "on-site-three-signatures" ? "" : '<button class="agreement-button" type="button" id="agreement-send">Send client form</button>'}` : ""}${active.status === "Sent" && active.snapshot.signatureMode !== "on-site-three-signatures" ? '<button class="agreement-button" type="button" id="agreement-send">Retry email delivery</button>' : ""}${["Sent", "Completed"].includes(active.status) ? '<button class="agreement-button secondary" type="button" id="agreement-copy">Copy private link</button>' : ""}${link && active.snapshot.signatureMode === "on-site-three-signatures" ? `<a class="agreement-button" href="${escape(link)}" target="_blank" rel="noopener noreferrer">Open signing page on this device</a>` : ""}<button class="agreement-button secondary" type="button" id="agreement-print-button">Print / PDF</button>${active.id && ["Draft", "Sent"].includes(active.status) ? '<button class="agreement-button secondary" type="button" id="agreement-void">Void form</button>' : ""}</div><p class="agreement-status" id="agreement-editor-status" role="status"></p></form>`;
  $("#agreement-close").onclick = () => { if (!busy && (!dirty || confirm("Discard unsaved changes to this form?"))) {dirty = false; dialog.close();} };
  const form = $("#agreement-admin-form");
  if (draft) mountClientProfilePicker(form, {
    selectedInquiryId: active.inquiryId || "",
    onSelect: profile => {
      if (!profile) { active.inquiryId = ""; return; }
      active.inquiryId = profile.inquiryId;
      applyClientProfile(form, profile, {
        clientName: '[name="clientName"]', clientEmail: '[name="clientEmail"]',
        serviceStartTime: '[name="serviceStartTime"]', serviceEndTime: '[name="serviceEndTime"]',
        services: '[name="selectedService"]', eventName: '[name="eventName"]',
      });
      dirty = true;
    },
  });
  const approval = active.snapshot.clientFields.find(field => field.id === "customizationApproval");
  if (draft && approval) {
    const panel = document.createElement("section");
    panel.className = "agreement-panel";
    panel.innerHTML = `<h3>Client approval choices</h3><p>The client selects one choice before signing. Edit the wording below if needed.</p>${[["label", "Heading", approval.label], ["approve", "Approve choice", approval.options[0]], ["decline", "Decline choice", approval.options[1]]].map(([key,label,value]) => `<label class="agreement-field">${label}<input name="approval-${key}" maxlength="500" required value="${escape(value)}"></label>`).join("")}<fieldset disabled><legend>Client preview — choose one</legend>${fieldsHTML([approval], {}, "approval-preview")}</fieldset>`;
    $("#agreement-admin-fields").after(panel);
  }
  mountDocumentVersions(dialog,{kind:"form",id:active.id,status:active.status,beforeSwitch:()=>!busy&&(!dirty||confirm("Discard unsaved changes before switching versions?")),open:async(id)=>{dirty=false;await openAgreementDraft(id);await loadAgreementForms();}});
  if(active.legacyRevisionText&&draft&&active.snapshot.id!=="money-bank-verification"){
    const warning=document.createElement("p");warning.className="agreement-status";
    warning.textContent="This older original contains fixed wording. Review and update every amount, date and payment term under Edit agreement wording; changing the service-detail fields alone does not replace fixed text.";
    form.prepend(warning);
  }
  form.noValidate = true;
  const expired = active.status === "Sent" && Date.parse(active.expiresAt) <= Date.now();
  form.insertAdjacentHTML("afterbegin", `<p>${active.expiresAt ? `Private link ${Date.parse(active.expiresAt) <= Date.now() ? "expired" : "expires"}: ${escape(new Date(active.expiresAt).toLocaleString())}.` : "Choose a calendar expiration date when sharing (any future date)."}</p>`);
  if (expired) {
    $("#agreement-send")?.remove();
    $("#agreement-copy")?.remove();
    const onSite = active.snapshot.signatureMode === "on-site-three-signatures";
    form.querySelector(".agreement-actions").insertAdjacentHTML("afterbegin", `<button class="agreement-button" type="button" id="agreement-renew">${onSite ? "Renew link (7 days)" : "Renew &amp; resend (7 days)"}</button>`);
    $("#agreement-renew").onclick = () => {
      if (!busy && confirm(`Create a new 7-day link? The expired link will remain disabled. ${onSite ? "No email will be sent." : `The new link will be emailed to ${active.clientEmail}.`} The form details will not change.`)) perform(onSite ? "renew" : "resend");
    };
  }
  const refreshPaymentAmounts = () => {
    const amounts = moneyTablePaymentAmounts(form.elements.serviceFee?.value, form.elements.retainerPercent?.value);
    for (const field of active.snapshot.adminFields.filter(field => field.calculated === "money-table-payment")) form.elements[field.id].value = amounts[field.id];
  };
  if (draft) refreshPaymentAmounts();
  form.oninput = event => {
    dirty = true;
    if (["serviceFee","retainerPercent"].includes(event.target.name)) refreshPaymentAmounts();
    if (approval && event.target.name?.startsWith("approval-")) {
      const preview = form.querySelector("fieldset[disabled]");
      const updated = {...approval, label:form.elements["approval-label"].value, options:[form.elements["approval-approve"].value,form.elements["approval-decline"].value]};
      preview.innerHTML = `<legend>Client preview — choose one</legend>${fieldsHTML([updated], {}, "approval-preview")}`;
    }
  };
  const refreshAgreementPreview = () => {
    dirty = true;
    const pages = [...form.querySelectorAll("[data-agreement-editor]")].map(readAgreementEditor);
    const preview = form.querySelector("#agreement-live-preview");
    if (preview) preview.innerHTML = termsHTML({pages:pages.map(page=>page.text),pageFormatting:pages.map(page=>page.formatting)});
  };
  if (draft) {
    const extra = form.querySelector("#agreement-extra-fields");
    const addExtra = form.querySelector("#agreement-add-extra");
    const updateExtraButton = () => { addExtra.disabled = extra.children.length >= 8; };
    addExtra.addEventListener("click", () => {
      const used = new Set(currentExtraFields().map(field => field.id));
      const id = Array.from({length:8}, (_, i) => `extra${i + 1}`).find(value => !used.has(value));
      if (!id) return;
      extra.insertAdjacentHTML("beforeend", extraFieldsHTML([{id,label:""}], {}));
      mountRichFields({[id]:`[name="${id}"]`},{},form);
      updateExtraButton(); dirty = true;
      extra.lastElementChild.querySelector("input").focus();
    });
    extra.addEventListener("click", event => {
      if (!event.target.closest("[data-remove-extra]")) return;
      event.target.closest("[data-extra-field]").remove(); updateExtraButton(); dirty = true;
    });
    updateExtraButton();
    mountAgreementEditors(form,active.snapshot,refreshAgreementPreview);
    const pages = form.querySelector("#agreement-editor-pages");
    const baseCount = terms[active.snapshot.id]?.pages.length ?? active.snapshot.pages.length;
    const updateSectionButtons = () => {
      if (form.querySelector("#agreement-add-section")) form.querySelector("#agreement-add-section").disabled = pages.children.length >= baseCount + 8;
      if (form.querySelector("#agreement-remove-section")) form.querySelector("#agreement-remove-section").disabled = pages.children.length <= baseCount;
    };
    form.querySelector("#agreement-add-section")?.addEventListener("click", () => {
      const index = pages.children.length;
      const wrapper = document.createElement("div");
      wrapper.innerHTML = agreementEditorHTML(index);
      const section = wrapper.firstElementChild;
      pages.append(section);
      mountAgreementEditors(section,{pages:Array(index).fill("").concat("Section heading\n\n"),pageFormatting:[]},refreshAgreementPreview);
      updateSectionButtons(); refreshAgreementPreview();
      section.querySelector("[data-agreement-editor]").focus();
    });
    form.querySelector("#agreement-remove-section")?.addEventListener("click", () => {
      if (pages.children.length > baseCount && confirm("Remove the last added section from this draft?")) {
        pages.lastElementChild.remove(); updateSectionButtons(); refreshAgreementPreview();
      }
    });
    updateSectionButtons();
  }
  form.onsubmit = event => {event.preventDefault(); if (!busy) perform("save");};
  if(draft) mountRichFields(answerFields(),active.snapshot.answerFormatting,form);
  $("#agreement-send")?.addEventListener("click", () => { if (!busy && form.reportValidity()) perform("send"); });
  $("#agreement-share")?.addEventListener("click", () => { if (!busy && form.reportValidity()) perform("share"); });
  $("#agreement-void")?.addEventListener("click", () => { if (!busy && confirm("Void this form? Its private link will stop working. Existing signed forms are never deleted.")) perform("void"); });
  $("#agreement-print-button").onclick = () => {
    if (!draft) return printAgreement(active);
    try {
      const values = formValues();
      const clientFields = active.snapshot.clientFields.map(field => field.id === "customizationApproval" && values.approvalWording ? {...field, label:values.approvalWording.label, options:[values.approvalWording.approve,values.approvalWording.decline]} : field);
      printAgreement({...active, ...values, snapshot:{...active.snapshot, title:values.title, pages:values.pages, pageFormatting:values.pageFormatting, answerFormatting:values.answerFormatting, clientFields}});
    } catch(error) { $("#agreement-editor-status").textContent = error.message; }
  };
  $("#agreement-copy")?.addEventListener("click", async () => {
    try {await navigator.clipboard.writeText(link); $("#agreement-editor-status").textContent = "Private link copied. Share it only with this client.";}
    catch {$("#agreement-editor-status").textContent = "Copying was blocked by your browser. Please use the emailed link.";}
  });
  for (const id of ["agreement-send","agreement-share","agreement-copy","agreement-renew"]) $(`#${id}`)?.remove();
  if (active.status !== "Void") {
    const actions = form.querySelector(".agreement-actions");
    for (const copy of [false,true]) {
      if (!copy && active.snapshot.signatureMode === "on-site-three-signatures") continue;
      const button = document.createElement("button"); button.type="button"; button.className="agreement-button secondary";
      button.textContent=copy ? "Copy Private Link" : "Send to Client Portal";
      button.onclick=()=>copy && link && Date.parse(active.expiresAt) > Date.now()
        ? copySharedLink(link,$("#agreement-editor-status"))
        : shareAgreement(copy); actions.prepend(button);
    }
  }
}
async function shareAgreement(copy) {
  if (busy || !sharingInteraction.begin()) return;
  let preparedCopy = null;
  try {
    const editor = $("#agreement-admin-form");
    const email = active.status === "Draft" ? editor.elements.clientEmail.value : active.clientEmail;
    const name = active.status === "Draft" ? editor.elements.clientName.value : active.clientName;
    const choice = await chooseDocumentSharing({copy,choosePortal:!copy,clientName:name,clientEmail:email,service:active.snapshot.title,expiresAt:active.expiresAt,deferClipboardCopy:copy});
    if (!choice) return;
    const selected = copy ? choice : {sharing:choice,preparedCopy:null};
    const sharing = selected.sharing; preparedCopy = selected.preparedCopy;
    await perform(active.status === "Draft" ? "share" : "access",sharing);
    if (!link) { await preparedCopy?.cancel(); return; }
    if (!copy) await agreementRequest("/api/hmp-messages",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"share-form",formId:active.id,conversationId:sharing.conversationId})});
    $("#agreement-editor-status").textContent="Form shared in the selected client portal. No email was sent.";
    if (copy) await copySharedLink(link,$("#agreement-editor-status"),{preparedCopy});
  } catch(error) { await preparedCopy?.cancel(); $("#agreement-editor-status").textContent=error.message; }
  finally { sharingInteraction.end(); }
}
function formValues() {
  const values = Object.fromEntries(new FormData($("#agreement-admin-form")));
  const extraFields = currentExtraFields();
  const fields = [...active.snapshot.adminFields.filter(field => !extraField(field)), ...extraFields];
  const pages = active.snapshot.id === "money-bank-verification"
    ? active.snapshot.pages.map((text, i) => ({text, formatting:active.snapshot.pageFormatting?.[i] || []}))
    : [...document.querySelectorAll("#agreement-admin-form [data-agreement-editor]")].map(readAgreementEditor);
  pages.forEach((page,i) => {if (!page.text.trim() || page.text.length > 15000) throw new Error(`Agreement page ${i+1} must contain text and be no longer than 15,000 characters.`);});
  const richFields = collectRichFields(answerFields(fields),$("#agreement-admin-form"));
  Object.assign(values,richFields.values);
  return {title:values.documentTitle, clientEntersSignerName:values.clientEntersSignerName === "on", extraFields, fields, answerFormatting:richFields.textFormatting, pages:pages.map(page => page.text), pageFormatting:pages.map(page => page.formatting), clientName:values.clientName, clientEmail:values.clientEmail, ...(values["approval-label"] !== undefined ? {approvalWording:{label:values["approval-label"],approve:values["approval-approve"],decline:values["approval-decline"]}} : {}), rawAdminAnswers:Object.fromEntries(fields.map(field => [field.id, values[field.id] ?? ""])), adminAnswers:validateAnswers(fields, values, false)};
}
const answerFields=(fields=active.snapshot.adminFields)=>Object.fromEntries(fields.filter(field=>field.type==="textarea").map(field=>[field.id,`[name="${field.id}"]`]));
async function perform(action, sharing = {}) {
  if (busy) return;
  const status = $("#agreement-editor-status");
  let sendConsent = false;
  try {
    showFormIssues($("#agreement-admin-form"), []);
    status.classList.remove("success");
    let values;
    if (active.status === "Draft" && action !== "void") {
      values = formValues();
      const issuing = action === "send" || action === "share";
      const issues = nativeFormIssues($("#agreement-admin-form"));
      try { values.adminAnswers = validateAnswers(values.fields, values.adminAnswers, issuing); }
      catch (error) { issues.push(...error.issues); }
      if (issuing) {
        issues.push(...agreementTextIssues({...active.snapshot, pages:values.pages}));
        sendConsent = ["client-only", "on-site-three-signatures"].includes(active.snapshot.signatureMode) || $("#agreement-hmp-consent").checked;
        if (!sendConsent) issues.push({id:"agreement-hmp-consent", message:"HMP electronic signature: check the authorization box before sharing."});
      }
      if (issues.length) throw validationError(issues);
      if (action === "send" || action === "share") {
        if (!confirm(`${action === "share" ? "Create a private link for" : "Send this form to"} ${values.clientEmail}? Service details will be locked.${action === "share" ? " No email will be sent." : ""}`)) return;
      }
    }
    busy = true;
    dialog.querySelectorAll("button,input,textarea,select").forEach(item => item.disabled = true);
    dialog.querySelectorAll("[data-agreement-editor]").forEach(item => item.setAttribute("contenteditable","false"));
    status.textContent = action === "send" ? "Preparing and sending client form…" : "Saving…";
    if (values) {
      const data = await agreementRequest(endpoint, {method:active.id ? "PATCH" : "POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({id:active.id, action:"save", updatedAt:active.updatedAt, templateId:active.snapshot.id, documentTemplateId:active.documentTemplateId || active.snapshot.templateId, documentTemplateUpdatedAt:active.documentTemplateUpdatedAt, title:values.title, pages:values.pages, pageFormatting:values.pageFormatting, clientName:values.clientName, clientEmail:values.clientEmail, clientEntersSignerName:values.clientEntersSignerName, extraFields:values.extraFields, answers:values.rawAdminAnswers, answerFormatting:values.answerFormatting, approvalWording:values.approvalWording})});
      active = data.agreement; dirty = false;
    }
    let warning = "";
    if (["send", "share", "void", "renew", "resend", "access"].includes(action)) {
      const data = await agreementRequest(endpoint, {method:"PATCH", headers:{"Content-Type":"application/json"}, body:JSON.stringify({id:active.id, action, updatedAt:active.updatedAt, hmpConsent:sendConsent, ...sharing})});
      active = data.agreement; link = data.link || ""; warning = data.warning || ""; dirty = false;
    }
    renderEditor();
    $("#agreement-editor-status").textContent = warning || (action === "send" ? "Client form sent. The client can complete and sign it using the private link." : action === "share" ? "Private link ready to copy and text to this client. No email was sent." : action === "void" ? "Form voided. The private link is disabled." : "Draft saved.");
    $("#agreement-editor-status").classList.add("success");
    if (action === "resend") $("#agreement-editor-status").textContent = warning || "New 7-day link emailed. The expired link remains disabled.";
    if (action === "renew") $("#agreement-editor-status").textContent = "New 7-day link ready. No email was sent; open the signing page or copy the new link.";
    if (active.snapshot.id === "money-bank-verification") await loadBankVerificationForms();
    else await loadAgreementForms();
    window.dispatchEvent(new Event("hmp-drafts-changed"));
  } catch(error) {
    if (error.data?.agreement) { active = error.data.agreement; link = error.data.link || ""; dirty = false; renderEditor(); await loadAgreementForms(); }
    const issues = error.issues || error.data?.issues;
    $("#agreement-editor-status").textContent = issues ? "Review the highlighted items above. Your entries are still here." : error.message;
    showFormIssues($("#agreement-admin-form"), issues || [{message:error.message}]);
    link = "";
  } finally { busy = false; dialog.querySelectorAll("button,input,textarea,select").forEach(item => item.disabled = false); dialog.querySelectorAll("[data-agreement-editor]").forEach(item => item.setAttribute("contenteditable","true")); }
}
import {mountRichFields,collectRichFields} from "./rich-text-fields.js";
