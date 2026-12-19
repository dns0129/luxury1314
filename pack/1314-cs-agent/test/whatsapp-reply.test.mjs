import test from "node:test";
import assert from "node:assert/strict";
import { flattenWhatsAppPlan, parseWhatsAppPlan } from "../ai/whatsapp-reply.mjs";

test("WhatsApp plans keep quote, split texts and one sticker", () => {
  const plan = parseWhatsAppPlan(JSON.stringify({
    messages: [
      { type: "text", text: "H-001 而家係在售，公開價 HK$19,500。", quote: true },
      { type: "text", text: "配件有編織帶、全套同單據。想睇細節相我可以再幫你問門市。" },
      { type: "sticker", sticker: "ok" },
      { type: "sticker", sticker: "love" },
    ],
  }), "H-001 幾錢？");
  assert.equal(plan.messages.length, 3);
  assert.equal(plan.messages[0].quote, true);
  assert.equal(plan.messages[2].sticker, "ok");
  assert.match(flattenWhatsAppPlan(plan.messages), /HK\$19,500/);
});

test("plain replies still become short WhatsApp bubbles", () => {
  const plan = parseWhatsAppPlan("Kelly 28 而家係詢價。\n\n我幫你問門市今日仲喺唔喺店。", "Kelly 28 有冇貨？");
  assert.equal(plan.messages.length, 2);
  assert.equal(plan.messages[0].quote, true);
  assert.equal(plan.messages[1].type, "text");
});
