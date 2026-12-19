import test from "node:test";
import assert from "node:assert/strict";
import { demoReply, demoWhatsAppPlan, scenarios } from "../public/admin/chat-simulator/dialogue.js";

const ask = (history, content) => demoReply([...history, { role: "user", content }]);

test("each channel's three suggested follow-ups respond to its own sample conversation", () => {
  for (const [channel, expected] of Object.entries({
    wechat: [/Mini Evelyne.*肩帶扣/, /Mini Evelyne.*售價/, /試孭 Mini Evelyne/],
    whatsapp: [/preferred time.*Kelly 28/, /clasp.*Kelly 28/, /Kelly 28.*HKD/],
  })) {
    const { initial, prompts } = scenarios[channel];
    assert.equal(prompts.length, expected.length);
    prompts.forEach((prompt, index) => assert.match(ask(initial, prompt), expected[index]));
  }
});

test("follow-ups take the latest customer's model and language across both channel designs", () => {
  const messages = [...scenarios.whatsapp.initial, { role: "user", content: "我想换成 Birkin 25。" }];
  assert.match(ask(messages, "这款多少钱？"), /Birkin 25 的售价/);
  assert.match(ask(messages, "How much is it?"), /Birkin 25.*HKD/);
  assert.match(ask(scenarios.whatsapp.initial, "Is the clasp scratched?"), /clasp.*Kelly 28/);
  assert.match(ask(scenarios.wechat.initial, "Do you have the box?"), /box.*Mini Evelyne/);
  assert.match(ask(scenarios.wechat.initial, "可以寄到上海吗，运费多少钱？"), /运费/);
  assert.match(ask(scenarios.whatsapp.initial, "謝謝"), /唔使客氣/);
});

test("WhatsApp demo replies quote, split on sentences and can send a sticker", () => {
  const price = demoWhatsAppPlan([...scenarios.whatsapp.initial, { role: "user", content: "Kelly 28 幾錢？" }]);
  assert.equal(price[0].quote, true);
  assert.ok(price.filter(item => item.type === "text").length >= 2);
  assert.equal(price.at(-1).sticker, "ok");
  assert.doesNotMatch(price.map(item => item.text || "").join(""), /貨\n號|con\nfirm/);
  const thanks = demoWhatsAppPlan([...scenarios.whatsapp.initial, { role: "user", content: "謝謝" }]);
  assert.equal(thanks.at(-1).sticker, "thanks");
});
