import assert from "node:assert/strict";
import {once} from "node:events";
import {createServer} from "node:http";
import test from "node:test";
import {extractIntakeFinance, validateIntakeFinanceEntry} from "../backend/intake-finance.mjs";

const settings = {enabled: true, model: "fixture-vision", apiKey: "fixture-only"};
const document = {
  mimeType: "image/png",
  bytes: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF9kAAAAASUVORK5CYII=", "base64"),
};
const row = {type: "invoice_total", amount: "12300.5", currency: "HKD", evidence: "發票合計 HK$12,300.50"};
const reply = (data, finish = "stop") => ({
  choices: [{finish_reason: finish, message: {content: JSON.stringify(data)}}],
});
function extract(response, source = document, config = settings) {
  const client = {chat: {completions: {create: async () => response}}};
  return extractIntakeFinance(source, config, {client});
}

test("the configured SDK sends only the selected private file and uses the configured model", async t => {
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    calls.push({url: req.url, body: JSON.parse(Buffer.concat(chunks))});
    res.writeHead(200, {"Content-Type": "application/json"});
    res.end(JSON.stringify(reply({entries: [row, row]})));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const config = {...settings, baseURL: "http://127.0.0.1:" + server.address().port + "/v1",
    systemPrompt: "customer service script", extraParams: {tools: [{name: "irrelevant"}]}};
  const result = await extractIntakeFinance(document, config);
  assert.deepEqual(result, {entries: [{...row, amount: "12300.50"}]});
  const pdf = {mimeType: "application/pdf", bytes: Buffer.from("%PDF-1.4\n% synthetic input for transport test\n%%EOF")};
  await extractIntakeFinance(pdf, config);
  assert.equal(calls.length, 2);
  for (const {url, body} of calls) {
    assert.equal(url, "/v1/chat/completions");
    assert.equal(body.model, config.model);
    assert.equal(body.stream, false);
    assert.equal(body.tools, undefined);
    assert.equal(body.messages.length, 2);
    assert.equal(body.messages[0].role, "system");
    assert.notEqual(body.messages[0].content, config.systemPrompt);
    assert.equal(body.messages[1].content.length, 2);
  }
  assert.deepEqual(calls[0].body.messages[1].content[1], {
    type: "image_url", image_url: {url: "data:image/png;base64," + document.bytes.toString("base64")},
  });
  assert.deepEqual(calls[1].body.messages[1].content[1], {type: "file",
    file: {filename: "document.pdf", file_data: "data:application/pdf;base64," + pdf.bytes.toString("base64")},
  });
});

test("confirmed entries retain exact amounts, ISO currency precision and reviewer notes", () => {
  assert.deepEqual(validateIntakeFinanceEntry({...row, evidence: "  店員已核對原單  "}), {
    ...row, amount: "12300.50", evidence: "店員已核對原單",
  });
  for (const [currency, input, output] of [
    ["JPY", "12300", "12300"], ["KWD", "0.001", "0.001"], ["TWD", "10", "10.00"],
    ["HKD", "999999999999.99", "999999999999.99"],
  ]) {
    assert.equal(validateIntakeFinanceEntry({...row, currency, amount: input}).amount, output);
  }
  for (const changes of [
    {amount: 123}, {amount: "0"}, {amount: "-1"}, {amount: "123.456"}, {amount: "1e6"},
    {amount: "12,300.50"}, {amount: "1234567890123"}, {currency: "JPY", amount: "1.2"},
    {currency: "XXX"}, {currency: "ZZZ"}, {currency: "hkd"}, {type: "quote"}, {evidence: " "},
    {evidence: "x".repeat(401)}, {evidence: "note\0"}, {confirmed: true},
  ]) assert.throws(() => validateIntakeFinanceEntry({...row, ...changes}), {statusCode: 400});
});

test("recognition accepts empty results and common complete printed money formats", async () => {
  assert.deepEqual(await extract(reply({entries: []})), {entries: []});
  for (const [currency, amount, evidence] of [
    ["HKD", "12300.50", "發票總額：港幣１２，３００．５０"],
    ["EUR", "2345.60", "Total : 2 345,60 EUR"],
    ["CNY", "100.00", "總計 100 人民幣"], ["JPY", "3000", "領収金額 JPY 3,000"],
    ["HKD", "0.05", "總計 HK$0.05"], ["CHF", "12300.50", "Total CHF 12’300.50"],
  ]) {
    const entry = {...row, currency, amount, evidence};
    assert.deepEqual(await extract(reply({entries: [entry]})), {entries: [entry]});
  }
});

test("ambiguous, unsupported, partial or quoted money cannot enter the review queue", async () => {
  for (const [currency, amount, evidence] of [
    ["HKD", "12300.50", "發票總額 $12,300.50"], ["CNY", "120", "總額 ¥120"],
    ["HKD", "12300.00", "發票總額 HKD 12,300.50"], ["HKD", "300", "總額 12 300 港幣"],
    ["HKD", "300", "總額 12,300 港幣"], ["USD", "500", "HKD 500 / USD 65"],
    ["USD", "500", "HKD 500 USD 65"], ["HKD", "10", "總額 HKD 10 萬"], ["CHF", "300", "Total 12’300 CHF"],
    ["HKD", "100", "本店報價 HK$100"], ["HKD", "20", "總額 −HKD 20"],
    ["KWD", "1.234", "總額 KWD 1,234"], ["KWD", "1234", "總額 KWD 1,234"],
  ]) {
    await assert.rejects(extract(reply({entries: [row, {...row, currency, amount, evidence}]})), {statusCode: 502}, evidence);
  }
  await assert.rejects(extract(reply({entries: [{...row, type: "purchase_cost", evidence: "原購價 HK$12,300.50"}]})), {statusCode: 502});
});

test("each AI transaction type requires affirmative, matching business evidence", async () => {
  for (const [type, evidence] of [
    ["invoice_total", "原裝發票總額 HK$100"], ["invoice_total", "發票總額 HKD 100（未付款）"],
    ["purchase_cost", "本店已買入 HKD 100"], ["purchase_cost", "入貨成本 HKD 100"],
    ["sale_amount", "本店已售出 HKD 100"], ["sale_amount", "Our store sold the bag for HKD 100"],
    ["expense", "已付維修費 HKD 100"], ["deposit", "實收訂金 HKD 100"],
    ["refund", "已退款 HKD 100"], ["refund", "Refund issued HKD 100"],
  ]) {
    const entry = {type, amount: "100.00", currency: "HKD", evidence};
    assert.deepEqual(await extract(reply({entries: [entry]})), {entries: [entry]}, evidence);
  }
  for (const [type, evidence] of [
    ["sale_amount", "未付款 HKD 100"], ["sale_amount", "Amount due HKD 100"],
    ["sale_amount", "本店未售出 HKD 100"], ["sale_amount", "本店即將售出 HKD 100"],
    ["purchase_cost", "原裝發票總額 HK$100"], ["purchase_cost", "原裝發票註明購入成本 HKD 100"],
    ["purchase_cost", "本店詢價後仍未買入 HKD 100"], ["purchase_cost", "Tax invoice total HKD 100"],
    ["expense", "維修費 HKD 100"], ["expense", "Unpaid repair fee HKD 100"],
    ["deposit", "需收取訂金 HKD 100"], ["deposit", "訂金 HKD 100，另已收運費 HKD 10"],
    ["refund", "退款申請 HKD 100"], ["refund", "商品已退回，購物原價 HKD 100"],
    ["refund", "已取消退款 HKD 100"], ["invoice_total", "Invoice total HKD 100 VOID"],
    ["invoice_total", "Subtotal HKD 100"], ["invoice_total", "作廢發票總額 HKD 100"],
  ]) {
    const entry = {type, amount: "100.00", currency: "HKD", evidence};
    await assert.rejects(extract(reply({entries: [entry]})), {statusCode: 502}, evidence);
    assert.deepEqual(validateIntakeFinanceEntry(entry), entry);
  }
});

test("truncated, refused, invalid or oversized responses fail without recording partial data", async () => {
  for (const result of [
    reply({entries: [row]}, "length"), reply({entries: [row], confirmed: true}), reply({entries: "x"}),
    reply({entries: [row, {...row, type: "sell_now"}]}), reply({entries: Array(13).fill(row)}),
    {choices: [{finish_reason: "stop", message: {refusal: "private", content: '{"entries":[]}'}}]},
    {choices: [{finish_reason: "stop", message: {content: "privateinvalidresponse"}}]}, {},
  ]) {
    await assert.rejects(extract(result), err => err.statusCode === 502 && !err.message.includes("private"));
  }
});

test("unconfigured or failed providers and invalid uploads offer safe actionable errors", async () => {
  let calls = 0;
  const client = {chat: {completions: {create: async () => {
    calls++;
    throw Error("sensitive-upstream-response " + settings.apiKey);
  }}}};
  for (const config of [{...settings, enabled: false}, {...settings, model: ""}, {...settings, apiKey: ""}])
    await assert.rejects(extractIntakeFinance(document, config, {client}), {statusCode: 503});
  for (const [source, statusCode] of [
    [{...document, mimeType: "image/jpeg"}, 415], [{...document, mimeType: "text/plain"}, 415],
    [{...document, bytes: Buffer.alloc(0)}, 400], [{...document, bytes: Buffer.alloc(12 * 1024 * 1024 + 1)}, 413],
  ]) await assert.rejects(extractIntakeFinance(source, settings, {client}), {statusCode});
  assert.equal(calls, 0);
  await assert.rejects(extractIntakeFinance(document, settings, {client}), err => {
    assert.equal(err.statusCode, 502);
    assert.match(err.message, /人工錄入/);
    assert.doesNotMatch(err.message, /sensitive-upstream|fixture-only/);
    return true;
  });
  assert.equal(calls, 1);
});
