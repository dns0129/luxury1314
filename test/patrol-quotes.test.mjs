import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createQuoteReport, groups, inquiries, quotePatrolRecords } from "../backend/patrol-quotes.mjs";
import { demoRecords } from "../backend/patrol.mjs";

test("only selected matching quotes are reported to the original customer", () => {
  const inquiryId = inquiries[0].id;
  const {report} = createQuoteReport([], {inquiryId, quoteIds: ["tst-02"]});
  assert.equal(report.customer, "陳小姐");
  assert.match(report.text, /黑色銀扣/);
  assert.match(report.text, /HK\$138,000/);
  assert.doesNotMatch(report.text, /145,000|阿晴|尖沙咀手袋交流/);
  for (const body of [
    {inquiryId, quoteIds: ["kln-02"]}, {inquiryId, quoteIds: ["tst-01"]},
    {inquiryId, quoteIds: []}, {inquiryId, quoteIds: ["tst-02"], customer: "林小姐"},
    {inquiryId, quoteIds: ["tst-02"], amount: 1}, {inquiryId: "picotin-18", quoteIds: ["tst-02"]},
  ]) assert.throws(() => createQuoteReport([], body), TypeError);
  const both = createQuoteReport([], {inquiryId, quoteIds: ["ctl-03", "tst-02"]}).report;
  assert.deepEqual(createQuoteReport([both], {inquiryId, quoteIds: ["tst-02", "ctl-03"]}), {report: both, added: false});
});

test("demo routes enforce login, persist simultaneous sends once and keep real feeds separate", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "patrol-quotes-test-"));
  t.after(() => rm(dir, {recursive: true, force: true}));
  await writeFile(path.join(dir, "patrol-demo.json"), JSON.stringify(demoRecords));
  const env = {DATA_DIR: dir, ADMIN_PASSWORD: "local-integration-test", PATROL_DEMO: "1"};
  const previous = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  t.after(() => {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  Object.assign(process.env, env);
  async function localApi(instance) {
    const workspace = await import("../backend/workspace.mjs?" + instance);
    await workspace.initializeWorkspace();
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://localhost");
      workspace.handleAdmin(req, res, url).catch(err => workspace.json(res, err instanceof TypeError ? 400 : 500, {error: err.message}));
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    let cookie = "";
    async function request(route, body) {
      const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/admin" + route, {
        method: body ? "POST" : "GET", headers: {"content-type": "application/json", cookie},
        body: body && JSON.stringify(body),
      });
      if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
      return response;
    }
    assert.equal((await request("/patrol/quotes")).status, 401);
    assert.equal((await request("/patrol/chats")).status, 401);
    assert.equal((await request("/login", {username: "owner", password: env.ADMIN_PASSWORD})).status, 200);
    return request;
  }
  const api = await localApi("demo");
  const demo = await (await api("/patrol/quotes")).json();
  assert.equal(demo.groups.length, 3);
  assert.ok(demo.groups.every(g => g.messages.length >= 3));
  const feed = await (await api("/patrol")).json();
  assert.equal(feed.total, demoRecords.length + quotePatrolRecords.length);
  const search = await (await api("/patrol?q=" + encodeURIComponent(groups[0].name))).json();
  assert.equal(search.total, groups[0].messages.length);
  const body = {inquiryId: "kelly-black", quoteIds: ["tst-02"]};
  assert.equal((await api("/patrol/quotes/report", body)).status,409);
  assert.equal((await api("/patrol/quotes/draft", body)).status,409);
  const initial = await (await api("/patrol/flow")).json();
  const rawLot = initial.lots.find(l=>l.id==="tst-02");
  const caseId = "kelly-black";
  const verify = {lotId:rawLot.id,caseId,revision:rawLot.revision,tradeAmount:138000,currency:"HKD",priceType:"trade",
    clientAmount:149800,status:"available",condition:"附盒",availability:"12月2日可約",evidence:"同行原文"};
  const {lot} = await (await api("/patrol/flow/verify",verify)).json();
  assert.equal((await api("/patrol/flow/verify",verify)).status,409);
  const {draft} = await (await api("/patrol/flow/preview",{caseId,lots:[{id:lot.id,revision:lot.revision}],ai:false})).json();
  assert.match(draft.text,/149,800/);
  assert.doesNotMatch(draft.text,/138,000|同行原文/);
  // Upgrade a saved demo with approved stock and an unsent draft from the original nine-message edition.
  const flowPath = path.join(dir, "patrol-flow-demo.json");
  const saved = JSON.parse(await readFile(flowPath, "utf8"));
  saved.messages = saved.messages.filter(m => /^(?:tst|ctl|kln)-0[1-3]$/.test(m.id));
  assert.equal(saved.messages.length,9);
  await writeFile(flowPath, JSON.stringify(saved));
  const restored = await (await api("/patrol/flow")).json();
  const messageCount = groups.reduce((count,g) => count + g.messages.length,0);
  assert.equal(new Set(restored.messages.map(m => m.id)).size,messageCount);
  assert.deepEqual(restored.lots,saved.lots);
  assert.deepEqual(restored.cases,saved.cases);
  assert.deepEqual((await (await api("/patrol/flow")).json()).messages,restored.messages);
  const send = {caseId,draftId:draft.id};
  const results = await Promise.all([1,2].map(async()=> (await api("/patrol/flow/send",send)).json()));
  assert.equal(results.filter(r=>r.added).length,1);
  assert.deepEqual(results[0].report,results[1].report);
  // One visitor can ask about several products in the same conversation.
  const conversationId = "db02e926-b962-4a92-a5b5-1f84a5daa111";
  const user = id => ({id, role:"user", content:id});
  const assistant = (content,status="completed") => ({role:"assistant",content,status});
  const messages = [user("old"),assistant("old reply"),user("first"),assistant("first reply"),
    user("other product"),assistant("unrelated reply"),user("second"),assistant("incomplete reply","interrupted")];
  await writeFile(path.join(dir,"conversations",conversationId+".json"),JSON.stringify({id:conversationId,messages}));
  const snapshot = JSON.parse(await readFile(flowPath,"utf8"));
  snapshot.cases.push({...snapshot.cases[0],id:"case-excerpt",source:"ai",conversationId,
    customerMessages:["old","first","second"].map(messageId=>({messageId}))});
  await writeFile(flowPath,JSON.stringify(snapshot));
  const restarted = await localApi("restarted");
  const after = await (await restarted("/patrol/flow")).json();
  assert.equal(after.demoChat,true);
  const caseExcerpt = after.cases.find(c=>c.id === "case-excerpt").chatExcerpt;
  assert.deepEqual(caseExcerpt.map(m=>m.text),["first","first reply","second"]);
  assert.deepEqual(after.reports,[results[0].report]);
  const newThread = {group:"新群",text:"01/12/2026, 13:20 - 楊小姐: 測試全新款式 HK$59,000"};
  assert.equal((await (await api("/patrol/flow/import",newThread)).json()).added,1);
  assert.equal((await (await api("/patrol/flow/import",newThread)).json()).added,0);
  assert.equal((await (await api("/patrol?q="+encodeURIComponent("測試全新款式"))).json()).total,1);
  const chatResponse = await api("/patrol/chats");
  assert.equal(chatResponse.headers.get("cache-control"),"no-store");
  const {threads} = await chatResponse.json();
  const imported = threads.find(thread => thread.name === newThread.group);
  assert.equal(imported.messages.length,1);
  assert.equal(imported.messages[0].text,"測試全新款式 HK$59,000");
  assert.ok(!JSON.stringify(threads).includes("149,800"));
  const thread = threads.find(t => t.name === groups[0].name);
  const original = thread.messages[Math.floor(thread.messages.length / 2)];
  const getContext = async id => (await api("/patrol/chats?messageId=" + encodeURIComponent(id))).json();
  const context = await getContext(original.id);
  assert.deepEqual(context,{thread,focusId:original.id,demo:true});
  await api("/patrol/save-finding",{id:original.id});
  const findings = await (await api("/patrol?kind=found")).json();
  const savedRecord = findings.items.find(item=>item.originId === original.id);
  const savedContext = await getContext(savedRecord.id);
  assert.equal(savedContext.focusId,original.id);
  assert.equal(savedContext.thread.id,thread.id);
  assert.equal(savedContext.thread.messages.length,thread.messages.length);
  assert.equal((await api("/patrol/chats?messageId=missing-record")).status,404);
  process.env.PATROL_DEMO = "0";
  const real = await localApi("formal");
  assert.deepEqual(await (await real("/patrol/chats")).json(),{threads:[]});
  const formalFlow = await real("/patrol/flow");
  assert.equal(formalFlow.status,200);
  assert.deepEqual(await formalFlow.json(),{cases:[],lots:[],messages:[],reports:[],limited:true});
  assert.equal((await real("/patrol/flow/scan",{caseId:"missing"})).status,404);
  assert.equal((await real("/patrol/quotes")).status, 404);
  assert.equal((await real("/patrol/quotes/report", body)).status, 404);
  assert.equal((await (await real("/patrol")).json()).total, 0);
});
