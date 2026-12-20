// Isolated check for princetires/snippets/pt-car-from-link.liquid (no browser needed).
// Run: node docs/checks/pt-car-from-link.check.mjs
// Runs the real <script> from snippets/pt-car-from-link.liquid in a fake window.
import fs from "node:fs"; import vm from "node:vm"; import assert from "node:assert/strict";
const file = process.argv[2] ?? new URL("../../princetires/snippets/pt-car-from-link.liquid", import.meta.url);
const src = fs.readFileSync(file, "utf8");
const js = /<script>([\s\S]*?)<\/script>/.exec(src)[1];
function visit(url) {
  const u = new URL(url);
  const store = {}; const replaced = [];
  const win = {
    location: { search: u.search, pathname: u.pathname, hash: u.hash },
    localStorage: { setItem: (k, v) => { store[k] = v; }, getItem: (k) => store[k] ?? null },
    history: { state: null, replaceState: (_s, _t, to) => replaced.push(to) },
  };
  win.window = win;
  vm.runInNewContext(js, { window: win, URLSearchParams, Date, JSON });
  const saved = store["pt-tire-search-vehicle"] ? JSON.parse(store["pt-tire-search-vehicle"]) : null;
  return { saved, replaced };
}
const next = new Date().getFullYear() + 1;
let r;
// 1. good car, size, other params kept
r = visit("https://princetires.ca/collections/tires?filter.v.availability=1&pt_year=2019&pt_make=Ford&pt_model=F-150&pt_trim=XLT&pt_size=LT275%2F65R18&utm_source=app#top");
assert.deepEqual({ ...r.saved, savedAt: undefined }, { year: "2019", make: "Ford", model: "F-150", trim: "XLT", tireSize: "LT275/65R18", sizes: ["LT275/65R18"], savedAt: undefined });
assert.deepEqual(r.replaced, ["/collections/tires?filter.v.availability=1&utm_source=app#top"]);
console.log("ok  saves a valid car with trim + size, strips only pt_ params");
// 2. no trim/size; spaces collapsed; dots + slashes allowed
r = visit("https://princetires.ca/collections/wheels?pt_bolt=6x139.7&pt_year=2021&pt_make=Mercedes-Benz&pt_model=%20C%20300%204MATIC%2F&pt_trim=");
assert.equal(r.saved.trim, ""); assert.equal(r.saved.model, "C 300 4MATIC/"); assert.equal(r.saved.sizes, undefined);
assert.deepEqual(r.replaced, ["/collections/wheels?pt_bolt=6x139.7"]);
console.log("ok  saves without trim/size, keeps pt_bolt");
// 3. next year ok, year after not
assert.ok(visit(`https://x.ca/?pt_year=${next}&pt_make=Honda&pt_model=Civic`).saved);
console.log("ok  next model year accepted");
const bad = {
  "year too old": "pt_year=1979&pt_make=Honda&pt_model=Civic",
  "year too new": `pt_year=${next + 1}&pt_make=Honda&pt_model=Civic`,
  "year not 4 digits": "pt_year=19&pt_make=Honda&pt_model=Civic",
  "year with letters": "pt_year=2O19&pt_make=Honda&pt_model=Civic",
  "missing model": "pt_year=2019&pt_make=Honda",
  "html in make": "pt_year=2019&pt_make=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E&pt_model=Civic",
  "quote in model": "pt_year=2019&pt_make=Honda&pt_model=Civic%22",
  "41 chars": `pt_year=2019&pt_make=Honda&pt_model=${"a".repeat(41)}`,
  "bad trim": "pt_year=2019&pt_make=Honda&pt_model=Civic&pt_trim=LX%3Cb%3E",
  "bad size": "pt_year=2019&pt_make=Honda&pt_model=Civic&pt_size=225-65-17",
  "ampersand": "pt_year=2019&pt_make=A%26B&pt_model=Civic",
};
for (const [name, q] of Object.entries(bad)) {
  r = visit(`https://princetires.ca/collections/tires?x=1&${q}`);
  assert.equal(r.saved, null, name);
  assert.deepEqual(r.replaced, ["/collections/tires?x=1"], name);
  console.log("ok  ignores " + name + " (and still cleans the address)");
}
// no pt params: nothing touched
r = visit("https://princetires.ca/collections/tires?ts_y=2019");
assert.equal(r.saved, null); assert.deepEqual(r.replaced, []);
console.log("ok  page without pt_ params is untouched");
console.log(`all ${4 + Object.keys(bad).length + 1} checks passed`);
