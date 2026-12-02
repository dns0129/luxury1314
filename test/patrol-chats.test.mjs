import assert from "node:assert/strict";
import test from "node:test";
import { patrolChats } from "../backend/patrol-chats.mjs";
import { groups, quotePatrolRecords } from "../backend/patrol-quotes.mjs";
import { readPatrolImport, savePatrolFinding } from "../backend/patrol.mjs";

function input(id, patch) {
  return readPatrolImport([{channel:"whatsapp", kind:"outgoing", externalId:id, title:"摘錄",
    sourceType:"private_message", contact:"示例同行", author:"店員", isPeer:true,
    occurredAt:"2026-12-01T10:00:00+08:00", content:"請核對附件。", ...patch}],true)[0];
}

test("original chats group by channel, preserve aliases, chronology and exact same-time repetitions", () => {
  const first = input("wa-export-inbox-a"), second = input("wa-export-inbox-b");
  const saved = savePatrolFinding([first],first.id).items.at(-1);
  const fromFlow = (ext, author) => ({...first,id:ext,externalId:ext,kind:"incoming",author,source:"巡查群聊匯入"});
  const records = [
    fromFlow("wa-flow-a","店員"), fromFlow("wa-flow-b","店員"),
    first, second, saved, input("old",{occurredAt:"2026-11-29T12:00:00Z",kind:"incoming"}),
    input("wx-copy",{channel:"wechat"}), fromFlow("wa-seller","阿容"),
  ];
  const chats = patrolChats(records);
  assert.equal(chats.threads.length,2);
  const wa = chats.threads.find(t=>t.channel==="whatsapp");
  assert.equal(wa.messages.length,4);
  assert.equal(wa.messages[0].outgoing,false);
  assert.equal(wa.messages[1].outgoing,true);
  assert.deepEqual(new Set(wa.messages[1].sourceIds),new Set([first.id, "wa-inbox-a", "wa-flow-a", saved.id]));
  assert.deepEqual(new Set(wa.messages[2].sourceIds),new Set([second.id, "wa-inbox-b", "wa-flow-b"]));
  assert.equal(wa.messages[3].outgoing,null);
  assert.equal(wa.messages[3].author,"阿容");
});

test("each seeded group quote can be opened among chronological everyday conversation", () => {
  const {threads} = patrolChats(quotePatrolRecords);
  for (const group of groups) {
    const {messages} = threads.find(t => t.name === group.name);
    assert.equal(messages.length,group.messages.length);
    assert.ok(messages.length >= 12);
    const [offer] = group.messages.filter(m => m.offer);
    const index = messages.findIndex(m => m.sourceIds.includes(offer.id));
    assert.ok(index > 0 && index < messages.length-1);
    assert.equal(messages[index].author,offer.author);
    assert.equal(messages[index].text,offer.text);
    assert.ok(messages.some(m => m.outgoing));
    assert.deepEqual(Object.keys(messages[index]).sort(),["author","id","outgoing","sourceIds","text","time"]);
  }
});
