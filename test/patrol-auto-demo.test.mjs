import assert from "node:assert/strict";
import test from "node:test";
import {initialFlow} from "../backend/patrol-flow.mjs";
import {runAutoInquiryDemo} from "../backend/patrol-auto-demo.mjs";

test("demo reports retain the source quotes, chronology and stock status on repeat runs", () => {
  const state = initialFlow();
  for (const scenario of ["gold","grey"]) {
    const {caseId} = runAutoInquiryDemo(state,{scenario},"owner");
    const item = state.cases.find(c=>c.id===caseId);
    const messages = item.autoInquiry.sourceIds.map(id=>state.messages.find(m=>m.id===id));
    assert.deepEqual(messages.map(m=>m.demoDirection),["outgoing","incoming","incoming"]);
    const times = [item.time,...messages.map(m=>m.time),item.autoInquiry.time];
    assert.deepEqual(times,[...times].sort());
    const lots = state.lots.filter(l=>l.caseIds.includes(caseId));
    assert.deepEqual(lots.map(l=>[l.tradeAmount,l.status]),scenario==="gold" ? [[47800,"pending"],[46500,"held"]] : []);
    const snapshot = structuredClone(state);
    assert.deepEqual(runAutoInquiryDemo(state,{scenario},"owner"),{caseId,reused:true});
    assert.deepEqual(state,snapshot);
  }
  assert.equal(state.reports.length,0);
});
