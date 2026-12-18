import {test,expect} from "@playwright/test";

test("Documents hub switches document types and preserves the selected link",async({page})=>{
  await page.goto("/admin.html");
  await page.evaluate(()=>{document.querySelector("#dashboard").hidden=false;});
  await page.locator('[data-workspace-group="documents"]').click();
  await expect(page.locator("#document-tabs")).toBeVisible();
  for (const [view,panel] of [["proposals","proposals-workspace"],["contracts","contract-workspace"],["invoices","invoice-workspace"],["receipts","receipts-workspace"],["forms","forms-workspace"],["templates","templates-workspace"],["drafts","drafts-workspace"]]) {
    await page.locator(`[data-document-view="${view}"]`).click();
    await expect(page.locator(`#${panel}`)).toBeVisible();
    await expect(page.locator(`[data-document-view="${view}"]`)).toHaveAttribute("aria-selected","true");
    await expect(page).toHaveURL(new RegExp(`view=${view}$`));
  }
});
