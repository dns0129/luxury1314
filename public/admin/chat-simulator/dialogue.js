export const scenarios = {
  wechat: {
    customer: "嘉欣",
    initial: [
      { role: "user", content: "你好，想問吓個奶茶色 Mini Evelyne。" },
      { role: "assistant", content: "你好，嘉欣。想睇邊個位置？" },
      { role: "user", content: "袋底同四隻角，想睇清楚啲。" },
      { role: "assistant", content: "你好！睇四角最好用自然光近拍，尤其係袋底摺位。你想順便睇埋肩帶扣位嗎？" },
    ],
    prompts: ["想睇埋肩帶扣位", "呢款而家幾錢？", "可以約時間試孭嗎？"],
  },
  whatsapp: {
    customer: "Olivia",
    initial: [
      { role: "user", content: "Hi! I’m looking at the Kelly 28. Could I try it on in store?" },
      { role: "assistant", content: "Hi Olivia! Which day works for you? The boutique can check whether that Kelly is available to view before you make the trip." },
    ],
    prompts: ["Saturday afternoon works for me.", "Are there scratches on the clasp?", "What’s the asking price?"],
  },
};

const topics = {
  shipping: /運費|运费|寄送|送貨|送货|郵寄|邮寄|ship(?:ping)?|delivery/i,
  directions: /地址|點去|怎么去|怎麼去|喺邊|在哪|address|where (?:is|are)|directions/i,
  hours: /營業時間|营业时间|幾點開|几点开|幾點收|几点关|几点打烊|opening hours|when .*open|what time .*open/i,
  photo: /相片|照片|圖片|图片|近照|補圖|补图|睇清楚|看細節|看细节|detail|photo|pictures?|close[- ]?up/i,
  condition: /成色|新舊|新旧|磨損|磨损|刮[痕花]|花痕|劃痕|划痕|甩色|瑕疵|四[隻个個只]?角|scratch(?:es|ed)?|scuffs?|condition|wear/i,
  price: /價|价|幾錢|几钱|多少錢|多少钱|幾多錢|price|how much|cost|discount/i,
  appointment: /預約|预约|到店|門市試|门店试|試孭|試背|试背|約時間|约时间|試袋|try (?:it |this |the bag )?on|visit|viewing|appointment|come (?:in|by)|in[- ]store/i,
  accessories: /配件|盒|單據|单据|防塵袋|防尘袋|accessories|receipt|dust ?bag|box/i,
  availability: /有冇|有無|有无|有[沒有货貨]|有没|還有|还有|庫存|库存|現貨|现货|available|availability|in stock|do you have/i,
  greeting: /^(?:你好|您好|哈囉|哈喽|早晨|hi|hello|hey|good (?:morning|afternoon|evening))[!！,.，。\s]*$/i,
  thanks: /^(?:多謝(?:晒)?|唔該(?:晒)?|[谢謝]{2}|thanks(?: so much)?|thank you(?: very much)?)[!！,.，。\s]*$/i,
};

const dayOrTime = /星期|週[一二三四五六日末]|周[一二三四五六日末]|[今明後后]天|[今聽听]日|上午|下午|朝早|黃昏|晚上|[\d一二三四五六七八九十兩两]+\s*[點点時时]|\b(?:mon|tues?|wednes|thurs?|fri|satur|sun)day|\b(?:weekend|tomorrow|today|afternoon|morning|[ap]m)\b|\d\s*[ap]m/i;
const modelPattern = /\b(?:mini\s+evelyne|evelyne(?:\s+\d{2})?|(?:birkin|kelly|constance|lindy|picotin)(?:\s*\d{2})?|classic flap|boy chanel|speedy(?:\s*\d{2})?|neverfull|[a-z]{1,5}-\d{2,6})\b/i;

// A model name or time by itself inherits the language of the conversation.
function replyLanguage(messages) {
  for (const { content } of messages) {
    if (/\p{Script=Han}/u.test(content)) {
      if (/[哋冇唔孭嘅喺嚟咗睇幾錢價嗎這貨約損謝帶驗購]|呢[個款]/u.test(content)) return "hk";
      if (/[们吗这钱价货约损谢个带图验购时请]|你好|您好|多少|可以|想看/u.test(content)) return "zh";
    } else if (/[a-z]{2}/i.test(content.replace(modelPattern, ""))) {
      return "en";
    }
  }
  return "hk";
}

function replyFor(topic, language, model) {
  const item = model || (language === "en" ? "this bag" : language === "zh" ? "这款包" : "呢款袋");
  const replies = {
    photo: [
      `睇 ${item} 嘅細節，可以請門市喺自然光底下影近照。你最想睇四角、內裡定係五金？`,
      `看 ${item} 的细节，可以请门店用自然光拍近照。你最想看四角、内衬，还是肩带扣位？`,
      `Which part of ${item} would you like to see up close? A daylight photo works well for the leather, and an angled shot makes wear on the hardware easier to see.`,
    ],
    strap: [
      `睇 ${item} 嘅肩帶扣，最好影扣面同扣環內側各一張，兩個位磨損嘅程度可以唔同。你想順便睇埋條肩帶嘅皮邊嗎？`,
      `看 ${item} 的肩带扣，建议请门店拍扣面和扣环内侧，两处磨损可能不同。你也想看肩带的皮边吗？`,
      `For the strap clasp on ${item}, ask for a photo of its face and one of the inside of the ring. The contact points can wear differently. Would you also like to see the edges of the strap?`,
    ],
    condition: [
      `${item} 嘅實際成色要門市睇過實物先可以確認。想睇五金花痕，可以請同事打側影一張近照；睇袋角就最好有四個角度。`,
      `${item} 的成色需要门店核对实物。看划痕可以请同事斜着拍一张五金近照，看磨损则建议把四个底角都拍清楚。`,
      `I’d ask the boutique for an angled close-up of the clasp and daylight photos of all four corners of ${item}. They’ll need to inspect the actual bag to confirm any wear.`,
    ],
    price: [
      `${item} 嘅售價要按實物成色同配件核實。你有貨號或者商品截圖嗎？門市可以對返同一件，再報港幣實價。`,
      `${item} 的售价要结合成色和配件确认。你有货号或商品截图吗？门店可以核对同一件，再给你准确的港币报价。`,
      `Could you share the item number or listing for ${item}? The boutique can then confirm the HKD price for that exact piece, including its condition and accessories.`,
    ],
    availability: [
      `${item} 嘅現貨要門市按貨號核實。你睇緊邊隻色、邊種扣？`,
      `${item} 是否有货需要门店按货号核实。你看中的是哪种颜色和五金？`,
      `The boutique needs to check whether ${item} is still available. Which colour and hardware did you have in mind?`,
    ],
    appointment: [
      `想試孭 ${item}，你邊日、咩時段方便？出發前要等門市確認隻袋喺店同埋有合適時段。`,
      `你想哪天、什么时间到店试背 ${item}？出发前需要等门店确认商品在店和可预约的时段。`,
      `Which day and time would you like to try on ${item}? The boutique will need to confirm both the time and the bag’s availability before you visit.`,
    ],
    proposedTime: [
      `明白。想試孭 ${item} 嘅話，請將呢個時段同貨號一齊交畀門市確認。收到同事覆實再出發會穩陣啲。`,
      `明白。想试背 ${item}，请把这个时段和货号一起发给门店，等同事确认后再出发。`,
      `That gives the boutique a time to check. Please send them your preferred time and the listing for ${item}, and wait for confirmation before heading over.`,
    ],
    accessories: [
      `${item} 跟盒、塵袋定原單，要逐件核對。你最在意邊樣配件？可以請同事將配件同手袋放埋一齊影張相。`,
      `${item} 是否附盒、防尘袋或原始单据，要按实物核对。你最在意哪件配件？`,
      `The box, dust bag and receipt for ${item} need to be checked against the listing. Is there a particular accessory you want the boutique to verify?`,
    ],
    shipping: [
      "你想寄去邊個城市？運費同預計到貨日要睇目的地，再由門市確認。",
      "你想寄到哪个城市？运费和预计到货日期要按目的地由门店确认。",
      "Which city would the bag be going to? The boutique can confirm the shipping cost and delivery estimate for that destination.",
    ],
    directions: [
      "門市喺尖沙咀北京道 57 號國都大廈 803 室，港鐵尖沙咀站 H 出口，喺國際廣場對面。",
      "门店在尖沙咀北京道 57 号国都大厦 803 室，尖沙咀港铁站 H 出口，国际广场对面。",
      "The boutique is in Room 803, 57 Peking Road, Tsim Sha Tsui. Take Exit H at Tsim Sha Tsui MTR station, opposite iSQUARE.",
    ],
    hours: [
      "門市一般星期一至六中午十二點至晚上八點營業。星期日同公眾假期，請先向門市確認。",
      "门店通常周一至周六中午十二点至晚上八点营业。周日及公众假期请提前向门店确认。",
      "The boutique normally opens Monday to Saturday, noon to 8 pm. Please check with the team before visiting on a Sunday or public holiday.",
    ],
    greeting: ["你好！今日想睇邊款手袋？", "你好！今天想看哪款手袋？", "Hello! Which bag caught your eye?"],
    thanks: ["唔使客氣！", "不客气！", "You’re very welcome!"],
    other: [
      `你想了解 ${item} 嘅售價、實物細節，定係想約時間試孭？`,
      `你想了解 ${item} 的售价、实物细节，还是到店试背？`,
      `What would you like to know about ${item} — its price, its condition, or how to arrange a viewing?`,
    ],
  };
  return replies[topic][{ hk: 0, zh: 1, en: 2 }[language]];
}

function splitWhatsAppText(text) {
  const sentences = String(text || "").split(/(?<=[。！？!?])/).map(part => part.trim()).filter(Boolean);
  if (sentences.length >= 2) return sentences.slice(0, 3);
  return [String(text || "").trim()].filter(Boolean);
}

export function demoWhatsAppPlan(messages) {
  const latest = messages.filter(message => message.role === "user").at(-1)?.content.trim() || "";
  const parts = splitWhatsAppText(demoReply(messages));
  const messagesOut = parts.map((part, index) => ({
    type: "text",
    text: part,
    quote: index === 0 && /[?？]|price|how much|Kelly|幾錢|有冇/i.test(latest),
  }));
  if (/thank|多謝|唔該|謝謝|谢谢/i.test(latest)) messagesOut.push({ type: "sticker", sticker: "thanks" });
  else if (/price|how much|幾錢|available|有冇/i.test(latest)) messagesOut.push({ type: "sticker", sticker: "ok" });
  return messagesOut;
}

export function demoReply(messages) {
  const customerTurns = messages.filter(message => message.role === "user").reverse();
  const latest = customerTurns[0]?.content.trim() || "";
  const language = replyLanguage(customerTurns);
  const model = customerTurns.map(({ content }) => content.match(modelPattern)?.[0]).find(Boolean);
  let topic = Object.keys(topics).find(key => topics[key].test(latest)) || "other";
  if (["photo", "other"].includes(topic) && /肩[带帶]扣|strap (?:clasp|clip)/i.test(latest)) topic = "strap";
  const discussingVisit = [latest, ...messages.slice(-3, -1).map(({ content }) => content)]
    .some(content => topics.appointment.test(content) || /which day works|邊日|哪天/i.test(content));
  if (dayOrTime.test(latest) && discussingVisit && ["appointment", "other"].includes(topic)) topic = "proposedTime";
  return replyFor(topic, language, model);
}
