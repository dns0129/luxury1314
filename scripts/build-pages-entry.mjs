import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, "_site");
const origin = "https://luxury1314.onrender.com";
await rm(out, { recursive: true, force: true });
async function publishEntries(dir, route = "") {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      await publishEntries(path.join(dir, entry.name), route + entry.name + "/");
    } else if (entry.name === "index.html") {
      for (const prefix of ["", "mobile-preview/"]) {
        const dest = path.join(out, prefix, route);
        const url = origin + "/" + route;
        await mkdir(dest, { recursive: true });
        await writeFile(path.join(dest, "index.html"), `<!doctype html>
<html lang="zh-HK"><meta charset="utf-8"><title>1314 Luxury</title>
<script>location.replace(${JSON.stringify(url)} + location.search + location.hash)</script>
<meta http-equiv="refresh" content="0;url=${url}">
<a href="${url}">進入 1314 Luxury</a></html>\n`);
      }
    }
  }
}
await publishEntries(path.join(root, "public"));
