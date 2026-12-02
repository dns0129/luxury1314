import assert from "node:assert/strict";
import test from "node:test";
import { quotePlanInput, readQuoteMatches, readQuotePlan } from "../ai/pi-quote.mjs";

test("Pi may reorder selected offers and highlight supported fields", () => {
  const order = [{id: "b", focus: "availability"}, {id: "a", focus: "condition"}];
  assert.deepEqual(readQuotePlan(JSON.stringify({order}), [{id:"a"}, {id:"b"}]), order);
});

test("the model sees currency and cannot rank mixed currencies by their raw amount", () => {
  const offers = [{id:"a",amount:151000,currency:"HKD"}, {id:"b",amount:28000,currency:"USD"}];
  const input = quotePlanInput({product:"Kelly 25",request:"想比較",offers});
  assert.equal(input.priceComparison,"different-currencies");
  assert.deepEqual(input.offers.map(o => o.currency),["HKD","USD"]);
  assert.ok(input.offers.every(o => !Object.hasOwn(o, "amount")));
  assert.equal(offers[0].amount,151000);
  const single = quotePlanInput({offers: [offers[1]]});
  assert.equal(single.priceComparison,"same-currency");
  assert.equal(single.offers[0].amount,28000);
});

test("incomplete, invented or modified model suggestions never become a quote plan", () => {
  const offers = [{id:"a"}, {id:"b"}];
  const one = {id:"a", focus:"condition"};
  const two = {id:"b", focus:"amount"};
  for (const output of ["no JSON", {order:[one]}, {order:[one, one]}, {order:[one, {...two,id:"c"}]},
    {order:[one, {...two,focus:"payment"}]}, {order:[one, {...two,amount:1}]}, {order:[one,two],text:"offer"}])
    assert.throws(() => readQuotePlan(typeof output === "string" ? output : JSON.stringify(output), offers), /Pi Agent/);
});

test("group scan accepts an empty result or unique IDs drawn from the supplied chat", () => {
  const messages = [{id: "ask"}, {id: "offer"}];
  assert.deepEqual(readQuoteMatches('{"quoteIds":[]}', messages), []);
  assert.deepEqual(readQuoteMatches('{"quoteIds":["offer"]}', messages), ["offer"]);
  for (const output of ['{}', 'invalid', '{"quoteIds":["other"]}', '{"quoteIds":["offer","offer"]}',
    '{"quoteIds":[1]}', '{"quoteIds":[],"amount":123}']) {
    assert.throws(() => readQuoteMatches(output, messages), { name: "PiQuoteError" });
  }
});
