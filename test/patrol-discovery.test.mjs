import assert from "node:assert/strict";
import test from "node:test";
import {analyzeGroupMessages, parseGroupImport, readQuotedMoney} from "../backend/patrol-discovery.mjs";

const group = "九龍皮具現貨（模擬）";
const groupText = [
  "[01/12/2026, 09:41] 阿賢: 搵黑銀 Kelly 25，最好有盒。",
  "[01/12/2026, 09:43] 明姐: 放 Kelly 25 黑色銀扣，貨號 KW-71，同行 HK$13.8萬，四角微磨，齊盒。今日下午可睇。",
  "[01/12/2026, 09:48] 明姐: 另一隻 KW-710 係金扣，HK$130,000。",
  "[01/12/2026, 10:01] 明姐: KW-71 改價 HK$132,000。",
  "[01/12/2026, 10:03] 明姐: KW-71 已售。",
].join("\n");
const messages = parseGroupImport({group, text: groupText});
const inquiry = {product: "Hermès Kelly 25", request: "想搵黑銀 Kelly 25", required: "黑色銀扣", preferences: "有盒"};

test("WhatsApp import preserves authors, time, group and retry-stable source IDs", () => {
  assert.deepEqual(parseGroupImport({group, text: groupText.replaceAll("\n", "\r\n")}), messages);
  assert.equal(messages[0].time, "2026-12-01T01:41:00.000Z");
  assert.notEqual(parseGroupImport({group: "另一群", text: groupText})[0].id, messages[0].id);
  assert.match(messages[1].text, /四角微磨/);
  assert.throws(() => parseGroupImport({group, text: "沒有時間和發言者"}), TypeError);
  assert.throws(() => parseGroupImport({group, text: groupText.replace("01/12", "31/13")}), TypeError);
});

test("only explicit currency, units and complete local amounts can be carried forward", () => {
  assert.deepEqual(readQuotedMoney("13.8萬港元"), {tradeAmount:138000,currency:"HKD"});
  assert.deepEqual(readQuotedMoney("RMB 38.25k"), {tradeAmount:38250,currency:"CNY"});
  assert.deepEqual(readQuotedMoney("USD100.50"), {tradeAmount:100.5,currency:"USD"});
  for (const text of ["13.8", "13萬幾", "HK$13–14萬", "USD-10", "RMB 12,45", "HK$100.125"])
    assert.deepEqual(readQuotedMoney(text), {tradeAmount:null,currency:null});
});

test("model suggestions retain new evidence; sourcing cannot release goods or create a retail price", async () => {
  const events = [
    {kind:"offer",sourceId:"M2",product:"黑銀 Kelly 25",price:"HK$13.8萬",stockRef:"KW-71",priceType:"trade",
      condition:"四角微磨",availability:"今日下午可睇",status:"available"},
    {kind:"update",sourceId:"M4",product:"Kelly 25",price:"HK$132,000",stockRef:"KW-71",relatedSourceId:"M2"},
    {kind:"update",sourceId:"M5",stockRef:"KW-71",relatedSourceId:"M2",status:"sold"}
  ];
  const {suggestions} = await analyzeGroupMessages({messages, inquiry}, async input => {
    assert.deepEqual(input.inquiry.required,"黑色銀扣");
    assert.equal(input.context[1].author,"明姐");
    assert.equal(input.context[1].group,group);
    assert.equal(input.context[1].time,messages[1].time);
    return {output:JSON.stringify({events}),model:"fixture"};
  });
  assert.equal(suggestions.length,3);
  assert.deepEqual(suggestions.map(s=>s.tradeAmount),[138000,132000,null]);
  assert.deepEqual(suggestions.map(s=>s.status),["pending","pending","sold"]);
  assert.equal(suggestions[0].evidence,messages[1].text);
  assert.ok(suggestions.every(s=>!("clientAmount" in s)));
  assert.equal(suggestions[2].relatedSourceId,messages[1].id);
  assert.match(suggestions[0].availability,/群訊所述/);
});

test("fabricated sources, partial prices and ambiguous stock changes cannot acquire a target", async () => {
  const ask = {inquiry, messages, lots:[{id:"gold",product:"Kelly 25 金扣",stockRef:"KW-710",sourceIds:[messages[2].id]}]};
  const run = events => analyzeGroupMessages(ask, async () => ({model:"fixture",output:JSON.stringify({events})}));
  await assert.rejects(run([{kind:"offer",sourceId:"unknown"}]),{name:"PiQuoteError"});
  const {suggestions} = await run([
    {kind:"offer",sourceId:"M2",product:"Kelly 25",price:"HK$13"},
    {kind:"update",sourceId:"M4",lotId:"L1",stockRef:"KW-71"},
    {kind:"update",sourceId:"M5",relatedSourceId:"M3",stockRef:"KW-71",status:"sold"},
  ]);
  assert.deepEqual(suggestions,[]);
});

test("a second group forwarding the same reference is a review suggestion, never an update to the original", async () => {
  const forwarded=parseGroupImport({group:"跨區（模擬）",text:"[01/12/2026, 11:00] 珊姐: 轉發 Kelly 25 黑銀 KW-71，同行 HK$140,000。"});
  const lots=[{id:"bag-one",product:"Kelly 25 黑銀",stockRef:"KW-71",sourceIds:[messages[1].id]}];
  const run = (kind) => analyzeGroupMessages({inquiry,messages:[...messages,...forwarded],lots},async () => ({model:"fixture",
    output:JSON.stringify({events:[{kind,sourceId:"M6",product:"Kelly 25",stockRef:"KW-71",price:"HK$140,000",lotId:"L1"}]})}));
  assert.deepEqual((await run("update")).suggestions,[]);
  const [suggestion] = (await run("offer")).suggestions;
  assert.equal(suggestion.lotId,null);
  assert.equal(suggestion.duplicateOf,"bag-one");
});

test("a colloquial sale disposition needs an explicit bag reference; a sale question stays unconfirmed", async () => {
  const lot = {id:"kw-item",sourceIds:[messages[1].id],product:"Kelly 25",stockRef:"KW-71"};
  async function review(line) {
    const update = parseGroupImport({group,text:"[01/12/2026, 12:00] 明姐: "+line})[0];
    const {suggestions} = await analyzeGroupMessages({inquiry,messages:[messages[1],update],lots:[lot]},async () => ({
      model:"fixture",output:JSON.stringify({events:[{kind:"update",sourceId:"M2",lotId:"L1",stockRef:"KW-71",status:"sold"}]})
    }));
    return suggestions;
  }
  assert.equal((await review("KW-71 比人買咗喇，唔使再約。"))[0].status,"sold");
  assert.deepEqual(await review("頭先嗰隻比人買咗。"),[]);
  assert.equal((await review("KW-71 係咪比人買咗？"))[0].status,"pending");
});
