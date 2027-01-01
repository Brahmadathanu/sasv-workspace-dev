// Product Recipes: rules, and the whole screen flow against a stand-in database with made-up data.
// Run: node --test scripts/product-recipes/product-recipes.test.mjs   (SHOTS=<folder> also saves pictures)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import * as core from "../../public/shared/js/product-recipes-core.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public");

const line = (o) => ({ id: 1, ingredient_id: 1, part_id: 1, quantity: 5, is_qs: false, uom_id: 9, unit: "mg", ...o });
const recipe = (lines, o = {}) => ({ basis_quantity: 1, basis_unit: "Capsule", basis_weight: "450 mg", wording: "is processed out of", lines, ...o });

test("text and rules", () => {
  assert.equal(core.basisText(recipe([])), "Each Capsule of 450 mg is processed out of:");
  assert.equal(core.basisText(recipe([], { basis_quantity: 10, basis_unit: "mL", basis_weight: null })), "Each 10 mL is processed out of:");
  assert.deepEqual(["", "5", "0.25", ".5", "0", "-1", "5 mg", "1e3"].map(core.readQuantity), ["", "5", "0.25", ".5", null, null, null, null]);
  assert.deepEqual(core.lineGaps(line(), false), []);
  assert.deepEqual(core.lineGaps(line({ part_id: null }), false), []);
  assert.deepEqual(core.lineGaps(line({ part_id: null, source_text: { part: "Cotyledon" } }), false), ["part used"]);
  assert.deepEqual(core.lineGaps(line({ quantity: null, is_qs: true, uom_id: null }), true), ["book"]);
  assert.deepEqual(core.recipeGaps(recipe([line({ uom_id: null })]), false), ["Line 1: quantity missing"]);
  assert.equal(core.disclosedText(recipe([line({ scientific_name: "Aus bus", part: "Root", title: "Sample" })])).split("\n")[1], "Aus bus (Root)\tSample\t5 mg");
  const many = recipe([line({ part_id: 7, scientific_name: "Aus bus", part: "Seed", title: "Sample" }), line({ name: "Talc", title: "Talc" }), line({ name: "Salt", quantity: 2, title: "Uppu" }), line({ name: "Water", is_qs: true, title: "Jalam" })]);
  assert.equal(core.disclosedParagraph(many, (l) => l.part_id === 7 && "Sd."), "Each Capsule of 450 mg is processed out of:\nAus bus (Sd.) Sample, Talc, each 5 mg; Salt Uppu 2 mg; Water Jalam q.s.");
  assert.equal(core.disclosedParagraph(recipe([line({ name: "Salt" })])).split("\n")[1], "Salt 5 mg.");
  assert.equal(core.defaultBasis({ product_name: "Sample", sub_group: "Tablet", product_group: "Capsule / Tablet" }).basis_unit, "Tablet");
  assert.equal(core.toPayload(recipe([line({ note: "" })])).lines[0].note, null);
  assert.deepEqual(core.defaultBasis({ product_name: "Sample Capsule" }), { basis_quantity: 1, basis_unit: "Capsule" });
  assert.equal(core.defaultBasis({ product_name: "Sample Tablet", product_group: "Capsule / Tablet" }).basis_unit, "Tablet");
  assert.deepEqual(core.defaultBasis({ product_name: "Sample Arishtam", product_group: "Arishtam / Asavam" }), { basis_quantity: 10, basis_unit: "mL" });
});

test("search ignores accents and keeps Malayalam letters", () => {
  const list = core.indexIngredients([
    { id: 1, name: "Zingiber officinale", sanskrit_name: "Śuṇṭhī", malayalam_name: "ചുക്ക്" },
    { id: 2, name: "Curcuma longa", sanskrit_name: "Haridrā", malayalam_name: "മഞ്ഞൾ", common_name: "Turmeric", names: [{ type: "COMMON", roman: "Yellow root" }] }]);
  const found = (q) => core.searchIngredients(list, q).map((i) => i.id);
  assert.deepEqual([found("sunthi"), found("മഞ്ഞ"), found("turm"), found("yellow"), found("offic zing"), found("xyz")], [[1], [2], [2], [2], [1], []]);
});

test("a plant named differently by part shows every Malayalam name", () => {
  const [plant] = core.indexIngredients([{ id: 5, name: "Piper sampleum", scientific_name: "Piper sampleum", names: [{ type: "MALAYALAM", roman: "Tippali", native: "തിപ്പലി" }, { type: "MALAYALAM", native: "നറുക്ക്" }] }]);
  assert.deepEqual([plant.title, plant.malayalam_name], ["Piper sampleum", "തിപ്പലി, നറുക്ക്"]);
  assert.deepEqual([core.formalName({ name: "Honey", title: "Madhu" }), core.formalName({ name: "Honey", title: "Honey" })], ["Honey", ""]);
  const r = core.withTitles(recipe([line({ ingredient_id: 5, scientific_name: "Piper sampleum" })]), new Map([[5, plant]]));
  assert.equal(core.localName(r.lines[0]), "തിപ്പലി, നറുക്ക്");
});

test("a part with its own name shows it", () => {
  const plant = { id: 6, title: "Nimbaḥ", malayalam_name: "ആര്യവേപ്പ്", names: [{ type: "SANSKRIT", part_id: 2, roman: "Nimba Tailam", main: true }, { type: "MALAYALAM", part_id: 2, native: "വേപ്പെണ്ണ", main: true }] };
  assert.deepEqual(core.namesFor(plant, 2), { title: "Nimba Tailam", malayalam_name: "വേപ്പെണ്ണ" });
  assert.deepEqual(core.namesFor(plant, 1), { title: "Nimbaḥ", malayalam_name: "ആര്യവേപ്പ്" });
});

test("names in their own script are written in English letters", () => {
  const same = { "മഞ്ഞൾ": "Maññaḷ", "ചുക്ക്": "Cukku", "നെയ്യ്": "Neyyu", "ശംഖ്": "Śaṅkhu", "പാൽതുത്ഥം": "Pāltuttham", "കർക്കടകശൃംഗി": "Karkkaṭakaśr̥ṅgi", "രസ സിന്ദൂരം": "Rasa Sindūram", "ചീനപ്പാവ് - ശുദ്ധി": "Cīnappāvu - Śuddhi", "हरिद्रा": "Haridrā", "சுக்கு": "Cukku", "": "" };
  for (const [native, roman] of Object.entries(same)) assert.equal(core.romanize(native), roman.normalize("NFC"));
  assert.equal(core.romanAfter("", "", "ഉപ്പ്"), "Uppu");
  assert.equal(core.romanAfter("Uppu", "ഉപ്പ്", "കല്ലുപ്പ്"), "Kalluppu");
  assert.equal(core.romanAfter("My own", "ഉപ്പ്", "കല്ലുപ്പ്"), "My own", "a correction by hand stays");
  assert.equal(core.titleOf({ malayalam_name: "ഉപ്പ്", name: "Salt" }), "Salt", "a title is never in script when another name exists");
  assert.equal(core.disclosedText(recipe([line({ scientific_name: "Aus bus", part: "Root", is_purified: true, title: "Sample" }), line({ name: "Mercury", is_purified: true })])).split("\n").slice(1).map((t) => t.split("\t")[0]).join("; "), "Aus bus (Root, purified); Mercury (Purified)");
});

test("changes between two saved recipes", () => {
  const before = recipe([line({ id: 1, name: "A" }), line({ id: 2, name: "B" }), line({ id: 3, name: "C" })]);
  const after = recipe([line({ id: 3, name: "C" }), line({ id: 1, name: "A", quantity: 6 }), line({ id: 4, name: "D" })]);
  assert.deepEqual(core.describeChanges(before, after), ["A, quantity: 5 mg to 6 mg", "D added", "B removed", "Order of lines changed"]);
  assert.deepEqual(core.describeChanges(before, before), []);
});

test("ingredients: main names, and what is stored", () => {
  const names = [{ type: "SANSKRIT", roman: "A", main: true }, { type: "SANSKRIT", roman: "B" }, { type: "SANSKRIT", part_id: 2, roman: "C" }, { type: "COMMON", roman: "D", main: true }, { type: "COMMON", part_id: 2, roman: "E" }];
  core.settleMains(names, names[1]);
  assert.deepEqual(names.map((n) => n.main), [false, true, true, false, true]);
  const i = { ...core.blankIngredient(), common_name: "Sample", family: "", part_ids: [1], stock_items: [{ stock_item_id: 7, part_id: 2, name: "x" }, { stock_item_id: 8, part_id: 1 }], names: [{ type: "TAMIL", roman: " ", native: "", main: true }, { type: "TAMIL", roman: "T", native: "", main: false }] };
  const sent = core.ingredientPayload(i);
  assert.equal(sent.family, null);
  assert.deepEqual(sent.names, [{ id: null, type: "TAMIL", part_id: null, roman: "T", native: null, main: true }], "an empty row is left out and cannot hold the main place");
  assert.deepEqual(sent.stock_items, [{ stock_item_id: 7, part_id: null, is_purified: false }, { stock_item_id: 8, part_id: 1, is_purified: false }]);
  assert.deepEqual([{ regulation: "IUCN", category: "Endangered (EN)" }, { regulation: "CITES", category: "Appendix II" }, { regulation: "CITES", category: null }].map(core.regulationText), ["IUCN EN", "CITES Appendix II", "CITES"]);
  assert.deepEqual([{ category: "Endangered (EN)" }, { category: "Least Concern (LC)" }, { restrictions: [{ effect: "Banned" }] }, { restrictions: [{ effect: "Quota" }] }].map(core.regulationTone), ["danger", "success", "danger", "info"]);
  assert.deepEqual(core.sortRows([{ v: null }, { v: 1 }, { v: 3 }], (x) => x.v, true).map((x) => x.v), [3, 1, null]);
  assert.equal(core.partUses({ names: [{ part_id: 1 }, { part_id: 1 }], stock_items: [], regulations: [{ part_id: 1 }] }, 1), "2 names, 1 regulation");
});

// The stand-in keeps recipes in the page's own storage and applies the same rules as the database functions.
const STUB = `
const db = JSON.parse(sessionStorage.db || "null") || { me: "person-a", recipes: {}, nextId: 1, saves: 0 };
const keep = () => { sessionStorage.db = JSON.stringify(db); };
const ing = db.ing ||= [{id:1,chemical_name:null,product_id:null,name:"Zingiber sampleum",scientific_name:"Zingiber sampleum",sanskrit_name:"Śuṇṭhī",malayalam_name:"ചുക്ക്",tamil_name:"Cukku",names:[],part_ids:[1],used_in:3},
 {id:2,name:"Curcuma sampleum",scientific_name:"Curcuma sampleum",sanskrit_name:"Haridrā",malayalam_name:"മഞ്ഞൾ",common_name:"Turmeric",names:[{type:"COMMON",roman:"Yellow root",native:null}],part_ids:[1,2],used_in:1},
 {id:3,name:"Sample salt",common_name:"Sample salt",scientific_name:null,sanskrit_name:null,malayalam_name:"ഉപ്പ്",names:[],part_ids:[],used_in:0}].map(i=>({row_version:1,stock_items:[],regulations:[],is_active:true,...i,names:i.names.map((n,k)=>({id:900+k,part_id:null,main:false,...n}))}));
const parts = db.parts ||= [{id:1,name:"Rhizome"},{id:2,name:"Leaf",abbreviation:"Lf."},{id:3,name:"Root"}];
const units=[{id:2,code:"g"},{id:4,code:"mL"},{id:9,code:"mg"}], books=[{id:1,name:"Sample Text A"},{id:2,name:"Sample Text B"}];
const products=[["Sample Kashayam","Ayurveda","Classical","Kashayam","Active","Sample Sub Kashayam"],["Sample Joint Capsule","Ayurveda","Proprietary","Capsule","Active","Sample Sub Capsule"],["Sample Old Podi","Food Products","Special","Podi","Inactive","Podi"]];
const regulations=[{id:1,name:"Sample Red List",short_name:"Red List",kind:"Conservation status",categories:[{id:1,name:"Safe (S)"}]},{id:2,name:"Sample Trade Treaty",short_name:"Treaty",kind:"Law or treaty",categories:[{id:5,name:"Appendix I"},{id:6,name:"Appendix II"}]}];
const stock=[{id:71,code:"RM071",name:"Sample dry rhizome",stock_class:"Plant",stock_group:"Dried",part_id:1,linked_to:null},{id:72,code:"RM072",name:"Sample powder",stock_class:"Plant",stock_group:null,part_id:null,linked_to:"Zingiber sampleum"}];
const keepIng=(i)=>{const main=(t,k)=>i.names.find(n=>n.type===t&&n.main&&!n.part_id)?.[k]||null;Object.assign(i,{name:(i.scientific_name||i.chemical_name||i.common_name||i.trade_name)+(i.variety?" ("+i.variety+")":""),sanskrit_name:main("SANSKRIT","roman"),tamil_name:main("TAMIL","roman"),malayalam_name:main("MALAYALAM","native"),row_version:i.row_version+1});return i};
const full=(r)=>({basis_quantity:+r.basis_quantity,basis_unit:r.basis_unit,basis_weight:r.basis_weight,wording:r.wording,lines:r.lines.map((l,i)=>{const m=ing.find(x=>x.id===l.ingredient_id)||{};return {...l,line_no:i+1,quantity:l.quantity==null?null:+l.quantity,name:m.name,malayalam_name:m.malayalam_name,scientific_name:m.scientific_name,part:parts.find(p=>p.id===l.part_id)?.name,unit:units.find(u=>u.id===l.uom_id)?.code,book:books.find(b=>b.id===l.publication_id)?.name}})});
const log=(r,action,reason)=>{const last=r.history[0];if(action==="SAVED"&&last?.action==="SAVED"&&last.by===db.me){last.snapshot=full(r);return}r.history.unshift({id:db.nextId++,action,reason,by:db.me,at:new Date().toISOString(),snapshot:full(r)})};
const no=(message)=>{throw {message}};
const fns={
 get_user_permissions:()=>[{target:"module:product-recipes",can_view:db.me!=="nobody",can_edit:db.me!=="viewer"}],
 resolve_user_name:({p_uid})=>p_uid,
 rpc_product_recipe_lookup:()=>({ingredients:ing,parts,units,books,regulations,families:["Sampleaceae"]}),
 rpc_ingredient_stock_item_search:({p_query})=>stock.filter(s=>s.name.toLowerCase().includes(p_query.toLowerCase())),
 rpc_ingredient_save:({p_id,p_row_version:v,p_ingredient:x})=>{let i=ing.find(y=>y.id===p_id);if(i&&i.row_version!==v)no("Someone else changed this ingredient. Reload it and try again.");if(x.common_name==="Refused")no("Refused is already in the list.");if(!i)ing.push(i={id:db.nextId++ +100,row_version:0,regulations:[],used_in:0});Object.assign(i,x,{names:x.names.map(n=>({...n,id:n.id||db.nextId++})),stock_items:x.stock_items.map(s=>({...stock.find(y=>y.id===s.stock_item_id),...s,active:true}))});db.ingSaves=(db.ingSaves||0)+1;return keepIng(i)},
 rpc_ingredient_regulations_save:({p_id,p_row_version:v,p_regulations:x})=>{const i=ing.find(y=>y.id===p_id);if(i.row_version!==v)no("Someone else changed this ingredient. Reload it and try again.");if(x.some(r=>r.restrictions.some(s=>s.effect==="Quota"&&!s.condition)))no("A quota or a condition must say what it is.");i.regulations=x.map(r=>{const law=regulations.find(l=>l.id===r.regulation_id);return {...r,id:r.id||db.nextId++,regulation:law.short_name,kind:law.kind,category:law.categories.find(c=>c.id===r.category_id)?.name||null,in_force:!r.effective_to}});return keepIng(i)},
 rpc_officinal_part_save:({p_id,p_part})=>{if(parts.some(p=>p.id!==p_id&&p.name===p_part.name))no("This part is already in the list");let p=parts.find(y=>y.id===p_id);if(!p)parts.push(p={id:db.nextId++ +200});Object.assign(p,p_part);return p.id},
 rpc_product_recipe_list:()=>products.map((p,i)=>{const r=db.recipes[i+1];return {product_id:i+1,product_name:p[0],category:p[1],sub_category:p[2],product_group:p[3],sub_group:p[5],product_status:p[4],status:r?.status||"NO_RECIPE",ingredients:r?.lines.length||0,basis:r?r.basis_quantity+" "+r.basis_unit:null}}),
 rpc_product_recipe_get:({p_product_id})=>{const r=db.recipes[p_product_id];return r?{...full(r),product_id:p_product_id,status:r.status,row_version:r.row_version,sent_by_me:r.sent_by===db.me,approved_by_me:r.approved_by===db.me,history:r.history}:null},
 rpc_product_recipe_save:({p_product_id:id,p_row_version:v,p_recipe:x})=>{let r=db.recipes[id];if(!r)r=db.recipes[id]={row_version:0,history:[]};else if(r.row_version!==v)no("Someone else changed this recipe. Reload it and try again.");if(r.status==="APPROVED")no("locked");Object.assign(r,x,{status:"TO_CHECK",sent_by:null,row_version:r.row_version+1});r.lines=x.lines.map(l=>({...l,id:l.id||db.nextId++}));db.saves++;log(r,"SAVED");return r.row_version},
 rpc_product_recipe_send:({p_product_id:id,p_row_version:v})=>{const r=db.recipes[id];if(r.row_version!==v)no("stale");r.status="IN_REVIEW";r.sent_by=db.me;log(r,"SENT");return ++r.row_version},
 rpc_product_recipe_approve:({p_product_id:id,p_row_version:v})=>{const r=db.recipes[id];if(r.row_version!==v)no("stale");if(r.sent_by===db.me)no("another person");r.status="APPROVED";r.approved_by=db.me;log(r,"APPROVED");return ++r.row_version},
 rpc_product_recipe_reopen:({p_product_id:id,p_row_version:v,p_reason,p_confirm})=>{const r=db.recipes[id];if(r.row_version!==v||p_confirm!=="REOPEN")no("stale");r.status="TO_CHECK";r.approved_by=r.sent_by=null;log(r,"REOPENED",p_reason);return ++r.row_version}};
window.__db=db;window.__keep=keep;
export const supabase={auth:{getSession:async()=>({data:{session:{user:{id:db.me}}}})},
 rpc(fn,args){const run=async()=>{await new Promise(r=>setTimeout(r,40));if(window.__offline)return{data:null,error:{message:"Failed to fetch"}};try{const data=structuredClone(fns[fn](args||{}));keep();return{data,error:null}}catch(error){return{data:null,error}}};const p=run();p.range=()=>p;return p}};`;

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { try { ({ chromium } = require("playwright-core")); } catch { /* skipped below */ } }

const SKIP = chromium ? false : "playwright is not installed";

/** A page on its own small server, with its own stand-in database (seed: what it holds at the start). */
async function openPage(t, { width = 1360, height = 800, seed = null } = {}) {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
  const server = http.createServer((req, res) => {
    const file = path.join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (file.endsWith("supabaseClient.js")) { res.writeHead(200, { "content-type": "text/javascript" }); return res.end(STUB); }
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": `${types[path.extname(file)] || "application/octet-stream"}; charset=utf-8` });
    return res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); server.close(); });
  const page = await browser.newPage({ viewport: { width, height } });
  if (seed) await page.addInitScript((db) => { sessionStorage.db ||= db; }, JSON.stringify(seed));
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  const url = `http://127.0.0.1:${server.address().port}/shared/product-recipes.html`;
  const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) }); };
  const fits = async (where) => assert.deepEqual(await page.evaluate(() => {
    const box = document.getElementById("prMain");
    if (document.documentElement.scrollWidth <= innerWidth && box.scrollWidth <= box.clientWidth) return [];
    const edge = box.getBoundingClientRect().left + box.clientWidth;
    return [...box.querySelectorAll("*")].filter((el) => el.getBoundingClientRect().right > edge + 1).map((el) => `${el.tagName}.${el.className} ${Math.round(el.getBoundingClientRect().right - edge)}px`);
  }), [], `${where} is wider than the screen`);
  /** Opens every explanation on the page: all of each must be inside the screen. */
  const tips = async (where) => {
    for (const tip of await page.locator(".pr-tip:visible").all()) {
      await tip.locator("summary").click();
      await page.waitForFunction(() => document.querySelector(".pr-tip p:popover-open"));
      const box = await tip.locator("p").boundingBox();
      const view = page.viewportSize();
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height, `${where}: ${JSON.stringify(box)}`);
      await tip.locator("summary").click();
    }
  };
  const act = (name) => page.locator(`[data-act="${name}"]`).first();
  const saved = () => page.waitForFunction(() => document.getElementById("prSave")?.textContent === "Saved");
  const as = async (who) => { await page.evaluate((w) => { window.__db.me = w; window.__keep(); }, who); await page.reload(); };
  await page.goto(url);
  return { page, errors, shot, fits, tips, act, saved, as };
}

const LINES = [{ id: 1, ingredient_id: 2, part_id: 2, quantity: null, is_qs: true, uom_id: null, publication_id: 1, reference_page: "12" }, { id: 2, ingredient_id: 1, part_id: 1, quantity: 90, is_qs: false, uom_id: 9, publication_id: 1 }];
/** The proprietary sample product, already holding a recipe. */
const seeded = (lines = LINES) => ({ me: "person-a", nextId: 10, saves: 0, recipes: { 2: { basis_quantity: 1, basis_unit: "Capsule", basis_weight: "450 mg", wording: "is processed out of", status: "TO_CHECK", row_version: 3, history: [], lines } } });

test("the screens", { skip: SKIP, concurrency: true }, async (suite) => { await Promise.all([
suite.test("finding a product and entering its recipe", async (t) => {
  const { page, errors, shot, fits, act, saved } = await openPage(t);
  const pickIngredient = async (typed, expected) => {
    await page.fill("#prIngredient", typed);
    await page.press("#prIngredient", "Enter");
    assert.equal(await page.inputValue("#prIngredient"), expected);
  };

  await page.waitForSelector("tr[data-open]");
  assert.equal(await page.textContent("#prCount"), "3 of 3", "active and inactive products are both listed");
  await act("filters").click();
  await page.selectOption('[data-filter="productStatus"]', "Inactive");
  assert.equal(await page.textContent("#prCount"), "1 of 3");
  await page.selectOption('[data-filter="category"]', "Food Products");
  assert.equal(await page.textContent("#prCount"), "1 of 3");
  await shot("filters");
  // Escape closes the panel and gives the focus back; each chip takes its own filter away.
  await page.keyboard.press("Escape");
  assert.ok(await page.locator("#prFilters").isHidden());
  assert.equal(await page.evaluate(() => document.activeElement.dataset.act), "filters");
  assert.equal(await page.textContent("#prFilterCount"), "2");
  await page.click('.pr-chip[data-chip="category"]');
  assert.equal(await page.textContent("#prCount"), "1 of 3");
  await page.click('#prChips [data-chip=""]');
  assert.equal(await page.textContent("#prCount"), "3 of 3");
  assert.equal(await page.locator(".pr-chip").count(), 0);
  await page.fill("#prSearch", "kashayam");
  assert.equal(await page.textContent("#prCount"), "1 of 3");
  await act("clear-search").click();
  assert.equal(await page.textContent("#prCount"), "3 of 3");
  await act("filters").click();
  await page.click(".page-header h1");
  assert.ok(await page.locator("#prFilters").isHidden(), "a click elsewhere closes the panel");
  await fits("product list");

  // Sub-group: the last level; a wider choice empties it.
  await act("filters").click();
  await page.selectOption('[data-filter="category"]', "Ayurveda");
  await page.selectOption('[data-filter="subGroup"]', "Sample Sub Capsule");
  assert.equal(await page.textContent("#prCount"), "1 of 3");
  await page.selectOption('[data-filter="subCategory"]', "Classical");
  assert.deepEqual(await page.locator('[data-filter="subGroup"] option').allTextContents(), ["Any", "Sample Sub Kashayam"]);
  assert.equal(await page.inputValue('[data-filter="subGroup"]'), "");
  await page.locator('.pr-filters [data-chip=""]').click();
  await page.keyboard.press("Escape");

  // From the keyboard: down from the search box to a row, Enter opens it over the full width, Escape closes it and returns to the row.
  const focusText = () => page.evaluate(() => document.activeElement.textContent.trim());
  await page.focus("#prSearch");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  assert.equal(await focusText(), "Sample Joint Capsule");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".pr-basis");
  assert.ok(await page.locator(".sasv-rail").isHidden(), "the opened product covers the sections");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#prSearch");
  assert.ok(await page.locator(".sasv-rail").isVisible());
  assert.equal(await focusText(), "Sample Joint Capsule");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  assert.equal(await page.evaluate(() => document.activeElement.id), "prSearch");

  // A proprietary product, first line.
  await page.click('tr[data-open="2"]');
  await page.waitForSelector(".pr-basis");
  assert.match(await page.textContent(".pr-strip"), /Capsule › Sample Sub Capsule/);
  assert.equal(await page.inputValue('[data-basis="basis_unit"]'), "Capsule");
  await page.fill('[data-basis="basis_weight"]', "450 mg");
  await act("add").click();
  await pickIngredient("sunthi", "Śuṇṭhī");
  assert.equal(await page.inputValue('[data-line-field="part_id"]'), "1", "the only part fills itself");
  await page.fill('[data-line-field="quantity"]', "90 mg");
  await page.waitForFunction(() => document.getElementById("prSave").textContent === "Not saved");
  await page.fill('[data-line-field="quantity"]', "90");
  await page.selectOption('[data-line-field="uom_id"]', "9");
  await saved();

  // Typing goes on while the previous change is being stored.
  await page.press('[data-line-field="quantity"]', "Enter");
  assert.equal(await page.textContent(".pr-side h3"), "Line 2 of 2");
  await pickIngredient("മഞ്ഞ", "Haridrā");
  assert.equal(await page.inputValue('[data-line-field="part_id"]'), "", "two possible parts: the user chooses");
  assert.deepEqual(await page.locator('[data-line-field="part_id"] option').allTextContents(), ["-", "Rhizome", "Leaf"], "only the parts of this ingredient are offered");
  await page.selectOption('[data-line-field="part_id"]', "2");
  await page.waitForTimeout(920);
  await page.fill('[data-line-field="note"]', "typed during the save");
  await page.selectOption('[data-line-field="uom_id"]', "qs");
  await saved();
  await page.waitForTimeout(1100);
  let stored = await page.evaluate(() => window.__db.recipes[2]);
  assert.equal(stored.lines.length, 2, "no line is stored twice");
  assert.deepEqual([stored.lines[1].is_qs, stored.lines[1].note, stored.lines[1].quantity], [true, "typed during the save", null]);
  assert.equal(await page.locator(".pr-gap").first().textContent(), "Missing: book");
  await fits("recipe");
  await shot("recipe");
  // Escape closes the side panel and goes to its line; Enter opens it again with the keyboard in it. The order buttons keep the keyboard.
  await page.keyboard.press("Escape");
  assert.ok(await page.locator("#prSide").isHidden());
  assert.equal(await focusText(), "Haridrā");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "prIngredient");
  await act("prev").focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.textContent(".pr-side h3"), "Line 1 of 2");
  assert.ok(await page.evaluate(() => !!document.activeElement.closest(".pr-side")));

  // Sending is stopped until every line has a book.
  await act("send").click();
  assert.equal(await page.locator(".pr-gaps li").count(), 2);
  await page.click("dialog footer button");
  for (const i of [0, 1]) {
    await page.locator("tr[data-line]").nth(i).click();
    await page.fill("#prBook", "text a");
    await page.press("#prBook", "Enter");
  }
  await page.dragAndDrop('tr[data-line="1"]', 'tr[data-line="0"]');
  await saved();
  assert.deepEqual(await page.locator("tr[data-line] .pr-link").allTextContents(), ["Haridrā", "Śuṇṭhī"]);

  // A lost connection keeps the change on screen, and the next save stores it.
  await page.evaluate(() => { window.__offline = true; });
  await page.fill('[data-line-field="reference_page"]', "12");
  await page.waitForFunction(() => document.getElementById("prSave").textContent === "Not saved");
  await page.evaluate(() => { window.__offline = false; });
  await page.fill('[data-line-field="reference_page"]', "123");
  await saved();
  stored = await page.evaluate(() => window.__db.recipes[2]);
  assert.ok(stored.lines.some((l) => l.reference_page === "123"));

  assert.deepEqual(errors, []);
}),
suite.test("sending, approving, reopening and history", async (t) => {
  const { page, errors, shot, tips, act, saved, as } = await openPage(t, { seed: seeded() });
  await page.click('tr[data-open="2"]');
  await page.waitForSelector(".pr-basis");
  // The sender cannot approve; another person can.
  await act("send").click();
  await page.waitForSelector(".pr-title .pr-pill--info");
  assert.ok(await act("approve").isDisabled());
  assert.equal(await page.locator(".pr-basis").count(), 0, "a recipe in review is read only");
  await as("person-b");
  await act("approve").click();
  await shot("approve");
  await page.click('dialog button[value="yes"]');
  await page.waitForSelector(".pr-title .pr-pill--success");
  assert.ok(await act("reopen").isDisabled(), "the approver cannot reopen");
  assert.equal(await page.locator(".pr-basis").count(), 0);

  await page.click('.pr-tabs a[href$="/text"]');
  await page.waitForSelector('[data-act="copy-text"]');
  assert.match(await page.textContent("#prTab"), /Each Capsule of 450 mg is processed out of:.*Curcuma sampleum \(Leaf\)/s);
  await shot("text");
  await tips("disclosed text");
  await page.locator(".pr-tip summary").first().click();
  await page.waitForSelector(".pr-tip p:popover-open");
  await shot("text-tip");
  await page.locator(".pr-tip summary").first().click();
  await page.evaluate(() => { navigator.clipboard.writeText = (text) => { window.__copied = text; return Promise.resolve(); }; });
  await act("copy-text").click();
  await page.focus("[data-text-as]:checked");
  await page.keyboard.press("ArrowRight");
  assert.match(await page.textContent("#prTab"), /Curcuma sampleum \(Lf\.\) Haridrā q\.s\.; Zingiber sampleum \(Rhizome\) Śuṇṭhī 90 mg\./);
  const first = await page.evaluate(() => window.__copied);
  await act("copy-text").click();
  const second = await page.evaluate(() => window.__copied);
  assert.deepEqual([first.split("\n").length, second.split("\n").length], [3, 2], "what is shown is what is copied");
  await shot("text-paragraph");
  // Arrow keys go from tab to tab.
  await page.focus(".pr-tabs [aria-current]");
  await page.keyboard.press("ArrowRight");
  await page.waitForSelector('[data-act^="see-"]');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "History");
  await page.keyboard.press("ArrowLeft");
  await page.waitForSelector('[data-act="copy-text"]');

  // Reopening needs a reason and the typed word.
  await as("person-a");
  await act("reopen").click();
  assert.ok(await page.isDisabled('dialog button[value="yes"]'));
  await page.fill("#prConfirm", "reopen");
  assert.ok(await page.isDisabled('dialog button[value="yes"]'));
  await page.fill("#prConfirm", "REOPEN");
  await page.click('dialog button[value="yes"]');
  await page.waitForSelector(".pr-title .pr-pill--warning");
  await page.click('.pr-tabs a[href$="/recipe"]');
  await page.locator("tr[data-line]").nth(1).click();
  await page.fill('[data-line-field="quantity"]', "75");
  await saved();
  await page.click('.pr-tabs a[href$="/history"]');
  await page.waitForSelector('[data-act^="see-"]');
  assert.match(await page.textContent("#prTab"), /Śuṇṭhī, quantity: 90 mg to 75 mg.*Reopened: Correction needed/s);
  await shot("history");

  assert.deepEqual(errors, []);
}),
suite.test("copying, a clash with another person, and removing a line", async (t) => {
  const { page, errors, shot, act, saved } = await openPage(t, { seed: seeded() });
  // Copy into another product, then leave at once: nothing is lost.
  await page.click('tr[data-open="1"]');
  await page.waitForSelector(".pr-basis");
  await act("copy-from").click();
  await page.fill("#prSource", "joint");
  await page.press("#prSource", "Enter");
  await page.click('dialog button[value="yes"]');
  await page.waitForFunction(() => document.querySelectorAll("tr[data-line]").length === 2);
  await page.click('[data-act="back"]');
  await page.waitForSelector('tr[data-open="1"]');
  const stored = await page.evaluate(() => window.__db.recipes);
  assert.equal(stored[1].lines.length, 2);
  assert.equal(new Set([...stored[1].lines, ...stored[2].lines].map((l) => l.id)).size, 4, "copied lines are new lines");
  assert.match(await page.textContent('tr[data-open="1"]'), /To check/);
  await shot("list");
  await page.setViewportSize({ width: 1000, height: 760 });
  await shot("tablet-list");
  await page.click('tr[data-open="2"]');
  await page.locator("tr[data-line]").first().click();
  await shot("tablet-recipe");
  await page.click('[data-act="back"]');
  await page.setViewportSize({ width: 1360, height: 800 });

  // Someone else saved in between: refused with a plain message.
  await page.click('tr[data-open="1"]');
  await page.waitForSelector(".pr-basis");
  await page.evaluate(() => { window.__db.recipes[1].row_version += 1; });
  await page.fill('[data-basis="basis_quantity"]', "20");
  await page.waitForFunction(() => /Someone else changed this recipe/.test(document.body.textContent));

  await page.reload();
  await page.locator("tr[data-line]").first().click();
  await act("remove").click();
  await page.click('dialog button[value="yes"]');
  await saved();
  assert.equal(await page.locator("tr[data-line]").count(), 1);

  assert.deepEqual(errors, []);
}),
suite.test("changing an ingredient, its regulations and the parts", async (t) => {
  const { page, errors, shot, fits, act } = await openPage(t);
  const toast = (text) => page.waitForFunction((s) => document.body.innerText.includes(s), text);
  const isSaved = () => page.waitForFunction(() => document.getElementById("prSave").textContent === "" && document.querySelector('[data-act="save-ingredient"]').disabled);
  const ingredient = (id) => page.evaluate((n) => window.__db.ing.find((i) => i.id === n), id);
  await page.click('.sasv-rail [data-nav="ingredients"]');
  await shot("ingredients");
  await page.click('tr[data-go="#ingredient/2"]');
  await page.waitForSelector(".pr-rows--names");
  assert.ok(await act("save-ingredient").isDisabled(), "nothing to save yet");

  // Names: a new main name takes the place of the old one; names for one part have their own.
  await page.click('[data-act="add-name"][data-type="MALAYALAM"]');
  await page.fill('[data-list="names"][data-at="1"][data-key="roman"]', "Maññaḷ");
  await page.fill('[data-list="names"][data-at="1"][data-key="native"]', "മഞ്ഞൾ");
  // Enter in a name adds the next one of that language.
  await page.press('[data-list="names"][data-at="1"][data-key="native"]', "Enter");
  assert.equal(await page.evaluate(() => `${document.activeElement.dataset.at} ${document.activeElement.dataset.key}`), "2 native");
  await page.fill('[data-list="names"][data-at="2"][data-key="native"]', "വരട്ടുമഞ്ഞൾ");
  await page.check('[data-list="names"][data-at="2"][data-key="main"]');
  assert.ok(!(await page.isChecked('[data-list="names"][data-at="1"][data-key="main"]')));
  await page.selectOption('[data-list="names"][data-at="2"][data-key="part_id"]', "1");
  assert.deepEqual([await page.isChecked('[data-list="names"][data-at="1"][data-key="main"]'), await page.isChecked('[data-list="names"][data-at="2"][data-key="main"]')], [true, true]);
  // Family: chosen from the list, or added when it is not there yet.
  await page.click("#prFamily");
  assert.deepEqual(await page.locator("#prFamily ~ .pr-combo li").allTextContents(), ["Sampleaceae"]);
  await page.fill("#prFamily", "Newaceae");
  assert.match(await page.textContent("#prFamily ~ .pr-combo"), /Add as a new family/);
  await page.press("#prFamily", "Enter");
  // List boxes are typed into: a wrong word changes nothing, Escape and leaving bring the choice back, a click also chooses.
  const habit = page.getByRole("combobox", { name: "Habit" });
  await habit.fill("zzz");
  await habit.press("Tab");
  assert.equal(await habit.inputValue(), "");
  await habit.fill("shr");
  await habit.press("Enter");
  assert.equal(await habit.inputValue(), "Shrub");
  await habit.click();
  await shot("list-open");
  // The open list stays with its box when the screen changes size, as when a phone keyboard opens.
  await page.setViewportSize({ width: 1200, height: 560 });
  await page.waitForFunction(() => { const list = document.querySelector(".pr-combo:popover-open"); const a = list?.getBoundingClientRect(); const b = list?.previousElementSibling.getBoundingClientRect(); return a && a.bottom <= innerHeight && Math.min(Math.abs(a.top - b.bottom), Math.abs(b.top - a.bottom)) < 6; }, null, { timeout: 4000 }).catch(async () => assert.fail(JSON.stringify(await page.evaluate(() => { const l = document.querySelector('.pr-combo:popover-open'); const r = (e) => e && [e.getBoundingClientRect().top, e.getBoundingClientRect().bottom]; return { list: r(l), box: r(l?.previousElementSibling), innerHeight, style: l?.style.cssText }; }))));
  await page.setViewportSize({ width: 1360, height: 800 });
  await page.locator(".pr-combo:popover-open li", { hasText: "Climber" }).click();
  assert.deepEqual([await habit.inputValue(), await page.locator(".pr-combo:popover-open").count()], ["Climber", 0]);
  await page.selectOption("[data-add-part]", "3");
  await page.click('[data-act="remove-part"][data-id="1"]');
  await toast("Rhizome is still used here by 1 name");
  await page.click('[data-act="remove-part"][data-id="2"]');
  await fits("ingredient");
  await shot("ingredient");
  await page.keyboard.press("Control+s");
  await isSaved();
  let stored = await ingredient(2);
  assert.deepEqual([stored.part_ids, stored.names.length, stored.malayalam_name, stored.family, stored.row_version], [[1, 3], 3, "മഞ്ഞൾ", "Newaceae", 2]);
  assert.equal(stored.habit, "Climber");

  // Typing in its own script fills the English letters.
  await page.click('[data-act="add-name"][data-type="TAMIL"]');
  const tamil = page.getByRole("region", { name: "Tamil names" });
  await tamil.locator('[data-key="native"]').last().fill("மஞ்சள்");
  assert.equal(await tamil.locator('[data-key="roman"]').last().inputValue(), "Mañcaḷ");
  await tamil.locator('[data-act="remove-row"]').last().click();

  // Stock items: one already linked elsewhere is refused at once.
  await page.click('.pr-tabs a[href$="/stock"]');
  for (const [typed, found] of [["sample powder", "Already linked"], ["dry rhizome", "RM071"]]) {
    await page.fill("#prStock", typed);
    await page.waitForFunction((s) => document.querySelector(".pr-combo")?.textContent.includes(s), found);
    await page.press("#prStock", "Enter");
  }
  assert.equal(await page.locator(".pr-rows--stock .pr-row").count(), 1);
  await shot("ingredient-stock");

  // Regulations: a refused one stays on screen, while the rest is stored.
  await page.click('.pr-tabs a[href$="/regulations"]');
  await act("add-regulation").click();
  await act("save-ingredient").click();
  await toast("Choose the regulation");
  await page.selectOption('[data-key="regulation_id"]', "2");
  await page.selectOption('[data-key="category_id"]', "6");
  await act("add-restriction").click();
  const rule = page.getByRole("combobox", { name: "Rule" });
  await rule.fill("");
  await rule.press("Tab");
  assert.equal(await rule.inputValue(), "Banned", "a needed choice cannot be emptied");
  await page.selectOption('[data-key="effect"]', "Quota");
  await act("save-ingredient").click();
  await toast("A quota or a condition must say");
  stored = await ingredient(2);
  assert.deepEqual([stored.stock_items.length, stored.regulations.length], [1, 0]);
  assert.equal(await page.textContent("#prSave"), "Not saved yet");
  await page.fill('[data-key="condition"]', "100 kg a year");
  await fits("regulations");
  await shot("ingredient-regulations");
  await act("save-ingredient").click();
  await isSaved();
  stored = await ingredient(2);
  assert.deepEqual(stored.regulations[0].restrictions, [{ activity: "Export", source: "Any", effect: "Quota", condition: "100 kg a year" }]);
  assert.equal(await page.evaluate(() => window.__db.ingSaves), 2, "the names are not stored again");

  // An ended regulation moves to the folded history.
  await page.fill('[data-key="effective_to"]', "2020-01-01");
  await act("save-ingredient").click();
  await isSaved();
  assert.equal(await page.textContent(".pr-history summary"), "History (1)");
  assert.ok(await page.locator('.pr-history [data-key="effective_to"]').isHidden());
  await page.click(".pr-history summary");
  await page.fill('[data-key="effective_to"]', "");
  await act("save-ingredient").click();
  await isSaved();

  // The boxes reach from edge to edge of their card on every screen, and the heading stays in view.
  await page.click('.pr-tabs a[href$="/names"]');
  for (const width of [2200, 1920, 1536, 1360, 1100, 800]) {
    await page.setViewportSize({ width, height: 800 });
    const gaps = await page.evaluate(() => [...document.querySelectorAll(".pr-form")].flatMap((form) => {
      const edge = form.getBoundingClientRect().right;
      const rows = Map.groupBy([...form.children], (el) => Math.round(el.getBoundingClientRect().top));
      return [...rows.values()].map((row) => Math.round(edge - Math.max(...row.map((el) => el.getBoundingClientRect().right))));
    }));
    assert.ok(gaps.length && gaps.every((g) => g <= 1), `${width}: ${gaps}`);
    await fits(`ingredient at ${width}`);
    await shot(`ingredient-${width}`);
  }
  await page.setViewportSize({ width: 1360, height: 500 });
  await page.evaluate(() => { document.getElementById("prMain").scrollTop = 9999; });
  assert.ok(await page.evaluate(() => { const a = document.querySelector('[data-act="save-ingredient"]').getBoundingClientRect(); return a.top >= document.getElementById("prMain").getBoundingClientRect().top && document.getElementById("prMain").scrollTop > 0; }), "Save stays in view");
  await page.setViewportSize({ width: 1360, height: 800 });

  // Leaving with a change asks first.
  await page.click('.pr-tabs a[href$="/names"]');
  await page.fill('[data-ing="notes"]', "x");
  await page.keyboard.press("Escape");
  await toast("There are changes that are not saved");
  assert.equal(await page.locator("dialog").count(), 0, "Escape never leaves unsaved changes");
  await act("close-ingredient").click();
  await page.click('dialog button[value=""].pr-btn:not(.pr-btn--icon)');
  assert.equal(await page.inputValue('[data-ing="notes"]'), "x");
  await act("close-ingredient").click();
  await page.click('dialog button[value="yes"]');
  await page.waitForSelector("#prRows");
  assert.match(await page.textContent('tr[data-go="#ingredient/2"]'), /Treaty Appendix II/);

  // Sorting by a heading, and going from one ingredient to the next in that order.
  await page.hover('tr[data-go="#ingredient/2"]');
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => new Set([...document.querySelectorAll("tr:hover > *")].map((c) => { const s = getComputedStyle(c); return `${s.backgroundColor} ${s.backgroundImage} ${s.boxShadow} ${s.filter}`; })).size), 1, "every column of the row under the pointer has one shade");
  const titles = () => page.locator("#prRows .c-name").allTextContents();
  await page.click('[data-sort="7"]');
  assert.deepEqual(await titles(), ["Śuṇṭhī", "Maññaḷ", "Sample salt"], "the most used first");
  await page.click('[data-sort="7"]');
  assert.deepEqual(await titles(), ["Sample salt", "Maññaḷ", "Śuṇṭhī"]);
  assert.equal(await page.getAttribute("th:last-child", "aria-sort"), "ascending");
  await page.click('tr[data-go="#ingredient/2"]');
  assert.equal(await page.textContent(".pr-pager span"), "2 of 3");
  await act("next-ingredient").click();
  await page.waitForFunction(() => document.querySelector(".pr-title h2").textContent === "Śuṇṭhī");
  assert.ok(await act("next-ingredient").isDisabled());
  await act("close-ingredient").click();
  await page.click('[data-sort="7"]');

  // A new one: a name is needed, and a refusal keeps what was typed.
  await act("new-ingredient").click();
  await page.fill("#prFamily", "sampleaceae");
  await page.press("#prFamily", "Tab");
  await act("save-ingredient").click();
  await toast("Give a scientific, chemical, common or trade name");
  await page.fill('[data-ing="common_name"]', "Refused");
  await act("save-ingredient").click();
  await toast("Refused is already in the list");
  await page.fill('[data-ing="common_name"]', "Sample honey");
  await page.fill('[data-ing="chemical_name"]', "Mercury (II) Oxide");
  await page.fill("#prProduct", "joint");
  await page.press("#prProduct", "Enter");
  await act("save-ingredient").click();
  await isSaved();
  assert.match(page.url(), /#ingredient\/\d+\/names$/);
  assert.equal(await page.textContent(".pr-title h2"), "Mercury (II) Oxide");
  assert.equal(await page.evaluate(() => window.__db.ing.at(-1).product_id), 2);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("prCount")?.textContent === "4 of 4");

  // Parts.
  await page.click('.sasv-rail [data-nav="parts"]');
  await act("new-part").click();
  await page.fill('dialog [name="name"]', "Leaf");
  assert.deepEqual(await page.locator("dialog .pr-field > span").allTextContents(), ["Part*", "Abbreviation", "Malayalam", "Malayalam (Romanized)"]);
  await page.fill('dialog [name="malayalam_native"]', "ഫല മജ്ജ");
  assert.equal(await page.inputValue('dialog [name="malayalam_roman"]'), "Phala majja");
  await page.fill('dialog [name="malayalam_roman"]', "ila");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  assert.match(await page.textContent("dialog footer"), /You have typed something here/, "Escape keeps a window in which something was typed");
  await page.click('dialog button[value="yes"]');
  await toast("This part is already in the list");
  assert.equal(await page.inputValue('dialog [name="malayalam_roman"]'), "ila", "what was typed is kept");
  await shot("part");
  await page.fill('dialog [name="name"]', "Young leaf");
  await page.click('dialog button[value="yes"]');
  await page.waitForFunction(() => document.getElementById("prCount").textContent === "4 of 4");
  await shot("parts");
  await page.locator("#prRows .pr-link").first().click();
  await page.keyboard.press("Escape");
  await page.waitForSelector("dialog", { state: "detached" });
  assert.deepEqual(errors, []);
}),
suite.test("phone width, view-only access and no access", async (t) => {
  const { page, errors, shot, fits, tips, act, as } = await openPage(t, { width: 390, height: 780, seed: seeded([LINES[0], { ...LINES[1], publication_id: null }]) });
  const named = async (where) => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.offsetParent && !b.matches("#homeBtn, .pr-link, .pr-sort, .pr-chip, [data-places], [data-place]") && (!b.querySelector("svg") || !b.getAttribute("aria-label") || b.innerText.trim())).map((b) => b.outerHTML.slice(0, 90))), [], `${where}: every button is a named icon`);
  const goTo = async (kind, label) => { await page.click(`[data-places="${kind}"]`); await page.locator("dialog [data-place]", { hasText: label }).click(); };
  await page.waitForSelector('[data-places="sections"]');
  await page.click('[data-places="sections"]');
  await shot("phone-places");
  await page.keyboard.press("Escape");
  await goTo("sections", "Ingredients");
  await page.waitForSelector('tr[data-go="#ingredient/2"]');
  await page.fill("#prSearch", "turmeric");
  assert.equal(await page.textContent("#prCount"), "1 of 3");
  await act("clear-search").click();
  await act("filters").click();
  await page.selectOption('[data-filter="missing"]', "sanskrit_name");
  assert.equal(await page.textContent("#prCount"), "1 of 3");
  await shot("phone-filters");
  await fits("filters on a phone");
  await act("close-filters").click();

  await fits("ingredients on a phone");
  await page.click('#prChips [data-chip=""]');
  await page.click('tr[data-go="#ingredient/2"]');
  await page.waitForSelector(".pr-rows--names");
  await fits("ingredient on a phone");
  await shot("phone-ingredient");
  await tips("ingredient on a phone");
  assert.ok(await page.locator(".pr-tabs").isHidden());
  await goTo("tabs", "Regulations");
  await page.waitForFunction(() => document.querySelector('[data-places="tabs"]').textContent.trim() === "Regulations");
  await act("add-regulation").click();
  await page.selectOption('[data-key="regulation_id"]', "2");
  await act("add-restriction").click();
  await fits("regulations on a phone");
  await named("regulations");
  await shot("phone-regulations");
  await act("close-ingredient").click();
  await page.click('dialog button[value="yes"]');
  await goTo("sections", "Products");
  await fits("list on a phone");
  await shot("phone-list");
  await tips("list on a phone");
  await page.click('tr[data-open="2"]');
  await page.waitForSelector(".pr-basis");
  await fits("recipe on a phone");
  await shot("phone-recipe");
  await goTo("tabs", "Disclosed text");
  await page.waitForSelector(".pr-plain");
  await fits("disclosed text on a phone");
  await tips("disclosed text on a phone");
  await page.locator(".pr-tip summary").first().click();
  await page.waitForSelector(".pr-tip p:popover-open");
  await shot("phone-text");
  await page.keyboard.press("Escape");
  await goTo("tabs", "Recipe");
  await tips("recipe on a phone");
  await named("recipe");
  await page.locator("tr[data-line]").first().click();
  await fits("line on a phone");
  await shot("phone-line");
  await act("remove").click();
  await named("window");
  await shot("phone-window");
  await page.keyboard.press("Escape");
  await page.waitForSelector("dialog", { state: "detached" });
  assert.ok(await page.locator("#prSide").isVisible(), "Escape closes only the window");

  // View-only access, and none.
  await as("viewer");
  await page.waitForSelector("tr[data-line]");
  assert.equal(await page.locator('[data-act="add"], [data-act="send"], [data-act="remove"]').count(), 0);
  await page.goto(page.url().replace(/#.*/, "#ingredient/2"));
  await page.waitForSelector(".pr-rows--names");
  assert.equal(await page.locator('#prMain :is([data-act="save-ingredient"], [data-act="add-name"], [data-act="remove-row"], input:enabled, select:enabled)').count(), 0);
  await as("nobody");
  await page.waitForSelector('[role="alert"]');
  assert.match(await page.textContent("#prMain"), /do not have permission/);
  assert.deepEqual(errors, []);
}),
]); });
