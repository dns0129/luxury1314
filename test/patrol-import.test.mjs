import assert from "node:assert/strict";
import test from "node:test";
import {addPatrolRecords, patrolFeed, readPatrolImport, savePatrolFinding} from "../backend/patrol.mjs";

function exported(kind, externalId = "wa-export-07a45f") {
  return readPatrolImport([{
    channel: "whatsapp", kind, externalId, contact: "門市客人",
    sourceType: "private_message", isPeer: false, title: "配件查詢", content: "附有防塵袋。",
    occurredAt: "2026-11-24T14:30:00+08:00",
  }], false)[0];
}

test("the same WhatsApp export message cannot become both incoming and outgoing", () => {
  const existing = [exported("outgoing")];
  const retry = addPatrolRecords(existing, [exported("outgoing")]);
  assert.equal(retry.added, 0);
  assert.equal(retry.duplicates, 1);
  assert.throws(() => addPatrolRecords(existing, [exported("outgoing", "wa-export-new"), exported("incoming")]), /收發方向有衝突/);
  assert.deepEqual(existing, [exported("outgoing")]);
  assert.throws(() => addPatrolRecords([], [exported("outgoing"), exported("incoming")]), /收發方向有衝突/);
  assert.equal(addPatrolRecords(existing, [exported("found")]).added, 1);
});

test("Hong Kong date bounds include both selected days before counting and paging", () => {
  const times = ["2026-11-23T15:59:59.999Z", "2026-11-23T16:00:00.000Z",
    "2026-11-24T15:59:59.999Z", "2026-11-24T16:00:00.000Z"];
  const records = times.map((occurredAt, i) => ({...exported("incoming", "wa-" + i), occurredAt}));
  const feed = query => patrolFeed(records, new URLSearchParams(query), false, false);
  const day = feed("from=2026-11-24&to=2026-11-24");
  assert.deepEqual(day.items.map(item => item.occurredAt), [times[2], times[1]]);
  assert.equal(day.counts.incoming, 2);
  assert.deepEqual(day.trend, [{date:"2026-11-24",value:2}]);
  assert.equal(feed("from=2026-11-24").total, 3);
  assert.equal(feed("to=2026-11-24").total, 3);
  assert.throws(() => feed("from=2026-02-30"), TypeError);
  assert.throws(() => feed("from=2026-11-25&to=2026-11-24"), TypeError);
});

test("a saved original stays marked in the incoming view after its source ID is merged", () => {
  const original = exported("incoming");
  const {items} = savePatrolFinding([original], original.id);
  const merged = {...original, id: "official", mergedIds: [original.id]};
  const query = new URLSearchParams("kind=incoming");
  assert.equal(patrolFeed([original], query, false, false).items[0].saved, false);
  assert.equal(patrolFeed([merged, items[1]], query, false, false).items[0].saved, true);
});

test("the trend counts all matching records across pages and fills empty days", () => {
  const records = Array.from({length:35}, (_, i) => exported("incoming", "wa-" + i));
  records.push(exported("outgoing", "other-direction"));
  const result = patrolFeed(records, new URLSearchParams("kind=incoming&offset=30&to=2026-11-25"), true, false);
  assert.equal(result.items.length, 5);
  assert.equal(result.trend.length, 7);
  assert.deepEqual(result.trend.slice(-2), [{date:"2026-11-24", value:35}, {date:"2026-11-25", value:0}]);
});
