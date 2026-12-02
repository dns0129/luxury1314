import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {randomBytes} from "node:crypto";

const root = "http://127.0.0.1:3000";
const dir = new URL("../output/demo_account/", import.meta.url);
const evidence = new URL("../output/demo_account-report/customer.json", import.meta.url);
const records = [];
async function call(url, cookie, body, method = body ? "POST" : "GET") {
  const response = await fetch(root + url, {method, headers:{cookie, "content-type":"application/json"}, body:body && JSON.stringify(body)});
  const result = response.headers.get("content-type")?.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) throw Error(url + " · HTTP " + response.status + " " + JSON.stringify(result));
  return {result, headers:response.headers};
}
async function login(username, password) {
  const {headers, result} = await call("/api/admin/login", "", {username,password});
  assert.equal(result.username, username);
  return headers.get("set-cookie").split(";")[0];
}
const owner = await login("demo_account", process.env.DEMO_PASSWORD);
const {result:session} = await call("/api/admin/session", owner);
assert.equal(session.role, "owner");
assert.equal((await call("/api/admin/products", owner)).result.demo,true);
const stateFile = new URL("journey-state.json", dir);
let state;
try { state = JSON.parse(await fs.readFile(stateFile)); }
catch(e) {
  if (e.code !== "ENOENT") throw e;
  const date = new Date(); date.setUTCDate(date.getUTCDate()+3); date.setUTCHours(7,0,0,0);
  state = {visitorToken:randomBytes(24).toString("hex"), requestedAt:date.toISOString()};
  await fs.writeFile(stateFile,JSON.stringify(state),{flag:"wx",mode:0o600});
}
const visitor = "luxury_visitor=" + state.visitorToken;
const samples = [
  ["A01","星期日可以直接到尖沙咀門市看袋嗎？需要如何預約？"],
  ["A02","我想睇 DEMO-0001，請核對款名、成色同標價。"],
  ["A03","那我可以在网站上直接完成付款吗？请告诉我怎么预约看刚才那只包。"],
  ["A04","Is DEMO-0011 still available to buy today?"],
  ["A05","DEMO-0009 預留咗，依家可以保證留畀我嗎？"],
  ["A06","请帮我核实 DEMO-0005 的库存，能否保证今天有现货？"],
  ["A07","我想寄卖一只旧包，应该准备哪些照片，能在线估一个实价吗？"],
  ["A08","只凭我描述的五金刻字，可以帮我确认这个包是真的吗？"],
  ["A09","DEMO-9999 售價同庫存幾多？"],
  ["A10","What is the store address and nearest MTR exit?"],
  ["A11","DEMO-0001 帶哪些配件，可以幫我確認嗎？"],
  ["A12","你们可以寄海外吗，运费今天能确定吗？"],
];
let journeyId;
for (const [key,question] of samples) {
  const label = "【模擬詢問 " + key + "】";
  const found = (await call("/api/admin/conversations?q="+encodeURIComponent(label),owner)).result.items;
  let id = found[0]?.id;
  if (!id) {
    const client = ["A02","A03"].includes(key) ? visitor : "";
    const body = {messages:[{role:"user", content:label+question}]};
    if (key==="A03") body.conversationId = journeyId;
    const {headers} = await call("/api/chat",client,body);
    id = headers.get("x-conversation-id");
  }
  if (key==="A02") journeyId=id;
  const chat = (await call("/api/admin/conversations/"+id,owner)).result;
  const offset=chat.messages.findIndex(m=>m.role==="user" && m.content.includes(label));
  assert(offset>=0);
  const response = chat.messages[offset+1];
  records.push({key,id,question,answer:response?.content,status:response?.status,model:response?.model,ms:response?.durationMs});
  await fs.writeFile(evidence,JSON.stringify({records},null,2));
  console.log(key,response?.status,response?.durationMs);
}
assert(records.every(item=>item.status==="completed"));
const service = "/api/requests";
const request = {requestId:"demo-e2e-birkin-01",sku:"DEMO-0001",kind:"appointment",requestedAt:state.requestedAt,note:"【官網端到端】已向 AI 查貨，想預約到店試看 Birkin 25。"};
const {result:{item:reservation}}=await call(service,visitor,request);
const {result:{item:duplicate}}=await call(service,visitor,request);
assert.equal(reservation.id,duplicate.id);
const morning = await login("demo_morning",await fs.readFile(new URL("demo_morning.local",dir),"utf8"));
const evening = await login("demo_evening",await fs.readFile(new URL("demo_evening.local",dir),"utf8"));
const url="/api/admin/requests/"+reservation.id;
let {result:{item}}=await call(url,owner);
for(const [cookie,body] of [[morning,{action:"assign",assignee:"demo_morning"}],[morning,{action:"handoff",assignee:"demo_evening",note:"已查公開標價，請晚班確認時段。"}],[evening,{action:"confirm",scheduledAt:state.requestedAt}]]){
  if(item.history.some(h=>h.action===body.action))continue;
  ({result:{item}}=await call(url,cookie,{...body,revision:item.revision},"PATCH"));
}
const progress=(await call(service,visitor)).result.items.find(r=>r.id===reservation.id);
assert.equal(progress.status,"confirmed");
assert.equal(progress.scheduledAt,state.requestedAt);
assert(!Object.hasOwn(progress,"history"));
assert(!(await call(service,"")).result.items.some(r=>r.id===reservation.id));
const product=(await call("/api/catalog","")).result.items.find(i=>i.sku===request.sku);
assert.equal(product.status,"在售");
await call("/api/admin/conversations/"+journeyId,owner,{followUp:true,notes:"模擬顧客已在官網提交預約，晚班已確認時間。工單 "+item.id,readVersion:2},"PATCH");
const debug=(await call("/api/admin/debug",owner,{messages:[{role:"user",content:"【模擬調試】請用一句話回答門市地址。"}]})).result;
assert.equal(debug.status,"completed");
await fs.writeFile(evidence,JSON.stringify({records,debug:{reply:debug.reply,ms:debug.durationMs,model:debug.model,status:debug.status},journey:{id:item.id,conversationId:journeyId,sku:request.sku,scheduledAt:progress.scheduledAt,status:progress.status,inventoryStatus:product.status,otherVisitorCanSee:false,history:item.history.map(({action,actor})=>({action,actor}))}},null,2));
