import {addCase,applyScan,FlowError} from "./patrol-flow.mjs";

export function runAutoInquiryDemo(state,{scenario},owner) {
  if (!["gold","grey"].includes(scenario)) throw new FlowError("請選擇演示款式");
  const existing = state.cases.find(c => c.autoInquiry?.scenario === scenario);
  if (existing) return {caseId:existing.id,reused:true};
  const gold = scenario === "gold";
  const colour = gold ? "金棕色" : "大象灰";
  const customer = gold ? "何穎欣" : "陳芷晴";
  const product = "Lindy 26 " + colour + "銀扣";
  const request = "想搵 " + product + "，要有肩帶同塵袋。可以幫我問下現貨同價錢嗎？";
  const {case:item} = addCase(state,{customer,product,request,required:"原裝肩帶及塵袋",owner,priority:"high",category:"received"});
  item.source = "auto_demo";
  const start = Date.now() - 6 * 60000;
  item.time = new Date(start - 60000).toISOString();
  const messages = [];
  const suggestions = [];
  const lines = [];
  function message(minute,author,text,outgoing) {
    const m = {id:item.id+"-"+messages.length,group:"中環手袋同行 · "+colour+"詢價演示",author,text,
      time:new Date(start + minute*60000).toISOString(),demoDirection:outgoing ? "outgoing" : "incoming"};
    messages.push(m);
    return m;
  }
  message(0,"門市 AI","想替客人問 "+product+"。請連同行實價、配件、交收方法一齊報；已留貨都麻煩講聲。",true);
  for (const [index,person] of ["梁家俊","周慧琳"].entries()) {
    if (!gold) {
      const reply = index ? "我得金棕色，大象灰暫時冇，返到先報。" : "大象灰嗰隻今朝交咗，暫時冇第二隻。";
      message(2+index*2,person,reply,false);
      lines.push(person+"："+reply);
      continue;
    }
    const tradeAmount = index ? 46500 : 47800;
    const availability = index ? "已留貨，等原客確認" : "今日可自取，實物待核";
    const condition = index ? "齊肩帶及塵袋，角位有輕磨" : "齊肩帶及塵袋，拉鏈頭有幼花";
    const quote = "HK$"+tradeAmount.toLocaleString("en-US");
    const reply = product+"，同行價 "+quote+"。"+condition+"。"+availability+"。";
    const m = message(2+index*2,person,reply,false);
    suggestions.push({kind:"offer",sourceId:m.id,product,tradeAmount,currency:"HKD",priceType:"trade",condition,
      availability,status:index ? "held" : "pending"});
    lines.push(person+" · "+quote+" · "+condition+" · "+availability);
  }
  state.messages.push(...messages);
  if (suggestions.length) applyScan(state,item.id,{suggestions,model:"本機固定演示"});
  item.autoInquiry = {scenario,sourceIds:messages.map(m=>m.id),time:new Date().toISOString(),lines,
    conclusion:gold ? "優先核對梁家俊的現貨。周慧琳報價較低，但貨品已留，暫不列為可供客人選購。" : "兩位同行均無指定款式現貨，保留詢價等候補貨。"};
  item.notice = gold ? "已收到兩份同行報價，內部報告已登記。" : "已收到兩位同行回覆，缺貨報告已登記。";
  return {caseId:item.id};
}
