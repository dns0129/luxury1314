import { createCaseService } from "./service-cases.mjs";

export function createRequestRoutes({ dataDir, demo, inventory, enabledUser, json, readBody, serialized }) {
  const cases = createCaseService({ dataDir, demo, loadProducts: () => inventory.list() });
  function photo(res, bytes) {
    res.writeHead(200, { "Content-Type":"image/jpeg", "Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff" });
    res.end(bytes);
  }
  return {
    async visitor(req, res, route, visitor) {
      if (route === "/api/requests" && req.method === "GET") return json(res, 200, await cases.publicList(visitor));
      if (route === "/api/requests" && req.method === "POST") {
        const body = await readBody(req, 8192);
        return serialized(async () => json(res, 201, await cases.publicCreate(visitor, body)));
      }
      const match = /^\/api\/requests\/([\w-]+)\/photo$/.exec(route);
      if (match && req.method === "GET") return photo(res, await cases.photo(match[1], visitor, false));
      return json(res, 404, {error:"找不到這張工作單"});
    },
    async admin(req, res, route, user) {
      const owner = user.role === "owner";
      const visible = item => owner || !item.assignee || item.assignee === user.username;
      if (route === "/requests" && req.method === "GET") {
        const sku = new URL(req.url, "http://localhost").searchParams.get("sku")?.trim().toUpperCase();
        const {items} = await cases.adminList();
        return json(res, 200, {items:items.filter(item => visible(item) && (sku === undefined || item.sku === sku))});
      }
      if (route === "/requests" && req.method === "POST") {
        const body = await readBody(req, 8192);
        if (!owner) {
          if (body.assignee && body.assignee !== user.username) return json(res, 403, {error:"請先建立自己的工作單，再交班"});
          body.assignee = user.username;
        }
        return serialized(async () => {
          if (body.assignee && !enabledUser(body.assignee)) return json(res, 400, {error:"請選擇在職店員"});
          return json(res, 201, await cases.adminCreate(body, user.username));
        });
      }
      const match = /^\/requests\/([\w-]+)(\/photo)?$/.exec(route);
      if (!match) return json(res, 404, {error:"找不到工作單"});
      const [, id, media] = match;
      if (req.method === "GET") {
        const {item} = await cases.adminGet(id);
        if (!visible(item)) return json(res, 404, {error:"找不到這張工作單"});
        if (!media) return json(res, 200, {item});
        return photo(res, await cases.photo(id, null, true));
      }
      if (req.method !== "PATCH" || media) return json(res, 405, {error:"不支援此操作"});
      const body = await readBody(req, 2200000);
      return serialized(async () => {
        const {item} = await cases.adminGet(id);
        if (!visible(item)) return json(res, 404, {error:"找不到工作單"});
        if (!owner && !item.assignee && (body.action !== "assign" || body.assignee !== user.username))
          return json(res, 403, {error:"請先認領工作單"});
        if (["assign","handoff"].includes(body.action) && !enabledUser(body.assignee))
          return json(res, 400, {error:"請選擇在職店員"});
        return json(res, 200, await cases.adminUpdate(id, body, user.username));
      });
    },
  };
}
