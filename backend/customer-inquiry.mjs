// Only customer-authored text supplies intent, product references and deadlines.
const intent = /幾(?:多錢|錢)|几(?:多钱|钱)|多少(?:錢|钱)|什[麼么][價价]|咩[價价]|[價价](?:[錢钱格位]|多少)|[售標标報报問问詢询查][價价]|[搵揾找]貨|[搵揾找]货|(?:想|要|代|求|幫我|帮我|幫手|帮手)(?:[搵揾找買买]|入手|入一[隻只個个])|求[購购]|想要|(?:有[冇無无沒没]?|仲有|還有|还有)(?:現貨|现货|貨|货)|(?:有冇|有沒有|有没有|有無|有无)(?![人事])|有.{1,36}(?:嗎|吗)|有冇(?:得賣|得卖|得買|得买)|[庫库]存|仲有冇|還有嗎|还有吗|可(?:以|唔可以)預[訂订留]|想(?:預[訂订留]|留貨|留货)|\b(?:how much|(?:do you (?:have|carry|stock)|have you got|is there (?:an? |any )?)\b|(?:price|pricing|cost|quote|quotation)\b|(?:in|any) stock|available|availability|look(?:ing)? for|want to buy|wish to buy|want to purchase|interested in buying|(?:can|could|please|help) (?:you |me )?(?:source|find|reserve|purchase)|need (?:to (?:buy|find)|an? ))/iu;
const unrelated = /[營营]業|营业|開[門门]|开门|[收放上]班|[幾几][點点][關关開开門门]|店址|地址|地[鐵铁]|[運运郵邮][費费]|寄[送往到去]|(?:運|运|送)(?:送|往|到|去)|[手保服代][續续險险務务購购][費费]|關稅|关税|郵資|邮资|快遞|快递|保費|保费|寄[賣卖售]|放售|想[賣卖]|回收|收[購购][價价]|[鑒鑑鉴]定|真假|真[偽伪]|辨[別别]真|保養|保养|維修|维修|\b(?:opening hours|closing time|store hours|address|ship(?:ping)?|postage|delivery|handling fees?|insurance|customs|dut(?:y|ies)|train (?:fare|ticket)|transportation|ticket price|consign\w*|sell(?:ing)?|resale value|authenticat\w*|authenticity|repair\w*)\b/iu;
const detailQuestion = /有.{0,9}(?:盒|相[片機机]|圖片|图片|配件|花痕|磨損|磨损|[證证][書书]|塵袋|尘袋|肩帶|肩带|單據|单据)|\b(?:photo(?:s|graph)?|pictures?|scratches|accessories|what leather|what material|authenticity card)\b/iu;
const explicitSales = /幾錢|几钱|幾多錢|多少[錢钱]|[報报售][價价]|[價价][錢钱格]|有[冇沒有没]?(?:現貨|现货|[貨货])|(?:想|要)[買买]|\b(?:price|quote|how much|in stock|buy|purchase)\b/iu;
const isServiceQuestion = text => unrelated.test(text) || (detailQuestion.test(text) && !explicitSales.test(text));
const declined = /(?:唔|不|無須|无须|不用|唔使|毋須|毋须)(?:再|想|用|需要|要)?(?:幫我|帮我|幫手|帮手)?(?:問價|问价|報價|报价|詢價|询价|找貨|找货|搵貨|[買买找搵揾要])|算[了啦]|取消(?:了|咗)?(?:詢價|询价|報價|报价|訂單|订单)?|只(?:是|係)(?:隨便|随便|睇吓|看看)|\b(?:no longer (?:need|want|interested)|not (?:looking|interested)|(?:do not|don't|don't want to) (?:want|need|buy|quote)|never mind|forget (?:it|the quote)|cancel (?:my |the )?(?:inquiry|order|request))\b/iu;
const negativeRush = /(?:[唔不冇沒没]著?急|唔趕|不[赶趕]|(?:無需|无需|唔使|不用|不需(?:要)?|不要)(?:加急|急件|急|[趕赶])|慢慢[來来]|no (?:rush|hurry)|not (?:in a hurry|urgent|needed (?:today|tomorrow))|whenever)/iu;
const urgent = /(?:比較|比较|相當|相当|非常|真的|有[點点啲]|有些|[好很較较])急|急(?:要|用|需|件|求|單|单)|[趕赶](?:住|用)|緊急|紧急|(?:今日|今天|今晚|即日).{0,10}(?:一定要|要用|要[攞拿取收]|必須|必须|急用|(?:想|要|打算|準備|准备)?[買买]入?|(?:確認|确认|落實|落实)(?:[價价][格錢钱]|[報报][價价]))|(?:必須|必须|需要|一定要).{0,6}(?:今日|今天|今晚)|\b(?:urgent(?:ly)?|need(?:ed)? (?:it |this |the bag )?(?:by )?(?:today|tonight)|must .{0,22}(?:today|tonight))\b/iu;
const high = /盡快|尽快|優先|优先|明(?:天|日|早|晚).{0,12}(?:要|取|拿|攞|用)|(?:需要|必須|必须|要在|想在).{0,8}(?:明天|明日|聽日|听日)|[聽听]日.{0,10}(?:要|攞|取)|\b(?:asap|as soon as possible|by tomorrow|need (?:it |this )?tomorrow|priority)\b/iu;
const priceFollowUp = /^(?:請問|请问|咁|那|那么|那麼|and\s+)?\s*(?:幾錢|几钱|幾多錢|多少钱|多少錢|有[冇沒没]貨|有现货|有庫存|有库存|有貨嗎|有货吗|how much|what(?:'s| is) the price|any stock|price\??|is it available)(?:[呀啊呢嗎吗吖啦啫]|\s+please)?\s*$/iu;
const reference = /(?:[呢嗰這这那依上][一]?\s*[隻只個个款件款]|[剛刚](?:才|先)|呢架|這個|这个|\bit\b|this (?:one|bag|item)|that (?:one|bag|item)|the (?:same|above|previous) (?:one|item|bag))/iu;
const isDecline = text => declined.test(text.replace(negativeRush, ""));
const modelPattern = /(?<![a-z0-9])(?:(?:mini\s+)?(?:kelly|birkin|picotin|evelyne|lindy|constance|bolide|garden party|herbag)|lady dior|book tote|saddle|puzzle|flamenco|le 5 [àa] 7|speedy|neverfull|alma|capucines|pochette m[ée]tis|classic flap|chanel\s*(?:19|22|25|cf)|boy chanel|le boy|baguette|peekaboo|cassette|jodie|andiamo|galleria|jackie|dionysus|le pliage)(?:\s*(?:\d{1,3}(?:cm)?|mini|small|medium|large|bb|pm|mm|gm))?(?![a-z0-9])/giu;
const chineseModels = /(?:鉑金包|铂金包|凱莉包|凯莉包|康斯坦斯|菜籃子|菜篮子|戴妃包|法棍包|流浪包|餃子包|饺子包)(?:\s*\d{1,3})?/gu;
const fold = value => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’‘]/g,"'");
const keyOf = value => fold(value).replace(/[^\p{L}\p{N}]+/gu, "");
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function catalogMatchers(catalog) {
  const rules = new Map();
  for (const item of catalog || []) {
    if (!item?.name || !item.sku || item.published === false) continue;
    const sku = item.sku.toUpperCase();
    rules.set("sku:" + sku, {label:item.name + " (" + sku + ")", term:sku, sku});
    const key = "model:" + keyOf(item.name);
    if (!rules.has(key)) rules.set(key, {label:item.name, term:item.name, skus:new Set()});
    rules.get(key).skus.add(sku);
  }
  return [...rules].map(([key, row]) => {
    const pattern = fold(row.term).split(/\s+/).map(escape).join("\\s*");
    const re = new RegExp("(?<![a-z0-9])" + pattern + "(?![a-z0-9])", "iu");
    // A model name shared by several items cannot identify one SKU.
    if (row.skus?.size === 1) key = "sku:" + [...row.skus][0];
    return {key, label:row.label, re, namedSku:Boolean(row.sku), modelKey:row.sku ? keyOf(row.label.split(" (")[0]) : keyOf(row.term)};
  });
}

function productsIn(text, rules) {
  const normal = fold(text);
  const found = [], occupied = [];
  const candidates = rules.flatMap(rule => {
    const match = rule.re.exec(normal);
    return match ? [{...rule, at:match.index, end:match.index + match[0].length}] : [];
  });
  for (const match of [...text.matchAll(modelPattern), ...text.matchAll(chineseModels)]) {
    const label = match[0];
    candidates.push({key:"model:" + keyOf(match[0]), label, at:match.index,end:match.index+match[0].length, modelKey:keyOf(match[0])});
  }
  const skuModels = new Set(candidates.filter(c=>c.namedSku).map(c=>c.modelKey));
  for (const c of candidates.sort((a,b)=>(b.end-b.at)-(a.end-a.at))) {
    if (occupied.some(([start,end]) => c.at < end && c.end > start)) continue;
    occupied.push([c.at,c.end]);
    if (skuModels.has(c.modelKey) && !c.namedSku) continue;
    if (!found.some(x=>x.key===c.key)) found.push(c);
  }
  return found.sort((a,b)=>a.at-b.at);
}

// For an explicitly requested style outside the catalog, retain the customer's
// own descriptor. Bare categories and pronouns do not identify a product.
function requestedStyle(text) {
  let target = text.match(/(?:求購|求购|想[買买找搵揾]|幫我[搵揾找]|帮我[揾找]|幫手[搵揾找]|帮手找|looking for|want to buy|(?:can|could) you (?:find|source|quote)|please (?:find|source|quote))\s*(.{2,85})/iu)?.[1];
  if (!target) target = text.match(/(?:^|[，,])\s*(?:想問|想问|請問|请问|請幫我查|请帮我查)?\s*(.{2,65}?)\s*(?:幾錢|几钱|多少錢|多少钱|[報报售][價价]|的[價价]格|有[冇沒有没]?[貨货])/iu)?.[1];
  if (!target) target = text.match(/(?:how much (?:is|for)|what(?:'s| is) the price (?:of|for)|give me (?:a |the )?quote (?:on|for))\s+(.{2,68})/iu)?.[1];
  if (!target) return [];
  target = target.split(/[，,。！？!?；;]|\s+(?:for me|please|by tomorrow)\b|幾錢|几钱|多少錢|多少钱|的[價价]格|報價|报价/iu)[0]
    .replace(/^(?:一[款個个隻只件]|an?\s+|the\s+|for\s+|about\s+)/iu,"").replace(/(?:嗎|吗|啦|呢|嘅|的)$/u,"").trim();
  if (target.length < 3 || target.length > 68 || reference.test(target) ||
      /^(?:手?[袋包]|包包|[這这嗰那].*|有沒有|[任什甚哪哪][麼么個个款種种].*|商品|款式|貨品|货品|請問|请问|bag|handbag|item|anything|something|one|it)$/iu.test(target)) return [];
  // A recognizable style reference, model code or qualified bag description is needed.
  const recognizable = /(?:delvaux|goyard|saint laurent|ysl|herm[èe]s|chanel|fendi|loewe|dior|bottega|gucci|prada|louis vuitton|celine|cartier|rolex|愛馬仕|爱马仕|香奈兒|香奈儿|迪奧|迪奥|芬迪|羅意威|罗意威|古馳|古驰|路易威登)|[a-z]{2,}[- ]?\d|(?:款|包|袋|手錶|手表|皮夾|皮夹|錢包|钱包|皮帶|皮带|戒指|項鏈|项链|耳環|耳环)|(?:black|white|tan|brown|red|leather|vintage)\s+.{0,18}(?:bag|tote|clutch|watch)/iu;
  if (!recognizable.test(target)) return [];
  return [{label:target, key:"model:" + keyOf(target)}];
}

export function detectCustomerInquiry(messages, catalog) {
  const last = messages?.at(-1);
  if (last?.role !== "user" || typeof last.content !== "string" || !last.content.trim()) return null;
  const request = last.content.trim();
  const clauses = request.normalize("NFKC").split(/[，,。；;！？!?\n]|\bbut\b|但(?:是)?/iu).filter(Boolean);
  if (isDecline(clauses.at(-1) || "")) return null;
  const relevant = clauses.filter(clause => !isServiceQuestion(clause) && !isDecline(clause)).join(" ").trim();
  if (!relevant) return null;
  const rules = catalogMatchers(catalog);
  if (clauses.some(clause=>isServiceQuestion(clause)) && !clauses.some(clause =>
    !isServiceQuestion(clause) && !isDecline(clause) && intent.test(clause) &&
    (productsIn(clause,rules).length || requestedStyle(clause).length))) return null;
  let products = productsIn(relevant, rules);
  const priority = negativeRush.test(relevant) ? "normal" : urgent.test(relevant) ? "urgent" : high.test(relevant) ? "high" : "normal";
  const buyingDeadline = /急(?:需|要|買|买|求)|(?:想|要)[買买]|\bneed (?:an? |this |it )/iu.test(relevant);
  if (!intent.test(relevant) && !(priority !== "normal" && (buyingDeadline || (!products.length && reference.test(relevant))))) return null;
  if (!products.length) products = requestedStyle(relevant);
  if (!products.length && (reference.test(relevant) || priceFollowUp.test(relevant) || priority !== "normal")) {
    for (const entry of messages.slice(0,-1).filter(m=>m.role === "user").slice(-4).reverse()) {
      if (typeof entry.content !== "string" || isDecline(entry.content) || isServiceQuestion(entry.content)) break;
      const previous = productsIn(entry.content, rules);
      const choices = previous.length ? previous : requestedStyle(entry.content);
      if (!choices.length) continue;
      if (choices.length === 1) products = choices;
      break;
    }
  }
  if (!products.length) return null;
  return {product:products.map(p=>p.label).join(" / "), productKey:products.map(p=>p.key).sort().join("+"), priority, request};
}
