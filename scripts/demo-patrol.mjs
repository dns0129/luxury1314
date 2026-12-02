import assert from "node:assert/strict";
import {mkdir, readFile, rename, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {readQuotedMoney} from "../backend/patrol-discovery.mjs";

const base = "http://127.0.0.1:3000";
const evidenceDir = fileURLToPath(new URL("../output/demo_account-report/", import.meta.url));
const evidenceFile = evidenceDir + "/patrol.json";
const customerReportFile = evidenceDir + "/模拟客人报价单.txt";
const startedAt = new Date().toISOString();
const notes = {startedAt, stages: [], failures: [], data: {}};
let cookie = "";
let verifiedDemo = false;

async function request(route, body) {
  const response = await fetch(base + "/api/admin" + route, {
    method: body === undefined ? "GET" : "POST",
    headers: {"content-type": "application/json", origin: base, cookie},
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10 * 60_000),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(route + " HTTP " + response.status + " " + payload.error);
  if (route === "/login") cookie = response.headers.getSetCookie()[0].split(";")[0];
  return payload;
}
async function save() {
  await mkdir(evidenceDir, {recursive:true});
  const temp = evidenceFile + "." + process.pid + ".tmp";
  await writeFile(temp, JSON.stringify(notes,null,2) + "\n");
  await rename(temp, evidenceFile);
}
async function stage(name, run) {
  const start = Date.now();
  try {
    const value = await run();
    notes.stages.push({name, status:"passed", elapsedMs:Date.now()-start, value});
    return value;
  } catch (error) {
    const detail = {name, status:"failed", elapsedMs:Date.now()-start, error:error.message};
    notes.failures.push(detail);
    notes.stages.push(detail);
    return null;
  } finally {
    await save();
    console.log(name + " " + notes.stages.at(-1).status);
  }
}
const prefix = "巡查演示";
const product = "Lindy 26 黑色銀扣";
const customer = prefix + "客戶・林";
const positive = {customer, product, owner:"演示採購員", required:"26 號、黑色、銀扣",
  request:"請代找兩件 Lindy 26 黑色銀扣，比較成色、配件和可看貨時間。", preferences:"齊盒優先"};
const missing = {customer:prefix+"客戶・許", product:"Bolide 31 橙色金扣", required:"31 號、橙色、金扣",
  request:"找橙色金扣 Bolide 31；請先確認有貨再報。", owner:"演示採購員"};
const group = prefix + "・採購交流";
const groupLines = [
  ["演示甲","Lindy 26 黑色銀扣，現貨，貨號 DM-L26-A。同行價 HK$48,000。九成新，附盒及塵袋。下午可預約。"],
  ["演示乙","Lindy 26 黑色銀扣，現貨，貨號 DM-L26-B。同行價 HK$51,500。近全新，齊盒。上午可預約。"],
  ["演示丙","有客求購 Lindy 26 黑色銀扣，預算 HK$49,000，誰有貨？"],
  ["演示丁","Lindy 26 黑色金扣，貨號 DM-L26-X。同行價 HK$47,000，附袋。"],
  ["演示乙","多謝，下午見。"],
];
const groupText = groupLines.map(([author,text],i) => "[01/12/2026, 17:0" + i + ":00] " + author + ": " + text).join("\n");
const bagNames = ["Lindy 26","Picotin 18","Kelly 28","Classic Flap","Lady Dior","Evelyne TPM","Speedy 25","Puzzle Small"];
function sampleRecords() {
  const channels = ["whatsapp","instagram","wechat","peer"];
  return Array.from({length:192},(_,index) => {
    const thread = Math.floor(index / 8), turn = index % 8;
    const channel = channels[thread % 4], name = bagNames[thread % bagNames.length];
    const dialogue = [
      "想問 "+name+" 有甚麼顏色可選？","目前整理了兩件樣本，可先告知偏好。",
      "偏好中性色，可以看四角嗎？","可以，會安排補拍四角及五金。",
      "是否附有原裝塵袋？","資料表已登記塵袋，提貨前再核對。",
      "請留意週末的看貨時段。","已記下週末偏好，會由店員確認時間。",
    ];
    return {externalId:"demo-patrol-inbox-" + (index+1),channel,kind:turn % 2 ? "outgoing" : "incoming",
      sourceType:"private_message",demo:true,isPeer:channel !== "whatsapp",
      title:name+"・"+["款式","成色","配件","預約"][Math.floor(turn/2)],content:dialogue[turn],
      contact:prefix+"聯絡人 "+String(thread+1).padStart(2,"0"),author:"",
      occurredAt:new Date(Date.UTC(2026,10,26+thread%6,1+Math.floor(thread/6),turn*4)).toISOString()};
  });
}
const flow = (op,body) => request("/patrol/flow"+(op ? "/"+op : ""),body);
async function ensureCase(body) {
  const old = (await flow()).cases.find(row => row.customer === body.customer && row.product === body.product);
  return old || (await flow("case",body)).case;
}
function sourceIds(flowState) {
  return groupLines.map(([,text])=>{
    const source = flowState.messages.filter(m => m.group === group && m.text === text);
    assert.equal(source.length,1);
    return source[0].id;
  });
}
async function main() {
  assert(process.env.DEMO_PASSWORD,"Set DEMO_PASSWORD for the local demo account");
  const auth = await request("/login",{username:"demo_account",password:process.env.DEMO_PASSWORD});
  assert.equal(auth.username,"demo_account"); assert.equal(auth.role,"owner");
  assert.equal((await request("/patrol")).demo,true);
  let previous;
  try { previous=JSON.parse(await readFile(evidenceFile,"utf8")); } catch (e) { if (e.code!=="ENOENT") throw e; }
  const existingState=await flow();
  const completed = existingState.reports.find(r=>r.customer===customer && r.model && r.id===previous?.data?.report?.id);
  if (completed && previous?.complete) {
    assert(existingState.cases.some(c=>c.id===completed.caseId && c.status==="booked"));
    await writeFile(customerReportFile, completed.text + "\n");
    console.log("Verified previously completed model report " + completed.id);
    return;
  }
  verifiedDemo = true;
  if (previous?.startedAt) {
    notes.previousRuns=[...(previous.previousRuns || []),{
      startedAt:previous.startedAt, finishedAt:previous.finishedAt, stages:previous.stages, failures:previous.failures,
      seeded:previous.data.seeded, groupImport:previous.data.groupImport, scanMessageCount:previous.data.scanMessageCount, positiveScan:previous.data.positiveScan,
    }];
  }
  const records = sampleRecords();
  const seeded = await request("/patrol/import",{records});
  const repeat = await request("/patrol/import",{records});
  assert.deepEqual(repeat,{added:0,duplicates:records.length});
  const contactQuery=encodeURIComponent(prefix+"聯絡人 01");
  const selected=(await request("/patrol?kind=incoming&q="+contactQuery)).items.find(row=>row.externalId==="demo-patrol-inbox-1");
  assert(selected);
  await request("/patrol/save-finding",{id:selected.id});
  assert.equal((await request("/patrol/save-finding",{id:selected.id})).added,false);
  const c = await ensureCase(positive), absent = await ensureCase(missing);
  for (const [i,name] of bagNames.entries())
    await ensureCase({customer:prefix+"排隊 "+(i+1),product:name,required:"",preferences:"先核對成色及配件",
      request:"想了解 "+name+" 現貨及可看貨時間，請先整理資料。",owner:i%2?"演示採購員":"演示店員"});
  const imported = await flow("import",{group,text:groupText,order:"dmy",timezone:"+08:00"});
  const again = await flow("import",{group,text:groupText,order:"dmy",timezone:"+08:00"});
  assert.deepEqual(again,{added:0,duplicates:groupLines.length});
  const snapshot = await flow(), ids = sourceIds(snapshot);
  const {threads} = await request("/patrol/chats");
  const mine = threads.filter(t=>t.name.startsWith(prefix+"聯絡人 "));
  assert.equal(mine.length,24);
  assert.equal(mine.reduce((n,t)=>n+t.messages.length,0),192);
  notes.data={seeded, duplicateImport:repeat, inboxThreads:mine.length, inboxMessages:192,
    group,groupMessages:groupLines.length,groupImport:imported,duplicateGroupImport:again, casesSeeded:10,
    scanMessageCount:snapshot.messages.length,sourceIds:ids, positiveCase:c.id,negativeCase:absent.id, savedFinding:selected.id};
  await save();
  const scan = await stage("來源巡查與逐筆比對",async()=>{
    const last=previous?.data?.positiveScan;
    const reuse=last?.model && previous.data.positiveCase===c.id && previous.data.scanMessageCount===snapshot.messages.length &&
      last.eligible.every(row=>snapshot.lots.some(l=>l.id===row.id && l.caseIds.includes(c.id)));
    const result = reuse ? {model:last.model, matched:last.matched, reusedRun:previous.startedAt} : await flow("scan",{caseId:c.id});
    assert(result.model);
    const state = await flow();
    const matched = state.lots.filter(l=>l.caseIds.includes(c.id));
    const eligible = reuse ? last.eligible : matched.map(l=>({id:l.id,sourceIds:l.sourceIds,tradeAmount:l.tradeAmount,currency:l.currency}));
    notes.data.positiveScan={...result,eligible};
    assert.equal(eligible.length,2);
    for (const [i,amount] of [48000,51500].entries()) {
      const row = eligible.find(l=>l.sourceIds.includes(ids[i]));
      assert(row);
      const source=state.messages.find(m=>m.id===ids[i]);
      const tokens=source.text.match(/HK\$[0-9,]+/g);
      assert.equal(tokens?.length,1);
      assert.deepEqual(readQuotedMoney(tokens[0]),{tradeAmount:amount,currency:"HKD"});
      if (row.tradeAmount!==null || row.currency!==null) {
        assert.equal(row.tradeAmount,amount); assert.equal(row.currency,"HKD");
      }
    }
    notes.data.positiveScan.amountsAutomaticallyResolved=eligible.filter(l=>l.tradeAmount!==null).length;
    notes.data.positiveScan.sourceConfirmedAmounts=[48000,51500];
    return notes.data.positiveScan;
  });
  if (scan) {
    await stage("模擬核貨、AI 報告及模擬收件箱",async()=>{
      const saved = (await flow()).reports.find(r=>r.caseId===c.id && r.model);
      let report = saved;
      if (!saved) {
        const lots = [];
        for (const [i,amount] of [48000,51500].entries()) {
          const row=(await flow()).lots.find(l=>l.caseIds.includes(c.id) && l.sourceIds.includes(ids[i]));
          const condition=["九成新，附盒及塵袋","近全新，齊盒"][i];
          const {lot}=await flow("verify",{lotId:row.id,revision:row.revision,caseId:c.id,status:"available",product,
            tradeAmount:amount,currency:"HKD",clientAmount:amount+4000,priceType:"trade",condition,
            availability:["下午可預約","上午可預約"][i],verificationSource:"peer",evidence:groupLines[i][1]});
          lots.push({id:lot.id,revision:lot.revision});
        }
        const {draft}=await flow("preview",{caseId:c.id,lots,ai:true});
        assert(draft.model); assert.match(draft.text,/HK\$52,000/); assert.match(draft.text,/HK\$55,500/);
        assert.doesNotMatch(draft.text,/48,000|51,500|同行價|DM-L26-|演示甲|演示乙|採購交流/);
        report = (await flow("send",{caseId:c.id,draftId:draft.id})).report;
        assert.equal((await flow("send",{caseId:c.id,draftId:draft.id})).added,false);
      }
      const record = (await flow()).cases.find(row=>row.id===c.id);
      if (record.status!=="booked") await flow("follow",{caseId:c.id,revision:record.revision,status:"booked",owner:record.owner,
        appointment:new Date(Date.now()+72*3600000).toISOString().replace(/\.\d{3}Z$/,"Z")});
      const latest=await flow();
      assert.equal(latest.cases.find(r=>r.id===c.id).status,"booked");
      assert.equal(latest.reports.filter(r=>r.id===report.id).length,1);
      await writeFile(customerReportFile, report.text + "\n");
      notes.data.report=report;
      return {reportId:report.id,model:report.model,status:"booked",amounts:[52000,55500],delivery:"local-simulated-inbox"};
    });
  }
  await stage("無貨詢價巡查",async()=>{
    const past = previous?.stages?.find(s=>s.name==="無貨詢價巡查" && s.status==="passed");
    const reuse=past && previous.data.negativeCase===absent.id && previous.data.scanMessageCount===snapshot.messages.length;
    const result=reuse ? {...past.value,reusedRun:previous.startedAt} : await flow("scan",{caseId:absent.id});
    assert(result.model); assert.equal(result.matched,0);
    assert.equal((await flow()).cases.find(row=>row.id===absent.id).status,"waiting");
    return result;
  });
  notes.finishedAt=new Date().toISOString();
  notes.complete=notes.failures.length===0 && Boolean(notes.data.report);
  await save();
  if (!notes.complete) process.exitCode=1;
}
main().catch(async err=>{
  console.error(err.message);
  notes.failures.push({name:"準備或驗證",error:err.message});
  notes.finishedAt=new Date().toISOString();
  if (verifiedDemo) await save();
  process.exitCode=1;
});
