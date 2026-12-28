import {createHash} from "node:crypto";
import mammoth from "mammoth";
import {parseFragment} from "parse5";
import {validateDocumentTemplate} from "./document-template.mjs";

const MAX_FILE_BYTES = 4_000_000;
const MAX_PAGE_LENGTH = 15_000;
const MAX_PAGES = 9;
const blocks = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "tr"]);
const ignored = new Set(["script", "style", "iframe", "object", "svg", "img"]);

export function wordHtmlToDocument(html) {
  const root = parseFragment(html);
  let text = "";
  const runs = [];
  const append = (value, marks = {}) => {
    if (!value) return;
    const start = text.length;
    text += value;
    if (!Object.keys(marks).length) return;
    const previous = runs.at(-1);
    const previousMarks = previous && Object.fromEntries(Object.entries(previous).filter(([key]) => !["start","end"].includes(key)));
    if (previous?.end === start && JSON.stringify(previousMarks) === JSON.stringify(marks)) previous.end = text.length;
    else runs.push({start,end:text.length,...marks});
  };
  const lineBreak = () => {if (text && !text.endsWith("\n")) append("\n");};
  const walk = (node, inherited = {}) => {
    if (node.nodeName === "#text") {append(node.value || "", inherited);return;}
    const tag = node.tagName || "";
    if (ignored.has(tag)) return;
    if (tag === "br") {append("\n");return;}
    const marks = {...inherited};
    if (["strong","b","h1","h2","h3","h4","h5","h6"].includes(tag)) marks.bold = true;
    if (["em","i"].includes(tag)) marks.italic = true;
    if (tag === "u") marks.underline = true;
    if (tag === "li") marks.list = node.parentNode?.tagName === "ol" ? "number" : "bullet";
    if (blocks.has(tag)) lineBreak();
    for (const child of node.childNodes || []) walk(child, marks);
    if (tag === "td" || tag === "th") append("\t");
    if (blocks.has(tag)) lineBreak();
  };
  for (const child of root.childNodes || []) walk(child);
  text = text.replace(/\n+$/, "");
  if (!text.trim()) throw new Error("The Word document has no readable text.");
  return {text,formatting:runs.filter(run => run.start < text.length).map(run => ({...run,end:Math.min(run.end,text.length)}))};
}

function splitPages(text, formatting) {
  const pages = [], pageFormatting = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length,start + MAX_PAGE_LENGTH);
    if (end < text.length) {
      const newline = text.lastIndexOf("\n",end);
      if (newline <= start) throw new Error("A paragraph is too long to import. Shorten it in Word and try again.");
      end = newline + 1;
    }
    const page = text.slice(start,end);
    if (!page.trim()) throw new Error("The Word document contains an empty section.");
    pages.push(page);
    pageFormatting.push(formatting.flatMap(run => {
      const from = Math.max(start,run.start), to = Math.min(end,run.end);
      return to > from ? [{...run,start:from-start,end:to-start}] : [];
    }));
    if (pages.length > MAX_PAGES) throw new Error("This document is too long. Import up to nine sections at a time.");
    start = end;
  }
  return {pages,pageFormatting};
}

export async function importWordTemplate(buffer, filename) {
  if (!/\.docx$/i.test(filename || "")) throw new Error("Choose a .docx Word document.");
  if (!buffer?.length || buffer.length > MAX_FILE_BYTES) throw new Error("Choose a Word document under 4 MB.");
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) throw new Error("This file is not a valid .docx document.");
  let html;
  try {html = (await mammoth.convertToHtml({buffer})).value;}
  catch {throw new Error("This Word document could not be read. Save it as .docx and try again.");}
  const imported = wordHtmlToDocument(html);
  const fields = [];
  const fieldIds = new Map();
  const replacements = [];
  let number = 0;
  const text = imported.text.replace(/\{\{([^{}]{1,80})\}\}/g,(match,label,offset) => {
    if (["clientName","email"].includes(label)) return match;
    if (!fieldIds.has(label)) {
      const id = `docFieldValue${++number}`;
      fieldIds.set(label,id);
      fields.push({id,label:label.trim() || `Field ${number}`,type:"text",required:false});
    }
    const value = `{{${fieldIds.get(label)}}}`;
    replacements.push({start:offset,end:offset+match.length,value});
    return value;
  });
  const position = (index,ending) => {
    let delta = 0;
    for (const replacement of replacements) {
      if (index <= replacement.start) break;
      if (index < replacement.end) return replacement.start + delta + (ending ? replacement.value.length : 0);
      delta += replacement.value.length - (replacement.end-replacement.start);
    }
    return index + delta;
  };
  const formatting = [];
  for (const run of imported.formatting) {
    const start = Math.max(formatting.at(-1)?.end || 0,position(run.start,false)), end = position(run.end,true);
    if (end > start) formatting.push({...run,start,end});
  }
  const title = filename.replace(/\.docx$/i,"").trim().slice(0,200) || "Imported Word document";
  const {pages,pageFormatting} = splitPages(text,formatting);
  return validateDocumentTemplate({title,pages,pageFormatting,adminFields:fields,clientFields:[],
    sourceFile:filename,sourceSha256:createHash("sha256").update(buffer).digest("hex")});
}
