import assert from "node:assert/strict";
import test from "node:test";
import {messageImportance} from "../public/admin/patrol/message-importance.js";

test("routine conversation does not become important when it mentions a product, time, or budget", () => {
  for (const text of ["早晨！", "收到，多謝！", "明天再約時間。", "已收到報價，謝謝。", "Kelly 25 已附原盒。",
    "我預算 HK$90,000。", "早餐奶茶 HK$25。", "運費幾多錢？", "不用幫我報價。", "有現貨。", "有冇盒？", "Kelly 25 有冇盒？"]) {
    assert.equal(messageImportance({text,outgoing:false}),null,text);
  }
});

test("only explicit prices and incoming inquiries get marked, keeping the original words", () => {
  for (const [text,outgoing,label,expected] of [
    ["黑銀 Kelly 25，HK$138,000。今日下午可睇袋。",false,"價格","HK$138,000"],
    ["售價 78000",true,"價格","售價 78000"],
    ["HK$4,800",null,"價格","HK$4,800"],
    ["請問 Kelly 25 幾錢？",false,"收到詢價","幾錢"],
    ["有現貨嗎？",false,"收到詢價","有現貨"],
    ["搭單問，我個客預算 HK$90,000，想搵藍色 28 號。",false,"收到詢價","想搵"],
    ["詢價：Kelly 25",false,"收到詢價","詢價："],
    ["How much is the bag?",false,"收到詢價","How much"],
  ]) {
    const marked = messageImportance({text,outgoing});
    assert.equal(marked?.label,label,text);
    assert.deepEqual(marked.spans.map(({start,length})=>text.slice(start,start+length)),[expected],text);
  }
  for (const outgoing of [true,null]) assert.equal(messageImportance({text:"請問 Kelly 25 幾錢？",outgoing}),null);
});
