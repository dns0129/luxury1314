import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const site = path.join(root, "_site");
const prefix = process.argv[2] ?? "/luxury1314";
if (!/^(?:\/[a-zA-Z0-9_.-]+)?$/.test(prefix) || ["/.", "/.."].includes(prefix)) {
  throw new Error("Expected a GitHub Pages repository base path");
}
const templates = path.join(root, "pages/mobile-preview");
const output = path.join(site, "mobile-preview");
const base = prefix + "/mobile-preview";

// Only the reviewed, read-only preview belongs in this part of the Pages artifact.
await rm(output, { recursive: true, force: true });
async function copyPreview(folder = "") {
  await mkdir(path.join(output, folder), { recursive: true });
  for (const entry of await readdir(path.join(templates, folder), { withFileTypes: true })) {
    const name = path.join(folder, entry.name);
    if (name === "admin/requests" || name === "admin/products/handoffs.js") continue;
    if (entry.isDirectory()) {
      await copyPreview(name);
      continue;
    }
    if (!entry.isFile() || !/\.(html|css|js|svg|json)$/.test(name)) {
      throw new Error("Unexpected preview file: " + name);
    }
    const admin = name.startsWith("admin/");
    let content = await readFile(path.join(admin ? site : templates, name), "utf8");
    if (admin && (name.endsWith(".html") || name === "admin/workspace-shell.js" || name.endsWith(".json"))) {
      const absolute = /(["'])(\/[^"']*)/g;
      content = content.replace(absolute, (match, quote, url) => {
        const local = prefix && url.startsWith(prefix + "/") ? url.slice(prefix.length) : url;
        return /^\/(?:$|admin\/|img\/)/.test(local) ? quote + base + local : match;
      });
    }
    if (name.endsWith(".html") && !/<html\b[^>]*\bdata-pages-preview\b/.test(content)) {
      throw new Error("Missing read-only preview marker: " + name);
    }
    await writeFile(path.join(output, name), content.replaceAll("/__PHONE_PREVIEW__", base));
  }
}
await copyPreview();
for (const asset of ["metrics-charts.js", "metrics-charts.css", "home-views.css", "message-summary.css", "whatsapp-dock.css"]) {
  await cp(path.join(site, "admin", asset), path.join(output, "admin", asset));
}
await cp(path.join(site, "img"), path.join(output, "img"), { recursive: true });
await cp(path.join(site, "live.json"), path.join(output, "live.json"));

for (const [document, destination] of [
  ["index.html", "mobile/"],
  ["admin/index.html", "admin/mobile/"],
  ["admin/products/index.html", "admin/products/"],
  ["admin/patrol/index.html", "admin/patrol/"],
]) {
  const filename = path.join(site, document);
  const html = await readFile(filename, "utf8");
  if (html.includes("device-entry.js")) continue;
  const viewport = /<meta\b[^>]*name="viewport"[^>]*>/;
  if (!viewport.test(html)) throw Error("Missing viewport in " + document);
  const script = '<script src="' + base + '/device-entry.js" data-mobile="' + base + '/' + destination + '"></script>';
  await writeFile(filename, html.replace(viewport, match => match + "\n    " + script));
}
