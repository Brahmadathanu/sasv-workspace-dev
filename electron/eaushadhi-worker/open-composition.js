/* eslint-env node */

/**
 * Takes the signed-in portal window to one product's Composition page, the way a person does: Legacy, Products,
 * then "Composition" on that product's row. It only moves between pages; nothing is filled or saved. The page's own
 * product reference must match the server's, and the existing page identity check still runs afterwards.
 */

const { openAddProductPage } = require("./open-add-product");

const COMPOSITION_PATH = "/admin/addcomposition";

/** Runs in the portal page: marks the Composition control on the row(s) whose cell is exactly this product name. */
function markCompositionControls(name) {
  const clean = (value) => String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
  const wanted = clean(name);
  const pressable = "a, button, input[type=button], input[type=submit]";
  const found = new Set();
  for (const row of document.querySelectorAll("tbody tr")) {
    if (!wanted || !Array.from(row.cells).some((cell) => clean(cell.textContent) === wanted)) continue;
    const table = row.closest("table");
    const column = Array.from(table.querySelectorAll("thead th")).findIndex((th) => clean(th.textContent) === "composition");
    row.querySelectorAll(pressable).forEach((el) => {
      const label = clean(el.value || el.textContent || el.getAttribute("title"));
      if (label === "composition" || (column >= 0 && el.closest("td") === row.cells[column])) found.add(el);
    });
  }
  found.forEach((el) => el.setAttribute("data-sasv-composition", "1"));
  return found.size;
}

async function onProductComposition(page, portalProductRef) {
  if (new URL(page.url()).pathname.replace(/\/+$/, "").toLowerCase() !== COMPOSITION_PATH) return false;
  const ref = await page.evaluate(() => String(document.querySelector("#productid")?.value ?? "").trim());
  return ref === portalProductRef;
}

async function openCompositionPage(page, { portalProductRef, productName, origin = "https://www.e-aushadhi.gov.in", timeout = 15000 } = {}) {
  const ref = String(portalProductRef ?? "").trim();
  const name = String(productName ?? "").trim();
  if (!page || typeof page.url !== "function" || !String(page.url()).startsWith(`${origin}/`)) return { ok: false, reason: "no_portal_page" };
  if (!ref) return { ok: false, reason: "product_not_on_portal" };
  try {
    if (await onProductComposition(page, ref)) return { ok: true, moved: false };
    if (!name) return { ok: false, reason: "no_product_name" };
    const products = await openAddProductPage(page, { origin, timeout });
    if (!products.ok) return products;
    await page.waitForLoadState("networkidle", { timeout }).catch(() => {});
    const found = () => page.waitForFunction(markCompositionControls, name, { timeout: Math.min(timeout, 5000) });
    try {
      await found();
    } catch {
      // the product table shows one page at a time, so narrow it with the table's own search box
      await page.fill("input[type=search]", name, { timeout });
      await found();
    }
    if ((await page.evaluate(markCompositionControls, name)) !== 1) return { ok: false, reason: "button_not_unique" };
    const arrived = (url) => String(url.pathname || url).toLowerCase().includes(COMPOSITION_PATH);
    for (let attempt = 1; ; attempt += 1) {
      await page.click('[data-sasv-composition="1"]', { timeout });
      try {
        await page.waitForURL(arrived, { timeout: Math.min(timeout, 4000) });
        break;
      } catch (error) {
        if (attempt === 3) throw error;
      }
    }
    await page.waitForLoadState("networkidle", { timeout }).catch(() => {});
    return (await onProductComposition(page, ref)) ? { ok: true, moved: true } : { ok: false, reason: "different_product_opened" };
  } catch (error) {
    return { ok: false, reason: String(error?.message || error).split("\n")[0].slice(0, 200) };
  }
}

module.exports = { openCompositionPage, markCompositionControls, COMPOSITION_PATH };
