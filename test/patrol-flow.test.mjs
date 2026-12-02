import assert from "node:assert/strict";
import {test} from "node:test";
import {initialFlow,flowView,addCase,upsertCustomerInquiry,applyScan,importMessages,verifyLot,composeDraft,sendReport,followCase} from "../backend/patrol-flow.mjs";

function approve(s,id="tst-02",caseId="kelly-black") {
  return verifyLot(s,{lotId:id,revision:s.lots.find(l=>l.id===id).revision,caseId,status:"available",
    tradeAmount:138000,clientAmount:151000,currency:"HKD",priceType:"trade",condition:"附盒",
    availability:"12月3日門市預約",evidence:"內部原文 行家價13.8",photoNotes:"可補四角近照"}).lot;
}
function preview(s,lot,caseId="kelly-black") {
  return composeDraft(s,{caseId,lots:[{id:lot.id,revision:lot.revision}]}).draft;
}
const source = {id:"msg-sold",group:"尖沙咀手袋交流",author:"阿晴",time:"2026-12-01T15:00:00+08:00",text:"上晝嗰個已走"};
test("an imported update blocks an open client draft before AI scan, and a sold update never revives on replay",()=>{
  const s = initialFlow();
  const lot = approve(s);
  const draft = preview(s,lot);
  const event = {kind:"update",sourceId:source.id,lotId:lot.id,status:"sold",evidence:source.text};
  importMessages(s,[source]);
  assert.equal(lot.clientAmount,null);
  assert.throws(()=>sendReport(s,{caseId:"kelly-black",draftId:draft.id}),/變動/);
  applyScan(s,"kelly-black",{suggestions:[event],model:"test"});
  assert.equal(lot.status,"sold");
  const revision = lot.revision;
  applyScan(s,"kelly-black",{suggestions:[event],model:"test"});
  assert.equal(lot.revision,revision);
  assert.equal(lot.status,"sold");
  assert.deepEqual(importMessages(s,[source]),{added:0,duplicates:1});
});
test("fresh parsed candidates can be matched to an open inquiry, checked and booked without leaking internal evidence",()=>{
  const s=initialFlow();
  const c=addCase(s,{customer:"謝女士",product:"Lindy",request:"想要奶茶色",owner:"阿慧",required:"奶茶色",preferences:"全套"}).case;
  const m={...source,id:"new-offer",group:"新群",text:"Lindy 奶茶色 HK$45,000 成色佳"};
  importMessages(s,[m]);
  assert.match(c.notice,/新群/);
  applyScan(s,c.id,{suggestions:[{kind:"offer",sourceId:m.id,product:"Lindy",tradeAmount:45000,currency:"HKD",priceType:"trade",evidence:m.text}]});
  assert.equal(c.status,"review");
  const lot=s.lots.find(l=>l.sourceIds.includes(m.id));
  assert.throws(()=>preview(s,lot,c.id),/變動/);
  approve(s,lot.id,c.id);
  const d=preview(s,lot,c.id);
  assert.doesNotMatch(d.text,/45,000|13.8|138,000|阿慧|新群/);
  assert.match(d.text,/151,000/);
  assert.throws(()=>sendReport(s,{caseId:"chanel-flap",draftId:d.id}),/客戶不符/);
  assert.equal(sendReport(s,{caseId:c.id,draftId:d.id}).added,true);
  assert.equal(c.status,"sent");
  followCase(s,{caseId:c.id,owner:"阿慧",revision:c.revision,status:"booked",appointment:"2099-12-04T14:30:00+08:00"});
  assert.equal(c.status,"booked");
});
test("only a verified customer-specific amount can be sent and a duplicate cannot be quoted twice",()=>{
  const s=initialFlow(), lot=approve(s);
  lot.caseIds.push("chanel-flap");
  assert.throws(()=>preview(s,lot,"chanel-flap"),/變動/);
  const before=preview(s,lot);
  approve(s,lot.id,"chanel-flap");
  assert.throws(()=>sendReport(s,{caseId:"kelly-black",draftId:before.id}),/變動/);
  assert.throws(()=>verifyLot(s,{lotId:lot.id,revision:lot.revision,caseId:"kelly-black",status:"available",
    duplicateOf:"ctl-03",tradeAmount:100,clientAmount:200,currency:"HKD",priceType:"trade"}),/同貨/);
  const old=initialFlow([{id:"old",inquiryId:"kelly-black",customer:"陳小姐",text:"已發歷史",sentAt:source.time}]);
  assert.equal(old.reports[0].legacy,true);
  assert.throws(()=>sendReport(old,{caseId:"kelly-black",draftId:"old"}),/找不到/);
});

test("a sold notice in a confirmed repost group freezes the primary bag before scanning",()=>{
  const state=initialFlow(), buyer="kelly-black";
  const a=approve(state);
  const b=state.lots.find(l=>l.id==="ctl-03");
  verifyLot(state,{caseId:buyer,lotId:b.id,revision:b.revision,status:"pending",duplicateOf:a.id,duplicateConfirmed:true});
  assert.equal(b.duplicateConfirmed,true);
  const draft=preview(state,a);
  importMessages(state,[{...source,group:"中環寄賣同業會",author:"嘉敏",text:"頭先嗰隻比人買咗喇，唔使再約"}]);
  assert.equal(a.status,"pending");
  assert.throws(()=>sendReport(state,{caseId:buyer,draftId:draft.id}),/變動/);
});

test("public fields reject supplier prices and contacts, including product names and photo notes",()=>{
  const state=initialFlow(), lot=state.lots[0];
  const body={lotId:lot.id,caseId:"kelly-black",revision:lot.revision,status:"available",currency:"HKD",
    clientAmount:155000,tradeAmount:138000,priceType:"trade",condition:"附盒",availability:"明日下午"};
  for (const overwrite of [{condition:"齊盒。原報 HK$138,000，可議。"},
    {photoNotes:"尖沙咀手袋交流 阿晴稍後補相"}, {product:"Kelly 25，聯絡 6012 3456"},
    {availability:"私下聯絡 wa.me/85260123456"}])
    assert.throws(()=>verifyLot(state,{...body,...overwrite}),/對客欄位/);
  assert.equal(state.lots[0].availability.includes("今日"),false);
  assert.match(state.lots[0].availability,/2026-12-01/);
  verifyLot(state,body);
  assert.match(lot.availability,/^\d{4}-\d{2}-\d{2}下午/);
});
test("waiting-stock alerts distinguish the matching inquiry, recorded owner and group chatter",()=>{
  const state=initialFlow(), c=state.cases.find(c=>c.id==="picotin-18");
  const unrelated=addCase(state,{customer:"另一客人",owner:"另一店員",product:"Kelly 28",request:"黑色 Kelly 28"}).case;
  const a=approve(state), originalRevision=a.revision;
  importMessages(state,[{...source,id:"hello",text:"今日幾點開門？"}]);
  assert.equal(a.revision,originalRevision);
  assert.equal(c.notice,"");
  importMessages(state,[{...source,id:"picotin-in",text:"Picotin 18 金棕色有貨，HK$34,000"}]);
  assert.match(c.notice,new RegExp(c.owner));
  assert.match(c.notice,/可能配對/);
  assert.equal(unrelated.notice,"");
});
test("case follow-up requires current revision and valid future time for new bookings",()=>{
  const state=initialFlow(),item=state.cases[0];
  const body={caseId:item.id,status:"booked",owner:item.owner};
  assert.throws(()=>followCase(state,{...body,appointment:"2099-01-01T10:00:00+08:00"}),/已更新/);
  for (const appointment of ["2024-01-01T10:00:00+08:00","12月2日下午","2027-02-30T10:00:00+08:00"])
    assert.throws(()=>followCase(state,{...body,revision:item.revision,appointment}),/約看/);
});

const manualInput = {customer:"模擬客人",owner:"早班",product:"Kelly 25",request:"想比較兩款"};
const websiteInput = {conversationId:"website-01",messageId:"question-01",customer:"訪客一",
  productKey:"Hermès Kelly 25", product:"Hermès Kelly 25",request:"想問 Kelly 25 有沒有現貨？",
  time:"2026-12-02T08:00:00.000Z"};

test("legacy cases keep their origin, while purchase invitations are local workflow labels",()=>{
  const state = initialFlow();
  const older = state.cases[0];
  for (const k of ["category","priority","source"]) delete older[k];
  const snapshot = JSON.stringify(state);
  const [viewed] = flowView(state).cases;
  assert.deepEqual([viewed.category,viewed.priority,viewed.source],["inquiry","normal","legacy"]);
  assert.equal(JSON.stringify(state),snapshot);
  const edited = followCase(state,{caseId:older.id,revision:older.revision,category:"purchase_invite"}).case;
  assert.equal(edited.source,"legacy");
  assert.equal(edited.status,viewed.status);
  assert.equal(edited.owner,viewed.owner);
  const ordinary = addCase(state,manualInput).case;
  assert.deepEqual([ordinary.category,ordinary.priority,ordinary.source],["inquiry","normal","manual"]);
  const invitation = addCase(state,{...manualInput,category:"purchase_invite",priority:"high"}).case;
  assert.deepEqual([invitation.category,invitation.priority,invitation.source],["purchase_invite","high","manual"]);
  assert.equal(state.reports.length,0);
  assert.equal(state.messages.length,JSON.parse(snapshot).messages.length);
});

test("invalid case classification and forged origin leave the current state intact",()=>{
  const state = initialFlow();
  const item = addCase(state,manualInput).case;
  const before = JSON.stringify(state);
  for (const bad of [{source:"ai"},{source:"legacy"},{category:"other"},{priority:"critical"},{category:null}]) {
    assert.throws(()=>addCase(state,{...manualInput,...bad}));
    assert.throws(()=>followCase(state,{caseId:item.id,revision:item.revision,...bad}));
  }
  assert.throws(()=>upsertCustomerInquiry(state,{...websiteInput,priority:"?"}),/優先級/);
  assert.equal(JSON.stringify(state),before);
});

test("customer messages merge per conversation and item and preserve staff edits on later messages",()=>{
  const state = initialFlow();
  const original = upsertCustomerInquiry(state,websiteInput);
  const item = original.case;
  assert.deepEqual([original.created,original.duplicate,item.category,item.priority,item.source],[true,false,"received","normal","ai"]);
  const replay = upsertCustomerInquiry(state,{...websiteInput,productKey:"reclassified-name"});
  assert.equal(replay.case.id,item.id);
  assert.deepEqual([replay.created,replay.duplicate,item.customerMessages.length,item.revision],[false,true,1,1]);
  const supplement = {...websiteInput,messageId:"question-02",productKey:"Ｈermès   KELLY 25",priority:"urgent",request:"明天下午要帶去送禮。"};
  const merged = upsertCustomerInquiry(state,supplement);
  assert.deepEqual([merged.case.id,merged.created,merged.duplicate],[item.id,false,false]);
  assert.equal(item.priority,"urgent");
  assert.match(item.request,/明天下午/);
  followCase(state,{caseId:item.id,revision:item.revision,priority:"normal",category:"purchase_invite",owner:"晚班"});
  upsertCustomerInquiry(state,{...supplement,messageId:"question-03",request:"需要有原盒。"});
  assert.deepEqual([item.owner,item.priority,item.category,item.source],["晚班","normal","purchase_invite","ai"]);
  assert.deepEqual(item.customerMessages.map(m=>m.request),[websiteInput.request,supplement.request,"需要有原盒。"]);
  assert.equal(upsertCustomerInquiry(state,{...websiteInput,conversationId:"another-visitor"}).created,true);
  assert.equal(upsertCustomerInquiry(state,{...websiteInput,product:"Birkin 30",productKey:"birkin 30",messageId:"question-04"}).created,true);
});

test("replaying an event from a closed case does not re-open or double-book the customer's new inquiry",()=>{
  const state = initialFlow();
  const first = upsertCustomerInquiry(state,websiteInput).case;
  followCase(state,{caseId:first.id,revision:first.revision,status:"closed"});
  const closedRevision = first.revision;
  const old = upsertCustomerInquiry(state,websiteInput);
  assert.equal(old.duplicate,true);
  assert.equal(old.case.id,first.id);
  assert.deepEqual([first.status,first.revision],["closed",closedRevision]);
  const second = upsertCustomerInquiry(state,{...websiteInput,messageId:"new-inquiry"}).case;
  assert.notEqual(first.id,second.id);
  const oldAgain = upsertCustomerInquiry(JSON.parse(JSON.stringify(state)),websiteInput);
  assert.equal(oldAgain.case.id,first.id);
  assert.equal(oldAgain.duplicate,true);
  assert.throws(()=>followCase(state,{caseId:first.id,revision:first.revision,status:"waiting"}),/已有進行中/);
  assert.equal(first.status,"closed");
  assert.equal(second.customerMessages.length,1);
});

test("the scanner request stays under its input cap while each customer's full message survives",()=>{
  const state = initialFlow();
  const texts = ["找袋" + "原".repeat(2300),"👜".repeat(1199),"補充" + "訊".repeat(2350),"最後希望星期日到店"];
  const item = upsertCustomerInquiry(state,{...websiteInput,request:texts[0]}).case;
  for (let i=1;i<texts.length;i++) {
    upsertCustomerInquiry(state,{...websiteInput,messageId:"long-" + i,request:texts[i]});
    assert.ok(item.request.length <= 2400);
    assert.ok(item.request.isWellFormed());
  }
  assert.ok(item.request.startsWith("找袋"));
  assert.ok(item.request.endsWith(texts.at(-1)));
  assert.deepEqual(item.customerMessages.map(m=>m.request),texts);
});

test("a multi-product comparison uses the full key for matching even if the display label must be shortened",()=>{
  const state = initialFlow();
  const skus = Array.from({length:40},(_,i) => "DEMO-" + String(i+1).padStart(4,"0"));
  const request = "比較價錢：" + skus.join(" / ");
  const bundle = {...websiteInput,productKey:skus.join("+"),product:skus.join(" / "),request};
  const item = upsertCustomerInquiry(state,bundle).case;
  assert.ok(item.product.length <= 160);
  assert.ok(item.product.endsWith("…"));
  assert.equal(item.customerMessages[0].request,request);
  assert.equal(upsertCustomerInquiry(state,{...bundle,productKey:bundle.productKey.toLowerCase(),messageId:"same-set"}).case.id,item.id);
  const other = {...bundle,productKey:bundle.productKey + "+DEMO-9000",messageId:"another-set"};
  assert.equal(upsertCustomerInquiry(state,other).created,true);
});
