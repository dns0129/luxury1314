import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentConfig, replyToCustomer } from "./backend/reply.mjs";
import { loadShopCatalog, shopCatalogSnapshot } from "./backend/shop-catalog.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, "public");
const port = Number(process.env.PORT) || 3014;

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw Object.assign(new Error("訊息過長"), { statusCode: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function validMessages(messages) {
  return Array.isArray(messages)
    && messages.length > 0
    && messages.length <= 40
    && messages.every(message => message && ["user", "assistant"].includes(message.role) && typeof message.content === "string")
    && messages.at(-1).role === "user"
    && messages.at(-1).content.trim()
    && messages.at(-1).content.length <= 1500;
}

async function serveFile(res, file) {
  const data = await fs.readFile(file);
  const type = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
  }[path.extname(file)] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
  res.end(data);
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/api/cs-test" && req.method === "GET") {
      await loadShopCatalog();
      const config = agentConfig();
      return json(res, 200, { aiReady: config.enabled, catalog: shopCatalogSnapshot().status });
    }
    if (url.pathname === "/api/cs-test/chat" && req.method === "POST") {
      const body = await readBody(req);
      if (!validMessages(body.messages)) return json(res, 400, { error: "訊息格式有誤" });
      const context = body.messages.slice(-20).map(({ role, content }) => ({ role, content: content.trim() }));
      while (context[0]?.role === "assistant") context.shift();
      const result = await replyToCustomer(context, body.channel === "whatsapp" ? "whatsapp" : "website");
      return json(res, 200, result);
    }
    let rel = path.posix.normalize(decodeURIComponent(url.pathname));
    if (rel === "/" || rel === "/cs-test") {
      res.writeHead(308, { Location: "/cs-test/" });
      return res.end();
    }
    if (rel === "/cs-test/") rel = "/cs-test/index.html";
    const file = path.normalize(path.join(publicDir, rel));
    if (!file.startsWith(publicDir + path.sep)) {
      res.writeHead(403);
      return res.end();
    }
    try {
      await serveFile(res, file);
    } catch (error) {
      if (error.code === "ENOENT") {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("找不到頁面");
      }
      throw error;
    }
  } catch (error) {
    if (!res.headersSent) json(res, error.statusCode || 500, { error: "服務暫時未能完成操作，請稍後再試。" });
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`1314 客服試聊：http://127.0.0.1:${port}/`);
});
