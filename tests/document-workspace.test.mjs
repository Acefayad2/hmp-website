import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/admin.js", import.meta.url), "utf8");
const config = source.slice(source.indexOf("const workspaceViews ="), source.indexOf("const escapeHTML ="));
const navigation = source.slice(source.indexOf("const setWorkspaceView ="), source.indexOf("const showPasswordForm ="));
const element = (dataset = {}) => ({
  dataset, hidden: false, attributes: {},
  classList: { toggle() {} },
  setAttribute(name, value) { this.attributes[name] = value; },
  removeAttribute(name) { delete this.attributes[name]; },
});

test("all document types share one sidebar selection and keep their routes and loaders", () => {
  const nodes = new Map();
  const documentViews = ["proposals","contracts","invoices","receipts","forms","templates","drafts"];
  const tabs = documentViews.map(documentView => element({documentView}));
  const links = [element({workspaceView:"proposals",workspaceGroup:"documents"}),element({workspaceView:"messages"})];
  const calls = [];
  const paths = [];
  const $ = (selector) => {
    if (!nodes.has(selector)) nodes.set(selector, element());
    return nodes.get(selector);
  };
  const context = {
    activeHubSection: "messages", activeThreadId: "", messageThreads: [],
    $, document: { querySelectorAll: (selector) => selector === "[data-document-view]" ? tabs : links },
    setMessage: (node, text) => { node.textContent = text; },
    loadMessageSignature: () => Promise.resolve(),
    history: { pushState: (_, __, path) => paths.push(path) },
    ...Object.fromEntries(["Invoices", "Contracts", "Messages", "Reviews", "AgreementForms", "InformationForms", "DocumentTemplates", "Drafts"].map((name) => [
      `load${name}`, () => { calls.push(name); return Promise.resolve(); },
    ])),
  };
  const navigate = runInNewContext(`let activeWorkspaceView; ${config}\n${navigation}\nsetWorkspaceView`, context);
  for (const view of documentViews) {
    navigate(view, true);
    assert.equal($(".dashboard-header h1").textContent, "Documents");
    assert.equal($("#document-tabs").hidden, false);
    assert.equal($("#invoice-workspace").hidden, view !== "invoices");
    assert.equal($("#contract-workspace").hidden, view !== "contracts");
    assert.equal($("#forms-workspace").hidden, view !== "forms");
    assert.equal($("#receipts-workspace").hidden, view !== "receipts");
    assert.equal($("#templates-workspace").hidden, view !== "templates");
    assert.equal($("#proposals-workspace").hidden, view !== "proposals");
    assert.equal($("#drafts-workspace").hidden, view !== "drafts");
    assert.equal(links[0].attributes["aria-current"], "page");
    for (const tab of tabs) {
      assert.equal(tab.attributes["aria-selected"], String(tab.dataset.documentView === view));
      assert.equal(tab.tabIndex, tab.dataset.documentView === view ? 0 : -1);
    }
  }
  navigate("messages", true);
  assert.equal($("#document-tabs").hidden, true);
  assert.equal($("#invoice-workspace").hidden, true);
  assert.equal($("#contract-workspace").hidden, true);
  assert.equal(links[0].attributes["aria-current"], undefined);
  assert.deepEqual(paths,[...documentViews.map(view => `/admin?view=${view}`),"/admin?view=messages"]);
  assert.ok(calls.includes("InformationForms"));
  assert.ok(calls.includes("DocumentTemplates"));
  navigate("events",true);
  assert.equal($("#forms-workspace").hidden,false);
  assert.equal(links[0].attributes["aria-current"],"page");
  navigate("documents",true);
  assert.equal($("#proposals-workspace").hidden,false);
  assert.equal(paths.at(-1),"/admin?view=proposals");
});

test("sidebar has one Documents entry and each document type has an accessible tab panel", () => {
  const html = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
  assert.equal((html.match(/data-workspace-group="documents"/g) || []).length, 1);
  assert.match(html, /data-workspace-group="documents">Documents<\/a>/);
  assert.match(html, /id="document-tabs" role="tablist"/);
  for (const [view,id] of [["proposals","proposals-workspace"],["contracts","contract-workspace"],["invoices","invoice-workspace"],["receipts","receipts-workspace"],["forms","forms-workspace"],["templates","templates-workspace"],["drafts","drafts-workspace"]]) {
    assert.match(html,new RegExp(`data-document-view="${view}" aria-controls="${id}"`));
    assert.match(html,new RegExp(`id="${id}" role="tabpanel"`));
  }
  assert.doesNotMatch(html, /data-workspace-view="events"/);
  const forms = html.slice(html.indexOf('id="forms-workspace"'), html.indexOf('id="contract-workspace"'));
  assert.match(forms, /id="client-google-forms"/);
  assert.doesNotMatch(forms, /id="agreement-template-list"/);
  assert.match(html.slice(html.indexOf('id="templates-workspace"')), /id="agreement-template-list"/);
  assert.match(html.slice(html.indexOf('id="templates-workspace"')), /id="document-template-list"/);
  assert.match(html.slice(html.indexOf('id="contract-workspace"')), /id="contract-list"/);
  assert.doesNotMatch(html, /id="agreement-list"|<h3>Agreement records<\/h3>/);
});

test("Forms refreshes native responses and Contracts refreshes both agreement collections", async () => {
  const loader = source.slice(source.indexOf("const loadActiveWorkspace ="), source.indexOf("const syncActiveWorkspace ="));
  let loaded = false;
  runInNewContext(`const activeWorkspaceView = "forms"; ${loader}; loadActiveWorkspace();`, {
    loadInformationForms: () => { loaded = true; },
  });
  assert.equal(loaded, true);
  const calls = [];
  await runInNewContext(`const activeWorkspaceView = "contracts"; ${loader}; loadActiveWorkspace();`, {
    loadAgreementForms: () => { calls.push("agreements"); return Promise.resolve(); },
    loadContracts: () => { calls.push("contracts"); return Promise.resolve(); },
  });
  assert.deepEqual(calls, ["contracts", "agreements"]);
});
