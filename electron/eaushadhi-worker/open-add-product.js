/* eslint-env node */

/**
 * Takes the signed-in portal window to the Add Product page, the way a person does: Legacy, then the Products button.
 * It only moves between pages. It never fills or saves anything, and it does not guess: with no such button,
 * or more than one, it leaves the person to open the page.
 */

const ADD_PATH = "/admin/addproductforlegacy";
const LIST_PATH = "/admin/legacydataview";

function pathOf(page) {
  try {
    return new URL(page.url()).pathname.replace(/\/+$/, "").toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Runs in the portal page. On the Legacy list the way to the Add Product page is the icon button in the licence row,
 * under the "Products" column. Those buttons are marked so one can be pressed; a control labelled "Add Product" counts too.
 */
function markAddProductControls() {
  const clean = (value) => String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
  const pressable = "a, button, input[type=button], input[type=submit]";
  const usable = (el) => el.getClientRects().length > 0 && !el.disabled;
  const found = new Set(Array.from(document.querySelectorAll(pressable))
    .filter((el) => clean(el.value || el.textContent || el.getAttribute("title")).replace(/^\+\s*/, "") === "add product" && usable(el)));
  for (const heading of document.querySelectorAll("th")) {
    if (clean(heading.textContent) !== "products") continue;
    const width = heading.parentElement.cells.length;
    for (const row of document.querySelectorAll("tbody tr")) {
      if (row.cells.length !== width) continue;
      row.cells[heading.cellIndex].querySelectorAll(pressable).forEach((el) => usable(el) && found.add(el));
    }
  }
  found.forEach((el) => el.setAttribute("data-sasv-add-product", "1"));
  return found.size;
}

async function openAddProductPage(page, { origin = "https://www.e-aushadhi.gov.in", timeout = 15000 } = {}) {
  if (!page || typeof page.url !== "function" || !String(page.url()).startsWith(`${origin}/`)) return { ok: false, reason: "no_portal_page" };
  if (pathOf(page) === ADD_PATH) return { ok: true, moved: false };
  try {
    // the portal attaches the button's script only after the list page has finished loading, so wait for that
    await page.goto(`${origin}${LIST_PATH}`, { waitUntil: "load", timeout });
    await page.waitForLoadState("networkidle", { timeout }).catch(() => {});
    await page.waitForFunction(markAddProductControls, null, { timeout });
    if ((await page.evaluate(markAddProductControls)) !== 1) return { ok: false, reason: "button_not_unique" };
    // a press that lands before the script is attached does nothing, so press again if the page stayed put
    const arrived = (url) => String(url.pathname || url).toLowerCase().includes(ADD_PATH);
    for (let attempt = 1; ; attempt += 1) {
      await page.click('[data-sasv-add-product="1"]', { timeout });
      try {
        await page.waitForURL(arrived, { timeout: Math.min(timeout, 4000) });
        break;
      } catch (error) {
        if (attempt === 3) throw error;
      }
    }
    await page.waitForLoadState("networkidle", { timeout }).catch(() => {});
    return { ok: true, moved: true };
  } catch (error) {
    return { ok: false, reason: String(error?.message || error).split("\n")[0].slice(0, 200) };
  }
}

module.exports = { openAddProductPage, markAddProductControls, ADD_PATH, LIST_PATH };
