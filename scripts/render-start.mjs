import { createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { access, link, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";

const dir = process.env.DATA_DIR;
if (!dir || !path.isAbsolute(dir)) throw Error("DATA_DIR must be an absolute path");
await mkdir(dir, { recursive: true, mode: 0o700 });

const seed = name => readFile(new URL("../deploy/seed/" + name, import.meta.url));

async function exists(file) {
  try { await access(file); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}

async function install(file, bytes, replace = false) {
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, bytes, { flag: "wx", mode: 0o600 });
    if (replace) await rename(temp, file);
    else await link(temp, file);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  } finally {
    await rm(temp, { force: true });
  }
}

async function initializeDemo() {
  const complete = path.join(dir, ".demo-seed-v2");
  if (await exists(complete)) return;

  const previous = {
    "products-demo.sqlite": "c63a6c92d8af7361fdeaf2a672d5bef3f344c49e1aa4410bea4f5ec9b3c84064",
    "service-cases-demo.sqlite": "3a286cec3082b8443639bbefbdf8109f41c70ad60875cc42915c0c23129996ec",
  };
  for (const [name, pristineHash] of Object.entries(previous)) {
    const file = path.join(dir, name);
    const present = await exists(file);
    if (present) {
      if (await exists(file + "-wal") || await exists(file + "-journal")) continue;
      const hash = createHash("sha256").update(await readFile(file)).digest("hex");
      if (hash !== pristineHash) continue;
    }
    await install(file, gunzipSync(await seed(name + ".gz")), present);
  }

  for (const name of ["patrol-demo.json", "patrol-flow-demo.json"]) {
    await install(path.join(dir, name), await seed(name));
  }
  const chats = path.join(dir, "conversations");
  await mkdir(chats, { recursive: true, mode: 0o700 });
  for (const chat of JSON.parse(await seed("conversations.json"))) {
    chat.visitorId = randomBytes(32).toString("hex");
    await install(path.join(chats, chat.id + ".json"), JSON.stringify(chat));
  }

  const staffFile = path.join(dir, "staff-demo.json");
  if (!(await exists(staffFile))) {
    const staff = [];
    for (const username of ["demo_morning", "demo_evening"]) {
      const loginFile = path.join(dir, username + ".local");
      await install(loginFile, randomBytes(24).toString("base64url"));
      const salt = randomBytes(16).toString("hex");
      const hash = scryptSync(await readFile(loginFile), salt, 64).toString("hex");
      staff.push({ username, enabled: true, salt, hash });
    }
    await install(staffFile, JSON.stringify(staff));
  }
  await install(complete, "2\n");
}

if (process.env.PATROL_DEMO === "1" && process.env.INVENTORY_DEMO === "1") {
  await initializeDemo();
}
await import("../server.mjs");
