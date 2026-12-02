import { randomUUID } from "node:crypto";

export const inquiries = [
  {
    id: "kelly-black", customer: "陳小姐", product: "Hermès Kelly 25 黑色銀扣",
    request: "想搵黑色銀扣 Kelly 25，最好有盒同塵袋。麻煩報兩個選擇，想比較成色同幾時可以睇袋。",
    time: "2026-12-01T09:40:00+08:00",
  },
  {
    id: "chanel-flap", customer: "林小姐", product: "Chanel Classic Flap Medium 黑色金扣",
    request: "請問有冇黑金中號 Classic Flap？我偏好荔枝皮，想知道價錢同四角磨損情況。",
    time: "2026-12-01T09:46:00+08:00",
  },
  {
    id: "picotin-18", customer: "周先生", product: "Hermès Picotin 18 金棕色",
    request: "想送禮，請幫我留意金棕色 Picotin 18，齊盒優先，有消息再通知我。",
    time: "2026-12-01T10:15:00+08:00",
  },
];

const money = amount => "HK$" + amount.toLocaleString("en-US");

function message(id, author, clock, text, offer) {
  return {id, author, time: "2026-12-01T" + clock + ":00+08:00", text, ...(offer && {offer})};
}

function quote(id, author, clock, inquiryId, amount, condition, availability) {
  const product = inquiries.find(item => item.id === inquiryId).product;
  const text = product + "，" + money(amount) + "。" + condition + "。" + availability + "。";
  return message(id, author, clock, text, {inquiryId, amount, condition, availability});
}

export const groups = [
  {id: "tsim-sha-tsui", name: "尖沙咀手袋交流", messages: [
    message("tst-04", "阿朗", "09:16", "早晨！邊個喺海防道附近？我落去買早餐。"),
    message("tst-05", "阿晴", "09:18", "凍奶茶少甜，唔該晒 ☕"),
    message("tst-06", "1314 門市", "09:19", "我哋自己買咗啦，你哋慢慢。"),
    message("tst-07", "阿欣", "09:37", "尋日借嗰卷泡泡紙放返櫃底喇。"),
    message("tst-08", "阿朗", "09:39", "見到，多謝！"),
    message("tst-01", "1314 門市", "09:51", "早晨，有客人搵黑色銀扣 Kelly 25，想要盒同塵袋。有貨請報埋配件同睇袋時間。"),
    message("tst-09", "阿欣", "09:53", "搭單問，我個客預算 HK$90,000，想搵藍色 28 號。有人見過先話我知。"),
    message("tst-10", "阿朗", "09:54", "藍色 28 我呢邊冇呀。"),
    quote("tst-02", "阿晴", "09:57", "kelly-black", 138000, "九成新，四角有輕微使用痕跡，附盒及塵袋", "今日下午可預約睇袋"),
    message("tst-03", "阿朗", "09:59", "我手上嗰個係金扣，今次唔啱，我再幫你留意。"),
    message("tst-11", "阿欣", "10:04", "順豐個車仔仲喺地下，有件要寄就快啲拎落去。"),
    message("tst-12", "1314 門市", "10:05", "收到，我拎埋個紙箱落嚟。"),
    message("tst-13", "阿朗", "10:19", "早餐杯奶茶認領咗未？凍到啲冰就溶晒 😂"),
    message("tst-14", "阿晴", "10:20", "我嚟緊！幫我擺收銀機隔籬就得。"),
  ]},
  {id: "central", name: "中環寄賣同業會", messages: [
    message("ctl-04", "家姐", "09:21", "朝早好，今日邊個早開舖？我有幾張寄賣表要印。"),
    message("ctl-05", "嘉敏", "09:24", "我喺度，你過嚟啦。部機得黑白㗎。"),
    message("ctl-06", "家姐", "09:26", "黑白就得，唔該你～"),
    message("ctl-07", "阿樂", "09:44", "有客問細號 Constance 銀扣，預算八萬左右。淨係問下，未決定要咩色。"),
    message("ctl-08", "1314 門市", "09:47", "細號銀扣我哋暫時冇，有消息再搵你。"),
    message("ctl-09", "阿樂", "09:49", "好，我叫佢定咗顏色先。"),
    message("ctl-01", "嘉敏", "10:02", "啱啱收到一個 Kelly，盒同購買單據都齊。你哋之前係咪搵黑銀？"),
    message("ctl-02", "1314 門市", "10:03", "係，要 25 號，客人想比較成色同價錢。"),
    quote("ctl-03", "嘉敏", "10:06", "kelly-black", 145000, "近全新，五金有保護貼，附盒、塵袋及購買單據", "明日上午可安排睇袋"),
    message("ctl-10", "家姐", "10:11", "寄賣表印好咗，仲欠支黑色筆。"),
    message("ctl-11", "嘉敏", "10:12", "第二格有，自己攞啦。"),
    message("ctl-12", "阿樂", "10:23", "晏晝飲茶預唔預我？我十二點半先行得開。"),
    message("ctl-13", "家姐", "10:26", "預埋你，等齊人先叫點心。"),
    message("ctl-14", "阿樂", "10:28", "好呀，幫我留個蝦餃 😄"),
  ]},
  {id: "kowloon", name: "九龍現貨互通", messages: [
    message("kln-04", "小敏", "09:30", "有冇人執到把縮骨遮呀？尋晚唔記得攞。"),
    message("kln-05", "阿昇", "09:33", "門口嗰把灰色？我收咗喺櫃後。"),
    message("kln-06", "小敏", "09:34", "係呀，收舖前過嚟攞，唔該！"),
    message("kln-07", "阿琪", "09:52", "有客搵 Chanel 銀包，budget HK$4,000，淨色就得。有人有先覆我。"),
    message("kln-08", "阿昇", "09:55", "銀包暫時斷晒，淨係有塵袋畀你裝嘢 🤣"),
    message("kln-01", "1314 門市", "10:08", "有冇中號黑金 Classic Flap？客人想要荔枝皮，麻煩講埋四角情況。"),
    message("kln-09", "阿琪", "10:09", "想搭單問迷你白色，銀扣嗰款，會唔會有人放？"),
    quote("kln-02", "小敏", "10:11", "chanel-flap", 42500, "荔枝皮，四角有輕微磨痕，附塵袋", "今日傍晚可預約睇袋"),
    message("kln-03", "阿昇", "10:13", "我呢邊有羊皮版本，荔枝皮要再搵。"),
    message("kln-10", "小敏", "10:15", "阿琪，迷你白色我冇呀。"),
    message("kln-11", "阿琪", "10:16", "收到，我幫客人再問下。"),
    message("kln-12", "阿昇", "10:25", "今朝叫車去旺角，司機話要喺後門上落貨。"),
    message("kln-13", "1314 門市", "10:27", "好，我同收貨同事講聲。"),
    message("kln-14", "阿琪", "10:35", "頭先地下有人送月曆，一人一本，放咗茶水間。"),
  ]},
];

function patrolRecord(id, contact, author, time, content, title, kind, isPeer) {
  return {
    id: "demo:whatsapp:" + kind + ":" + id, externalId: id, channel: "whatsapp", kind,
    title, content, occurredAt: new Date(time).toISOString(), contact, isPeer,
    author, sourceType: "private_message", demo: true, source: "WhatsApp 模擬對話",
  };
}

export const quotePatrolRecords = [
  ...inquiries.map(i => patrolRecord(i.id, i.customer, i.customer, i.time, i.request, i.product + " 詢價", "incoming", false)),
  ...groups.flatMap(group => group.messages.map(m => patrolRecord(m.id, group.name, m.author, m.time, m.text,
    m.text.split("。")[0], m.author === "1314 門市" ? "outgoing" : "incoming", true))),
];

const offers = new Map(groups.flatMap(g => g.messages.filter(m => m.offer).map(m => [m.id, m.offer])));

export function selectQuoteOffers(body) {
  if (!body || typeof body !== "object" || Object.keys(body).some(k => !["inquiryId", "quoteIds"].includes(k)))
    throw new TypeError("只可提交客戶詢價及所選報價編號");
  const inquiry = inquiries.find(i => i.id === body.inquiryId);
  if (!inquiry) throw new TypeError("找不到這宗模擬詢價");
  if (!Array.isArray(body.quoteIds) || !body.quoteIds.length || body.quoteIds.length > offers.size)
    throw new TypeError("請選擇這宗詢價的群組報價");
  const quoteIds = [...new Set(body.quoteIds)];
  for (const id of quoteIds) {
    if (offers.get(id)?.inquiryId !== inquiry.id) throw new TypeError("所選報價不適用於這宗詢價");
  }
  quoteIds.sort((a, b) => offers.get(a).amount - offers.get(b).amount || a.localeCompare(b));
  return {inquiry, quoteIds, selected: quoteIds.map(id => ({id, ...offers.get(id)}))};
}

export function createQuoteReport(reports, body) {
  const {inquiry, quoteIds} = selectQuoteOffers(body);
  const existing = reports.find(r => !r.model && r.inquiryId === inquiry.id && r.quoteIds.length === quoteIds.length &&
    r.quoteIds.every((id, i) => id === quoteIds[i]));
  if (existing) return {report: existing, added: false};
  const choices = quoteIds.map((id, index) => {
    const offer = offers.get(id);
    return "選擇 " + (index + 1) + "｜" + money(offer.amount) + "\n" + offer.condition + "。" + offer.availability + "。";
  });
  const text = [inquiry.customer + "你好，關於你查詢的 " + inquiry.product + "，以下是收到的報價：",
    ...choices, "如果想睇實物，可以告訴我們你偏好的選擇，門市會再確認現貨及時間。"].join("\n\n");
  return {added: true, report: {
    id: randomUUID(), inquiryId: inquiry.id, customer: inquiry.customer, quoteIds, text, sentAt: new Date().toISOString(),
  }};
}

export function formatAiQuoteDraft(inquiry, selected, plan) {
  const choices = plan.order.map(({id, focus}, index) => {
    const offer = selected.find(item => item.id === id);
    const facts = {
      condition: "成色及配件｜" + offer.condition,
      availability: "睇袋安排｜" + offer.availability,
      amount: "報價｜" + money(offer.amount),
    };
    const keys = [focus, ...Object.keys(facts).filter(key => key !== focus)];
    return "選擇 " + (index + 1) + "\n" + keys.map(key => facts[key]).join("\n");
  });
  return [inquiry.customer + "你好，幫你查到以下 " + inquiry.product + " 的報價。",
    ...choices, "你想先睇邊個？我哋可以再幫你確認現貨同時間。"].join("\n\n");
}
