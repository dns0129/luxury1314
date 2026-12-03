import { createHash } from "node:crypto";

// Inbox imports know who sent a message. A group-only export retains speakers,
// but its import form never asks which of those speakers represents the shop.
function chatMessage(record) {
  const outgoing = record.kind === "found" || record.source === "巡查群聊匯入"
    ? null : record.kind === "outgoing";
  const sourceIds = new Set([record.id, ...(record.mergedIds || [])]);
  if (record.channel === "whatsapp") {
    if (record.source === "WhatsApp 模擬對話" || record.source === "巡查群聊匯入")
      sourceIds.add(record.externalId);
    if (record.externalId?.startsWith("wa-export-")) sourceIds.add("wa-" + record.externalId.slice(10));
  }
  return {
    id: record.id, author: record.author || (outgoing === true ? "門市" : outgoing === false ? record.contact : "發言人未註明"),
    ...(record.kind === "found" ? {saved:true} : {}), time: record.occurredAt, text: record.content, outgoing, sourceIds: [...sourceIds],
  };
}

function contactIdentity(record) {
  if (record.channel === "whatsapp" && record.source === "WhatsApp 官方回調") {
    // Incoming notifications can carry a profile name which is absent from sent echoes.
    return record.contactId || record.contact.split(" · ").at(-1);
  }
  return record.contact;
}

function originalKey(record) {
  return JSON.stringify([record.channel, record.contact, record.author, record.occurredAt, record.content]);
}

export function patrolChats(records) {
  const byThread = new Map();
  const bySource = new Map();
  const imports = new Map();
  const originals = records.filter(record => !record.originId);
  // Prefer the confirmed direction of the inbox copy when both import paths
  // contain the same original. Preserve distinct repeated messages one for one.
  const ordered = [
    ...originals.filter(record => record.source !== "巡查群聊匯入"),
    ...originals.filter(record => record.source === "巡查群聊匯入"),
  ];
  for (const record of ordered) {
    const message = chatMessage(record);
    const key = JSON.stringify([record.channel, contactIdentity(record)]);
    const group = record.source === "巡查群聊匯入" || (record.source === "WhatsApp 模擬對話" && record.isPeer);
    if (record.source === "巡查群聊匯入") {
      const queue = imports.get(originalKey(record));
      const copy = queue && queue.messages[queue.next++];
      if (copy) {
        byThread.get(key).isGroup = true;
        copy.sourceIds = [...new Set([...copy.sourceIds, ...message.sourceIds])];
        for (const id of message.sourceIds) bySource.set(id, copy);
        continue;
      }
    } else if (record.channel === "whatsapp" && record.externalId?.startsWith("wa-export-")) {
      const key = originalKey(record);
      if (!imports.has(key)) imports.set(key, {messages: [], next: 0});
      imports.get(key).messages.push(message);
    }
    if (!byThread.has(key)) byThread.set(key, {id: key, routeId: createHash("sha256").update(key).digest("hex"), name: record.contact, channel: record.channel, isPeer: false, isGroup: false, messages: []});
    const thread = byThread.get(key);
    if (thread.name === contactIdentity(record)) thread.name = record.contact;
    if (record.isPeer) thread.isPeer = true;
    if (group) thread.isGroup = true;
    thread.messages.push(message);
    for (const id of message.sourceIds) bySource.set(id, message);
  }
  for (const {originId, id} of records) {
    const original = originId && bySource.get(originId);
    if (original) { original.saved = true; original.sourceIds.push(id); }
  }
  const threads = [...byThread.values()];
  for (const thread of threads) thread.messages.sort((a,b) => Date.parse(a.time) - Date.parse(b.time));
  threads.sort((a,b) => Date.parse(b.messages.at(-1).time) - Date.parse(a.messages.at(-1).time));
  return {threads};
}
