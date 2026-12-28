export const escape = (value = "") => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[c]);
import { formattedPageHTML, replaceFormattedPage } from "./agreement-formatting.mjs";
import {richTextHTML} from "./text-formatting.mjs";
import { signatureDrawingHTML } from "./signature-pad.mjs";
const drawingsHTML = signature => Object.entries(signature?.drawings || {}).map(([key,drawing]) => {
  const label = {signatureName:"Signer",representativeOneSignature:"First representative",representativeTwoSignature:"Second representative"}[key];
  if (!label) return "";
  try {return `<div class="signature-record"><h3>${label} — drawn signature</h3>${signatureDrawingHTML(drawing.strokes)}<p>${escape(drawing.consent)}</p></div>`;} catch {return "<p>Signature drawing could not be displayed. Contact HMP for the original record.</p>";}
}).join("");

export function nativeFormIssues(form) {
  return [...form.elements].filter(input => input.willValidate && !input.validity.valid).map(input => {
    const label = input.labels?.[0];
    const name = label?.querySelector("span")?.textContent || [...(label?.childNodes || [])].find(node => node.nodeType === 3 && node.textContent.trim())?.textContent.trim() || input.name || "Field";
    return {field:input.name, id:input.id, ...(input.dataset.agreementPage !== undefined ? {pageIndex:Number(input.dataset.agreementPage)} : {}), message:`${name}: ${input.validationMessage}`};
  });
}

export function showFormIssues(form, issues) {
  form.querySelector("[data-validation-summary]")?.remove();
  form.querySelectorAll('[data-validation-invalid]').forEach(input => {
    input.removeAttribute("aria-invalid"); input.removeAttribute("data-validation-invalid");
  });
  if (!issues.length) return;
  const summary = document.createElement("section");
  summary.className = "agreement-validation";
  summary.dataset.validationSummary = "";
  summary.setAttribute("role", "alert"); summary.tabIndex = -1;
  const heading = document.createElement("strong");
  heading.textContent = `Please fix ${issues.length === 1 ? "this item" : `these ${issues.length} items`} before continuing:`;
  summary.append(heading);
  for (const help of new Set(issues.map(issue => issue.help).filter(Boolean))) {
    const paragraph = document.createElement("p"); paragraph.textContent = help; summary.append(paragraph);
  }
  const list = document.createElement("ul");
  issues.forEach(issue => {
    const input = [...form.elements,...form.querySelectorAll("[data-agreement-editor]")].find(input =>
      Number.isInteger(issue.pageIndex) ? (input.dataset.agreementPage ?? input.dataset.agreementEditor) === String(issue.pageIndex) :
        (issue.id && input.id === issue.id) || (issue.field && input.name === issue.field));
    const item = document.createElement("li");
    const link = document.createElement(input ? "button" : "span");
    link.textContent = issue.message;
    if (input) {
      input.setAttribute("aria-invalid", "true"); input.dataset.validationInvalid = "";
      link.type = "button";
      link.addEventListener("click", () => {
        let parent = input.parentElement;
        while (parent && parent !== form) { if (parent.tagName === "DETAILS") parent.open = true; parent = parent.parentElement; }
        input.focus(); input.scrollIntoView({block:"center"});
        if (Number.isInteger(issue.start) && typeof input.setSelectionRange === "function") input.setSelectionRange(issue.start, issue.end);
      });
    }
    item.append(link); list.append(item);
  });
  summary.append(list); form.prepend(summary); summary.focus(); summary.scrollIntoView({block:"start"});
}

export function checkFormInputs(form) {
  const issues = nativeFormIssues(form);
  showFormIssues(form, issues);
  return !issues.length;
}

// Native validation can stop submission before a form's submit handler runs.
// Capture it once so every Admin form gets the same visible, linked summary.
export function installValidationSummaries(root) {
  const pending = new WeakSet();
  root.addEventListener("invalid", event => {
    const form = event.target.form;
    if (!form) return;
    event.preventDefault();
    if (pending.has(form)) return;
    pending.add(form);
    queueMicrotask(() => {pending.delete(form); showFormIssues(form, nativeFormIssues(form));});
  }, true);
}
export function fieldsHTML(fields, values = {}, prefix = "answer", required = true) {
  return fields.map(field => {
    const id = `${prefix}-${field.id}`, value = values[field.id] ?? field.default ?? "";
    const attrs = `id="${id}" name="${field.id}" ${required && field.required ? "required" : ""} ${field.calculated ? 'readonly aria-readonly="true"' : ""}`;
    if (field.id === "customizationApproval" && field.options) return `<fieldset class="agreement-field agreement-wide"><legend>${escape(field.label)}${field.required ? " *" : ""}</legend>${field.options.map((option,i) => `<label class="agreement-checkbox" for="${id}-${i}"><input id="${id}-${i}" name="${field.id}" type="radio" value="${escape(option)}" ${required && field.required ? "required" : ""} ${value === option ? "checked" : ""}><span>${escape(option)}</span></label>`).join("")}</fieldset>`;
    let input;
    if (field.options) input = `<select ${attrs}><option value="">Choose an option</option>${field.options.map(option => `<option ${value === option ? "selected" : ""}>${escape(option)}</option>`).join("")}</select>`;
    else if (field.type === "textarea") input = `<textarea ${attrs} rows="3" maxlength="5000">${escape(value)}</textarea>`;
    else input = `<input ${attrs} type="${["money", "decimal"].includes(field.type) ? "number" : field.type}" ${["number", "money", "decimal"].includes(field.type) ? `min="${field.id === "serviceHours" ? "4" : "0"}" max="10000000" step="${field.type === "number" ? "1" : "0.01"}"` : 'maxlength="500"'} value="${escape(value)}">`;
    return `<label class="agreement-field ${field.type === "textarea" || field.id === "serviceHours" ? "agreement-wide" : ""}" for="${id}"><span>${escape(field.label)}${field.calculated ? " (calculated)" : field.required ? " *" : " (optional)"}</span>${field.help ? `<small>${escape(field.help)}</small>` : ""}${input}</label>`;
  }).join("");
}
export function answersHTML(fields, values = {}, formatting = {}) {
  return `<dl class="agreement-answers">${fields.filter(field => !field.hideEmpty || (values[field.id] !== undefined && values[field.id] !== "")).map(field => {
    const value = values[field.id];
    const formatted = value !== undefined && value !== "" && field.type === "money" ? new Intl.NumberFormat("en-US", {style:"currency", currency:"USD"}).format(Number(value)) : value || "Not specified";
    return `<div><dt>${escape(field.label)}</dt><dd>${field.type === "textarea" && formatting[field.id] ? richTextHTML(formatted,formatting[field.id]) : escape(formatted)}</dd></div>`;
  }).join("")}</dl>`;
}
export const termsHTML = (snapshot, adminAnswers = {}, clientAnswers = {}, options = {}) => snapshot.pages.map((page, i) => {
  let text = page, formatting = snapshot.pageFormatting?.[i];
  if (snapshot.templateId) {
    const fields = new Map([...snapshot.adminFields,...snapshot.clientFields].map(field => [field.id,field]));
    const rendered = replaceFormattedPage(text,formatting || [],id => String(adminAnswers[id] || clientAnswers[id] || `[${fields.get(id)?.label || id}]`));
    text = rendered.text; formatting = rendered.formatting;
  }
  const initials = snapshot.requiresPageInitials ? snapshot.clientFields.find(field => field.id === `docFieldPageInitial${i+1}`) : null;
  const initialsValue = initials && clientAnswers[initials.id];
  const initialsHTML = !initials ? "" : initialsValue
    ? `<p class="agreement-page-initials">Page ${i+1} initials: <strong>${escape(initialsValue)}</strong></p>`
    : options.initialsFormId
      ? `<label class="agreement-field agreement-page-initials">Page ${i+1} initials *<input name="${escape(initials.id)}" form="${escape(options.initialsFormId)}" type="text" autocomplete="off" maxlength="12" required aria-label="Page ${i+1} initials"></label>`
      : `<p class="agreement-page-initials">Page ${i+1} initials: Pending</p>`;
  return `<section class="agreement-terms-page"><h3>Agreement text · ${i + 1} / ${snapshot.pages.length}</h3><div>${formatting ? formattedPageHTML(text,formatting) : escape(text)}</div>${initialsHTML}</section>`;
}).join("");
export const completionHTML = agreement => `<section class="agreement-panel"><h2>Completed client details</h2>${answersHTML(agreement.snapshot.clientFields.filter(field => !/^docFieldPageInitial\d+$/.test(field.id)), agreement.clientAnswers)}<h3>${agreement.snapshot.signatureMode === "on-site-three-signatures" ? "HMP attendant electronic signature" : "Electronic signature"}</h3><p class="agreement-signature">${escape(agreement.signature?.name)}</p><p>${escape(agreement.signature?.consent)}</p>${drawingsHTML(agreement.signature)}<p>Signed: ${escape(agreement.completedAt)}${agreement.adminAnswers.hmpSignedAt ? `<br>HMP signed: ${escape(agreement.adminAnswers.hmpSignedAt)}` : ""}</p><p class="agreement-fingerprint">Record ID: ${escape(agreement.id)}<br>SHA-256 record fingerprint: ${escape(agreement.recordHash)}</p></section>`;
export function printAgreement(agreement) {
  document.querySelector("#agreement-print")?.remove();
  const section = document.createElement("section");
  section.id = "agreement-print";
  section.innerHTML = `<header class="agreement-print-brand"><img src="/assets/brand/hmp-logo-header-2026.png" alt="HMP Luxury Event Services"><span>HMP Luxury Event Services</span></header><h1>${escape(agreement.snapshot.title)}</h1><p>HMP Luxury Event Services · ${escape(agreement.status)} · Version ${escape(agreement.snapshot.version)}</p><p>For ${escape(agreement.clientName)} (${escape(agreement.clientEmail)})</p><p>The completed details below supply the corresponding blanks in the agreement text. Event-date placeholders refer to the event date supplied below.</p>${agreement.snapshot.adminFields.some(field => !field.hideEmpty || agreement.adminAnswers[field.id]) ? `<h2>${["custom-agreement", "general-agreement"].includes(agreement.snapshot.id) ? "Additional details" : "HMP service details"}</h2>${answersHTML(agreement.snapshot.adminFields, agreement.adminAnswers,agreement.snapshot.answerFormatting)}` : ""}${agreement.status === "Completed" ? completionHTML(agreement) : "<p>Unsigned preview — not a completed agreement.</p>"}<h2>Agreement terms</h2>${termsHTML(agreement.snapshot,agreement.adminAnswers,agreement.clientAnswers)}`;
  document.body.append(section);
  document.body.classList.add("printing-agreement");
  window.addEventListener("afterprint", () => {section.remove(); document.body.classList.remove("printing-agreement");}, {once:true});
  window.print();
}
export const ADMIN_AUTH_REQUIRED_EVENT = "hmp-admin-auth-required";

export function createAdminFormDialogSuspension(documentObject = document) {
  const suspended = new Set();
  return {
    suspend() {
      for (const dialog of documentObject.querySelectorAll("#information-editor, #agreement-editor")) {
        if (dialog.open) { suspended.add(dialog); dialog.close(); }
      }
    },
    restore() {
      for (const dialog of suspended) {
        if (dialog.isConnected && !dialog.open) dialog.showModal();
      }
      suspended.clear();
    },
  };
}

export async function agreementRequest(path, options = {}) {
  const response = await fetch(path, {credentials:"same-origin", cache:"no-store", ...options});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const pathname = new URL(path, "https://hmpeds.com").pathname;
    const adminAuthorizationRequired = response.status === 401 && pathname.startsWith("/api/") && pathname !== "/api/hmp-agreement";
    const error = new Error(adminAuthorizationRequired
      ? "Your Admin verification has expired or access is unavailable. Verify your sign-in, then try again."
      : data.error || "The form could not be loaded.");
    error.data = data;
    error.status = response.status;
    if (adminAuthorizationRequired && typeof window !== "undefined") window.dispatchEvent(new Event(ADMIN_AUTH_REQUIRED_EVENT));
    throw error;
  }
  return data;
}
