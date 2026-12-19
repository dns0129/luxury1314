import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const accountDir = path.join(root, "output", "demo_account");
const accountPreview = existsSync(path.join(accountDir, "owner.json"));
if (accountPreview && existsSync(path.join(root, ".env"))) process.loadEnvFile(path.join(root, ".env"));
Object.assign(process.env, {
  PORT: "3000",
  LISTEN_HOST: "127.0.0.1",
  DATA_DIR: accountPreview ? accountDir : path.join(root, "output", "手机快速上架预览"),
  INVENTORY_DEMO: "1",
  PATROL_DEMO: "1",
  DEMO_INTAKE_PI: accountPreview ? "1" : "0",
  SHOP_CATALOG: "1",
});
await import("../server.mjs");
