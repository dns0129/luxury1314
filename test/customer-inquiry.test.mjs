import test from "node:test";
import assert from "node:assert/strict";
import { detectCustomerInquiry } from "../backend/customer-inquiry.mjs";

const catalog = [
  {sku:"B-001", name:"Birkin 25"}, {sku:"B-017", name:"Birkin 25"},
  {sku:"EV-08", name:"Mini Evelyne"}, {sku:"K-28", name:"Kelly 28"},
];
const user = content => ({role:"user",content});
const ai = content => ({role:"assistant",content});
const detect = (...messages) => detectCustomerInquiry(messages.map(m=>typeof m==="string" ? user(m) : m),catalog);

test("price and sourcing use customer wording and bounded product references", () => {
  const request="想問 Kelly 25 黑色銀扣幾錢，今日急要";
  const hit=detect(request);
  assert.deepEqual(hit,{request,product:"Kelly 25",productKey:"model:kelly25",priority:"urgent"});
  assert.equal(detect("请帮我找 Mini Evelyne").productKey,"sku:EV-08");
  assert.equal(detect("Is B-017 available?").productKey,"sku:B-017");
  assert.equal(detect("你哋有冇 Mini Evelyne？").productKey,"sku:EV-08");
  assert.equal(detect("Do you have a Kelly 28?").productKey,"sku:K-28");
  assert.equal(detect("Birkin25有冇貨").productKey,"model:birkin25");
  assert.equal(detect("Can you source a Delvaux Cool Box Mini?").product,"Delvaux Cool Box Mini");
  assert.equal(detect("B-0170 有貨嗎？"),null);
});

test("follow-up references use actual recent user mentions and respect ambiguous comparisons", () => {
  assert.equal(detect("在看 K-28",ai("I suggest Birkin 25"),"这只多少钱？").productKey,"sku:K-28");
  assert.equal(detect(ai("這裏有 K-28"),"这只多少钱？"),null);
  assert.equal(detect("这只多少钱？"),null);
  assert.equal(detect("想比較 Kelly 28 和 Mini Evelyne","這隻幾錢？"),null);
  assert.equal(detect("K-28 的價格？","算了不買了","这只多少钱？"),null);
  assert.equal(detect("Mini Evelyne"),null);
  assert.equal(detect("Mini Evelyne","Any stock?").productKey,"sku:EV-08");
  assert.equal(detect("Mini Evelyne",ai("Here is the price")),null);
});

test("separate catalog SKUs, preserve combined requests, and do not infer a specific item for a model", () => {
  assert.equal(detect("K-28 Kelly 28 幾錢").productKey,"sku:K-28");
  assert.equal(detect("B-001 Birkin 25 幾錢").productKey,"sku:B-001");
  assert.equal(detect("請問 B-001 同 B-017 分別幾錢？").productKey,"sku:B-001+sku:B-017");
  assert.equal(detect("Mini Evelyne 和 Kelly 28 分別幾錢？").productKey, detect("Kelly 28 和 Mini Evelyne 分別幾錢？").productKey);
});

test("tourism, service fees, authentication, selling, declines, generic questions and topic changes create no inquiries", () => {
  for(const request of ["请问上班时间","Kelly 25 店舖幾點開門？","Kelly 25 運費幾錢？","How much is shipping for Birkin 25?",
    "Kelly 25 寄售可以卖多少钱？","Does your shop authenticate a Kelly 25?","我想賣 Kelly 25 幾錢？","有咩款式？",
    "How much does it cost?","Kelly 25 唔使報價","不用找货了","Can you tell me the store hours?","我想买一个包","Kelly 28 有盒嗎？","Do you have any pictures of Kelly 28?",
    "請問 Kelly 28 有冇花痕？","Can you urgently tell me what leather is used in Kelly 28?",'How much is it? Never mind.']) {
    assert.equal(detect(request),null,request);
  }
  assert.equal(detect("K-28","营业时间是几点？","这只多少钱？"),null);
  assert.equal(detect("唔使幫我搵 Kelly 28，但我想問 B-017 幾錢").productKey,"sku:B-017");
});

test("priority requires explicit customer urgency and honors negative language", () => {
  const examples = [
    ["請問 Hermès Birkin 25 現在報價多少？比較急，今天想買。","urgent"],
    ["Kelly 25 今天多少钱","normal"],["Kelly 25 幾錢，唔急","normal"],["Kelly 25 几钱，我不需要加急","normal"],
    ["How much for Kelly 25? No rush.","normal"],["Kelly 25 報價，請盡快回覆","high"],
    ["我想買 Kelly 25，明天要用","high"],["Need a Kelly 25 urgently","urgent"],
    ["How much is Kelly 25? Need it today.","urgent"],
  ];
  assert.equal(detect("我想問 Birkin 25", "這款有現貨嗎？我想今天確認價格。").priority, "urgent");
  assert.equal(detect("不急，今天想買 Kelly 25，幾錢？").priority, "normal");
  for(const [request,expected] of examples) assert.equal(detect(request)?.priority,expected,request);
});

test("fees keep their own scope across punctuation and prior shopping questions", () => {
  for (const message of [
    "Kelly 28 寄去上海大概多少钱？","Kelly 28 的手續費幾錢","Kelly 28 运费，多少钱？",
    "Kelly 28, delivery to London, how much?", "How much does it cost to ship Kelly 28?",
    "What is the insurance cost for Mini Evelyne?", "How much is a train ticket to your shop?",
    "Can you source a coffee machine?",
  ]) assert.equal(detect("I was looking at K-28",message),null,message);
  assert.equal(detect("運費另計，Kelly 28 本身幾錢？").productKey,"sku:K-28");
  assert.equal(detect("What is the price of a Delvaux Cool Box Mini?").product,"Delvaux Cool Box Mini");
});
