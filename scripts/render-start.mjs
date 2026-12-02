import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const dir = process.env.DATA_DIR;
if (!dir || !path.isAbsolute(dir)) throw Error("DATA_DIR must be an absolute path");
await mkdir(dir, { recursive: true });
for (const name of ["products-demo.sqlite", "service-cases-demo.sqlite"]) {
  const target = path.join(dir, name);
  try {
    await access(target);
    continue;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const seed = await readFile(new URL("../deploy/seed/" + name + ".gz", import.meta.url));
  await writeFile(target + ".tmp", gunzipSync(seed), { mode: 0o600 });
  await rename(target + ".tmp", target);
}
await import("../server.mjs");
