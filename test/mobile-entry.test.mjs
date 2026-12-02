import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const entry = readFileSync(new URL("../public/device-entry.js", import.meta.url), "utf8");

function visit(path, { phone = true, mobile = "./mobile/", keepHash = "", storage = new Map() } = {}) {
  const location = new URL(path, "https://store.example");
  let destination = null;
  location.replace = url => { destination = url.href; };
  const window = {};
  runInNewContext(entry, {
    URL, window, location, document: { currentScript: { dataset: { mobile, keepHash } } },
    matchMedia: () => ({ matches: phone }),
    sessionStorage: { getItem: name => storage.get(name), setItem: (name, value) => storage.set(name, value) },
  });
  return { destination, phoneLayout: window.useMobileSite() };
}

test("phone storefront and workspace preserve subpath, search and deep links", () => {
  const page = visit("/luxury1314/?source=share#item/H-001");
  assert.equal(page.destination, "https://store.example/luxury1314/mobile/?source=share#item/H-001");
  assert.equal(visit("/luxury1314/admin/").destination, "https://store.example/luxury1314/admin/mobile/");
  const studio = visit("/admin/#studio", { keepHash: "conversations studio" });
  assert.equal(studio.destination, null);
  assert.equal(studio.phoneLayout, true);
  assert.equal(visit("/admin/products/?sku=H-001", { mobile: "" }).phoneLayout, true);
  assert.equal(visit("/", { phone: false }).destination, null);
});

test("an explicit layout is carried into the next workspace module", () => {
  const storage = new Map();
  assert.equal(visit("/?view=desktop", { storage }).destination, null);
  assert.equal(visit("/admin/", { storage }).phoneLayout, false);
  assert.equal(visit("/admin/?view=mobile", { phone: false, storage }).destination,
    "https://store.example/admin/mobile/?view=mobile");
  assert.equal(visit("/admin/products/", { phone: false, mobile: "", storage }).phoneLayout, true);
});
