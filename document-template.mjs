import {replaceFormattedPage,validatePageFormatting} from "./agreement-formatting.mjs";

const allowedTypes = new Set(["text", "textarea", "email", "tel", "date", "time", "number", "money"]);
export const documentField = field => {
  if (!field || !/^docField[A-Z][A-Za-z0-9]{0,28}$/.test(field.id) ||
    typeof field.label !== "string" || !field.label.trim() || field.label.trim().length > 120 ||
    !allowedTypes.has(field.type) || typeof field.required !== "boolean") throw new Error("Invalid document field.");
  return {id:field.id,label:field.label.trim(),type:field.type,required:field.required};
};

export function validateDocumentTemplate(input) {
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 200) throw new Error("Enter a document title (up to 200 characters).");
  const sourceFile = typeof input.sourceFile === "string" ? input.sourceFile.trim() : "";
  if (sourceFile.length > 255) throw new Error("The source file name is too long.");
  const sourceSha256 = input.sourceSha256 || null;
  if (sourceSha256 !== null && (typeof sourceSha256 !== "string" || !/^[0-9a-f]{64}$/.test(sourceSha256))) throw new Error("Invalid source file fingerprint.");
  if (!Array.isArray(input.pages) || !input.pages.length || input.pages.length > 9 ||
    input.pages.some(page => typeof page !== "string" || !page.trim() || page.length > 15000) ||
    input.pages.join("").length > 85000) throw new Error("Enter up to nine nonempty document sections (15,000 characters each).");
  if (!Array.isArray(input.pageFormatting) || input.pageFormatting.length !== input.pages.length) throw new Error("Document formatting must match its sections.");
  const pageFormatting = input.pages.map((page,index) => validatePageFormatting(page,input.pageFormatting[index]));
  const adminFields = Array.isArray(input.adminFields) ? input.adminFields.map(documentField) : [];
  const clientFields = Array.isArray(input.clientFields) ? input.clientFields.map(documentField) : [];
  if (adminFields.length + clientFields.length > 30) throw new Error("Add up to 30 document fields.");
  const ids = [...adminFields,...clientFields].map(field => field.id);
  if (new Set(ids).size !== ids.length) throw new Error("Document field IDs must be unique.");
  const known = new Set(["clientName","email",...ids]);
  for (const page of input.pages) for (const match of page.matchAll(/\{\{([^{}]+)\}\}/g)) {
    if (!known.has(match[1])) throw new Error(`Unknown document field: ${match[1]}.`);
  }
  return {title,pages:input.pages,pageFormatting,adminFields,clientFields,
    ...(sourceFile ? {sourceFile,sourceSha256} : {})};
}

export function templateSnapshot(input, id) {
  const value = validateDocumentTemplate(input);
  const pageInitialFields = value.pages.map((_,index) => ({id:`docFieldPageInitial${index+1}`,label:`Page ${index+1} initials`,type:"text",required:true}));
  return {id:"general-agreement",templateId:id,title:value.title,version:new Date().toISOString(),sourceFile:value.sourceFile || "HMP Document Creation Center",sourceSha256:value.sourceSha256 || null,pages:value.pages,pageFormatting:value.pageFormatting,
    adminFields:value.adminFields,clientFields:[{id:"clientName",label:"Signer full name",type:"text",required:true},{id:"email",label:"Email address",type:"email",required:true},...value.clientFields,...pageInitialFields],clientEntersSignerName:true,requiresPageInitials:true};
}

export function combineDocumentTemplates(inputs, title) {
  if (!Array.isArray(inputs) || inputs.length < 2) throw new Error("Choose at least two saved templates for a packet.");
  const combined = {title,pages:[],pageFormatting:[],adminFields:[],clientFields:[]};
  let fieldNumber = 0;
  for (const input of inputs) {
    const template = validateDocumentTemplate(input);
    const ids = new Map();
    for (const [key,target] of [["adminFields",combined.adminFields],["clientFields",combined.clientFields]]) {
      for (const field of template[key]) {
        const id = `docFieldValue${++fieldNumber}`;
        ids.set(field.id,id);
        target.push({...field,id});
      }
    }
    template.pages.forEach((page,index) => {
      const replaced = replaceFormattedPage(page,template.pageFormatting[index],id => `{{${ids.get(id) || id}}}`);
      combined.pages.push(replaced.text);
      combined.pageFormatting.push(replaced.formatting);
    });
  }
  return validateDocumentTemplate(combined);
}
