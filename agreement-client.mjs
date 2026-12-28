import { agreementRequest, answersHTML, completionHTML, escape, fieldsHTML, printAgreement, termsHTML, checkFormInputs, showFormIssues } from "./agreement-ui.mjs";
import { requiresSecondRepresentative, secondRepresentativeFields, validateAnswers } from "./agreement-schema.mjs";
import { renderInformationForm } from "./information-client.mjs?v=20261020-intake-heading";
import { mountSignaturePad } from "./signature-pad.mjs";
import {draftContext, readDraft, clearDraft} from "./agreement-draft.mjs";
import {progressFields, cleanBankProgress} from "./agreement-progress.mjs";
import {expiryLabel} from "./document-expiry.mjs";
import {clientHubLanguages, clientHubLanguage, collectTranslatableText, translationBatches} from "./client-hub-languages.mjs";
import {mountBackToTop} from "./src/back-to-top.js";
if (typeof mountBackToTop === "function") mountBackToTop({label:"Back to top of document"});
const token = new URLSearchParams(location.hash.slice(1)).get("token") || "";
let activeLanguage = clientHubLanguage(new URLSearchParams(location.hash.slice(1)).get("lang"))[0];
let translationVersion = 0;
const sourceText = new WeakMap();
const translationCache = new Map();
const message = document.querySelector("#agreement-message"), content = document.querySelector("#agreement-content");
let agreement, consentText, draft, draftNotice = "", dirty = false, busy = false;
const headers = {Authorization:`Bearer ${token}`, "Content-Type":"application/json"};
window.addEventListener("beforeunload", event => { if (dirty) { event.preventDefault(); event.returnValue = ""; } });
const translationStatus = document.querySelector("#agreement-translation-status");
const setTranslationStatus = (value = "") => { translationStatus.textContent = value; translationStatus.hidden = !value; };
const translateAgreement = async () => {
  if (!agreement) return;
  const version = ++translationVersion;
  const existingNote = content.querySelector(".agreement-translation-note");
  existingNote?.remove();
  const nodes = collectTranslatableText([document.querySelector("#agreement-title"), content]);
  for (const node of nodes) {
    if (!sourceText.has(node)) sourceText.set(node, node.textContent);
    node.textContent = sourceText.get(node);
  }
  document.documentElement.lang = activeLanguage;
  document.documentElement.dir = ["ar", "ar-EG", "ur"].includes(activeLanguage) ? "rtl" : "ltr";
  if (activeLanguage === "en") { setTranslationStatus(); return; }
  const note = document.createElement("p");
  note.className = "agreement-translation-note";
  note.textContent = "Translated reference view. The original English form and signed record remain unchanged. Printing uses the original. Switch to English to review the original before signing.";
  content.prepend(note);
  setTranslationStatus("Translating this form for reference…");
  try {
    for (const batch of translationBatches(nodes)) {
      const originals = batch.map(node => sourceText.get(node));
      const pending = originals.filter(value => !translationCache.has(`${activeLanguage}\0${value}`));
      if (pending.length) {
        const response = await fetch("/api/hmp-client-translation", {
          method: "POST", credentials: "same-origin", headers,
          body: JSON.stringify({documentType:"agreement",language:activeLanguage,texts:pending}),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Translation is unavailable. Please try again.");
        pending.forEach((value,index) => translationCache.set(`${activeLanguage}\0${value}`,data.translations[index]));
        while (translationCache.size > 800) translationCache.delete(translationCache.keys().next().value);
      }
      if (version !== translationVersion) return;
      batch.forEach((node,index) => { node.textContent = translationCache.get(`${activeLanguage}\0${originals[index]}`) || originals[index]; });
    }
    if (version === translationVersion) setTranslationStatus("Translated reference view. The original English document remains available using English above.");
  } catch (error) {
    if (version === translationVersion) setTranslationStatus(error.message || "Translation is unavailable. Please try again.");
  }
};
const renderLanguageOptions = () => {
  const query = document.querySelector("#agreement-language-search").value.trim().toLocaleLowerCase();
  const list = document.querySelector("#agreement-language-options");
  list.replaceChildren();
  for (const [code,label,native] of clientHubLanguages) {
    if (!`${label} ${native}`.toLocaleLowerCase().includes(query)) continue;
    const button = document.createElement("button"), name = document.createElement("span"), detail = document.createElement("small");
    button.type = "button"; button.setAttribute("role","option"); button.setAttribute("aria-selected",String(activeLanguage === code));
    name.textContent = native; detail.textContent = label; button.append(name,detail);
    button.addEventListener("click", () => {
      activeLanguage = code;
      document.querySelector("#agreement-language-label").textContent = `Language: ${native}`;
      document.querySelector("#agreement-language").open = false;
      document.querySelector("#agreement-language-search").value = "";
      renderLanguageOptions();
      void translateAgreement();
    });
    list.append(button);
  }
  if (!list.childElementCount) list.textContent = "No languages found.";
};
document.querySelector("#agreement-language-label").textContent = `Language: ${clientHubLanguage(activeLanguage)[2]}`;
document.querySelector("#agreement-language-search").addEventListener("input",renderLanguageOptions);
document.querySelector("#agreement-language-search").addEventListener("keydown",event=>{if(event.key === "Escape")document.querySelector("#agreement-language").open=false;});
renderLanguageOptions();
function render() {
  document.querySelector("#agreement-title").textContent = agreement.snapshot.title;
  const completed = agreement.status === "Completed";
  const onSite = agreement.snapshot.signatureMode === "on-site-three-signatures";
  let savedDraft;
  if (draft && !completed && !agreement.bankProgress) {
    try { savedDraft = readDraft(localStorage, draft); } catch { draftNotice = "Draft storage is unavailable or unreadable. Keep this page open; entries have not been restored."; }
  }
  const prefill = {clientName:agreement.snapshot.clientEntersSignerName ? "" : agreement.clientName, email:agreement.clientEmail, ...savedDraft?.values, ...agreement.bankProgress?.values};
  content.hidden = false;
  content.innerHTML = `<p>For ${escape(agreement.clientName)} · Form version ${escape(agreement.snapshot.version)}</p><p>${onSite ? "Complete this verification together on the same device. Each designated representative should personally type their name to sign, then the HMP attendant signs and submits." : "Review the terms and any prepared details, then complete your information below. Your answers supply the corresponding blanks in this agreement; event-date placeholders refer to your event date."}</p>
    ${onSite ? "" : `<details class="agreement-panel" open><summary>Agreement terms — please read before signing</summary>${termsHTML(agreement.snapshot,agreement.adminAnswers,agreement.clientAnswers,completed ? {} : {initialsFormId:"client-agreement-form"})}</details>`}
    ${agreement.snapshot.adminFields.some(field => !field.hideEmpty || agreement.adminAnswers[field.id]) ? `<section class="agreement-panel"><h2>${["custom-agreement", "general-agreement"].includes(agreement.snapshot.id) ? "Additional details" : "HMP service details"}</h2>${answersHTML(agreement.snapshot.adminFields, agreement.adminAnswers,agreement.snapshot.answerFormatting)}</section>` : ""}
    ${completed ? completionHTML(agreement) : `<form id="client-agreement-form" class="agreement-panel"><h2>${onSite ? "On-site verification" : "Your information"}</h2><p>* Required fields. Nothing is submitted until all signers are ready.</p><div class="agreement-grid">${fieldsHTML(agreement.snapshot.clientFields.filter(field => !/^docFieldPageInitial\d+$/.test(field.id)), prefill)}</div>${onSite ? `<div class="agreement-actions"><button class="agreement-button secondary" type="button" id="save-agreement-draft">Save draft</button></div><p>Save unfinished details and initials securely with HMP, then reopen this same private link on any device before it expires. Anyone authorized to use this private link can view and continue the draft—do not forward it. Signatures, signing dates and consent are not saved. Saving a draft does not submit the signed form or send a completion notification.</p><p id="draft-status" class="agreement-status" role="status"></p>` : ""}${onSite ? `<details class="agreement-panel"><summary>Review original form terms before signing</summary>${termsHTML(agreement.snapshot)}</details>` : ""}<h2>Review & sign</h2>${onSite ? `<label class="agreement-checkbox"><input name="representativeOneConsent" type="checkbox" required><span>The first designated representative personally typed their matching name as an electronic signature.</span></label><label class="agreement-checkbox"><input name="representativeTwoConsent" type="checkbox" required><span>The second designated representative personally typed their matching name as an electronic signature.</span></label>` : ""}<label class="agreement-field" for="signature-name">${onSite ? "HMP money attendant: type your full name to sign" : "Type your full name"}<input id="signature-name" name="signatureName" autocomplete="name" required minlength="2" maxlength="200"></label><label class="agreement-checkbox"><input name="consent" type="checkbox" required><span>${escape(consentText)}</span></label><p>Your typed signatures, answers, document version, submission time, and browser information will be recorded. Once submitted, the signed record cannot be edited.</p><button class="agreement-button" type="submit">Sign & submit form</button><p id="signature-status" class="agreement-status" role="status"></p></form>`}
    <div class="agreement-actions"><button type="button" class="agreement-button secondary" id="print-agreement">${completed ? "Print / save completed form" : "Print agreement terms"}</button></div>`;
  document.querySelector("#print-agreement").onclick = () => printAgreement(agreement);
  document.querySelector("#print-agreement").classList.add("document-print-original");
  const form = document.querySelector("#client-agreement-form");
  if (form && onSite) {
    const grid = form.querySelector(".agreement-grid");
    // Group existing controls without changing field names, validation or saved records.
    for (const [title, names] of [
      ["First designated representative", ["representativeOneName", "representativeOneSignature", "representativeOneDate"]],
      ["Second designated representative", ["representativeTwoName", "representativeTwoSignature", "representativeTwoDate"]],
      ["HMP money attendant", ["attendantName", "attendantDate", "signatureName"]]
    ]) {
      const group = document.createElement("fieldset");
      group.className = "agreement-signer-group agreement-wide";
      const legend = document.createElement("legend");
      legend.textContent = title;
      const fields = document.createElement("div");
      fields.className = "agreement-grid";
      for (const name of names) {
        const label = form.elements.namedItem(name)?.closest("label");
        if (label) {
          if (name === "signatureName") label.classList.add("agreement-wide");
          fields.append(label);
        }
      }
      if (fields.children.length) {
        group.append(legend, fields);
        grid.append(group);
      }
    }
  }
  if (agreement.expiresAt) { const expiry=document.createElement("p"); expiry.textContent=`Link expires: ${expiryLabel(agreement.expiresAt)}.`; content.prepend(expiry); }
  if (form) form.noValidate = true;
  let signatureDirty = false;
  const draftStatus = document.querySelector("#draft-status");
  if (draftStatus) draftStatus.textContent = agreement.bankProgress ? `Shared draft restored. Last saved ${expiryLabel(agreement.bankProgress.updatedAt)}. Review the details and initials, then complete fresh signatures, signing dates and consent.` : draftNotice || (savedDraft ? "An older browser-only draft was restored. Choose Save draft to make these entries available on another device. Initials must be entered if not previously saved." : "No shared draft saved yet.");
  document.querySelector("#save-agreement-draft")?.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    const values = Object.fromEntries(new FormData(form));
    form.querySelectorAll("input,select,textarea,button").forEach(item => item.disabled = true);
    draftStatus.textContent = "Saving shared draft…";
    try {
      const data = await agreementRequest("/api/hmp-agreement", {method:"POST",headers,body:JSON.stringify({action:"save-progress",agreementId:agreement.id,updatedAt:agreement.updatedAt,answers:cleanBankProgress(agreement.snapshot,values)})});
      agreement = data.agreement;
      try { clearDraft(localStorage,draft); } catch { /* The confirmed shared save remains authoritative. */ }
      const savedIds = new Set(progressFields(agreement.snapshot).map(field => field.id));
      dirty = Object.entries(values).some(([key,value]) => !savedIds.has(key) && Boolean(value)) || signatureDirty;
      draftStatus.textContent = `Details and initials saved. Reopen this same private link on another device to continue before ${expiryLabel(agreement.expiresAt)}. This is not a signed submission. Signatures, signing dates and consent are not saved in drafts.`;
    } catch (error) { draftStatus.textContent = `Draft was not saved. ${error.message || "Shared storage is unavailable."} Your entries remain on this page.`; }
    finally { busy = false; form.querySelectorAll("input,select,textarea,button").forEach(item => item.disabled = false); }
  });
  const pads = {};
  if (form) {
    for (const [key,label] of [["signatureName",onSite ? "HMP attendant" : "Client"], ...(onSite ? [["representativeOneSignature","First representative"],["representativeTwoSignature","Second representative"]] : [])]) {
      pads[key]=mountSignaturePad(form.elements.namedItem(key),label,()=>{dirty=true; signatureDirty=true;});
    }
  }
  if (form && onSite && agreement.snapshot.optionalSecondRepresentative === true) {
    const hint = document.createElement("p");
    hint.textContent = "The second designated representative is optional. Leave their name, signature and date blank if not needed. If included, complete all three fields and their signature consent. Either designated representative may initial receipt and reconciliation.";
    form.querySelector(".agreement-grid").before(hint);
    const consent = form.elements.namedItem("representativeTwoConsent");
    consent.closest("label").querySelector("span").append(" (Only if a second representative is included.)");
    const syncSecondRepresentative = () => {
      const required = requiresSecondRepresentative(agreement.snapshot, Object.fromEntries(new FormData(form)), consent.checked);
      for (const id of secondRepresentativeFields) {
        const input = form.elements.namedItem(id);
        input.required = required;
        input.closest("label").querySelector("span").textContent = agreement.snapshot.clientFields.find(field => field.id === id).label + (required ? " *" : " (optional)");
      }
      consent.required = required;
    };
    syncSecondRepresentative();
    form.addEventListener("input", syncSecondRepresentative);
  }
  form?.addEventListener("input", () => { dirty = true; });
  content.querySelectorAll(".agreement-page-initials input").forEach(input => input.addEventListener("input", () => { dirty = true; }));
  form?.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy || !checkFormInputs(form)) return;
    const status = document.querySelector("#signature-status");
    try {
      const values = Object.fromEntries(new FormData(form));
      const answers = validateAnswers(agreement.snapshot.clientFields, values);
      const signatureDrawings = Object.fromEntries(Object.entries(pads).map(([key,pad])=>[key,pad.read()]).filter(([,value])=>value));
      if (!confirm("Submit your electronic signature? Your answers will be locked after submission.")) return;
      busy = true; form.querySelectorAll("input,select,textarea,button").forEach(item => item.disabled = true);
      status.textContent = "Saving your signed form…";
      const data = await agreementRequest("/api/hmp-agreement", {method:"POST", headers, body:JSON.stringify({agreementId:agreement.id, answers, signatureDrawings, signatureName:values.signatureName, consent:values.consent === "on", ...(onSite ? {progressUpdatedAt:agreement.updatedAt,representativeOneConsent:values.representativeOneConsent === "on", representativeTwoConsent:values.representativeTwoConsent === "on"} : {})})});
      try { clearDraft(localStorage, draft); draftNotice = ""; } catch { draftNotice = "The signed form is saved, but this browser could not remove its older local draft. Clear site data when finished on a shared device."; }
      agreement = data.agreement; dirty = false; render();
      message.classList.add("success"); message.textContent = "Your signed form has been saved and is available to HMP. You can print or save your copy below.";
      if (draftNotice) message.textContent += " " + draftNotice;
      message.scrollIntoView({block:"center"});
    } catch (error) { status.textContent = error.message; showFormIssues(form, error.issues || error.data?.issues || [{message:error.message}]); }
    finally { busy = false; form.querySelectorAll("input,select,textarea,button").forEach(item => item.disabled = false); }
  });
  void translateAgreement();
}
async function load() {
  try {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error("Please open the private form link sent by HMP.");
    const data = await agreementRequest("/api/hmp-agreement", {headers});
    agreement = data.agreement; consentText = data.signingConsent;
    if (agreement.snapshot.kind === "information") {renderInformationForm(agreement, headers); void translateAgreement(); return;}
    try {
      // A completed form must never reopen an editable draft.
      const source = {...agreement, status:"Sent"};
      draft = await draftContext(source, token);
      if (agreement.status === "Completed") clearDraft(localStorage, draft);
    } catch { draftNotice = "Draft storage is unavailable. Keep this page open until you finish."; }
    render(); message.textContent = agreement.status === "Completed" ? "This form has already been completed. Your signed copy is below." : "";
  } catch (error) { message.textContent = error.message; }
}
load();
