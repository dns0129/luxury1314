// Keep offsets in the original message so highlights never rewrite the chat text.
const money = /(?:HK\$|US\$|HKD|USD|CNY|RMB|[¥￥$]|港[幣币元]|人民[幣币])\s*\d[\d,]*(?:\.\d+)?(?:[萬万千kK])?|\d[\d,]*(?:\.\d+)?(?:[萬万千kK])?\s*(?:港元|港[幣币]|元|蚊)|(?:[報报售開开特底原實实][價价]|[價价]格|同行[價价]|price(?:d)?(?: at)?)\s*[:：為为係是]?\s*\d[\d,]*(?:\.\d+)?(?:[萬万千kK])?/giu;
const hasAmount = new RegExp(money.source,"iu");
const product = /手袋|這款|这款|呢款|這個袋|这个包|呢個袋|貨號|货号|黑銀|黑金|(?:藍色|蓝色|黑色|金棕色|大象灰)\s*\d{1,2}\s*[號号]|\b(?:herm[eè]s|chanel|dior|fendi|celine|loewe|gucci|prada|birkin|kelly|picotin|lindy|evelyne|constance|flap|puzzle|bag|handbag|sku)\b/iu;
const priceContext = /[報报售標标開开底原特客][價价]|同行[價价]|[價价][格錢钱]|賣|卖|放售|\b(?:price|quote|offer|selling)\b/iu;
const expense = /[運运郵邮餐車车][費费]|手[續续][費费]|奶茶|早餐|午餐|coffee|shipping|postage|taxi/iu;
const budget = /[預预]算|budget/iu;
const cancelled = /(?:唔使|不用|不用再|不必|取消|毋須|无需|無需|不想|唔想).{0,8}(?:[報报詢询問问查搵找][價价貨货]?|買|买)|(?:no need|do not need|don't need|cancel).{0,14}(?:quote|price|stock)/iu;
const asksPrice = /幾(?:多)?錢|几(?:多)?钱|多少[錢钱]|[價价][格錢钱]?(?:是|係)?多少|什[麼么][價价]|咩[價价]|(?:想知(?:道)?|想問|想问|請問|请问|查詢|查询|查下).{0,18}?[價价][格錢钱]?|(?:麻煩|麻烦|幫我|帮我|請|请|可以|可否|能否|求|想要).{0,6}?[報报](?:個|个)?[價价]|[報报](?:個|个)[價价]|\b(?:how much|what(?:'s| is) the price|(?:please|can you|could you).{0,18}(?:price|quote))\b/iu;
const tersePrice = /^(?:[\s:：]*(?:想|請|请)?[詢询問问][價价](?:[\s:：]|$)|.{0,45}?(?:[報报][價价](?:多少|幾多|几多)|[價价][格錢钱]|\bprice)\s*(?:呢|嗎|吗)?$)/iu;
const asksStock = /(?:有(?:現|现)?[貨货])(?=[嗎吗嘛未]|$)|有[冇無无]|有沒有|有没有|(?:有|有現|有现)[貨货](?:嗎|吗|嘛|未)|(?:仲有|還有|还有)(?:嗎|吗|冇)|\b(?:do you (?:have|stock|carry)|is (?:it|this|the .+?) (?:available|in stock))\b/iu;
const seeksProduct = /(?:想|幫我|帮我|有客人?|客人想)[搵揾找]|求[購购]|有客(?:人)?[問问]|\blooking for\b/iu;

export function messageImportance({text, outgoing}) {
  if (outgoing !== false) return null;
  const prices = [], inquiries = [];
  // Do not treat commas inside a formatted amount as a clause boundary.
  for (const clause of text.matchAll(/(?:[^，,。！？!?；;\n]|,(?=\d{3}(?:\D|$)))+/gu)) {
    const phrase = clause[0];
    if (cancelled.test(phrase) || expense.test(phrase)) continue;
    const questionEnding = /[？?]/u.test(text[clause.index + phrase.length] || "") || /[嗎吗嘛未]\s*$/u.test(phrase);
    const shortQuery = questionEnding || /^[\s]*(?:[詢询問问][價价])(?:[\s:：]|$)/u.test(phrase);
    const quotedAmount = !questionEnding && !budget.test(phrase) && hasAmount.test(phrase);
    const priceQuestion = !quotedAmount && (asksPrice.exec(phrase) || (shortQuery && tersePrice.exec(phrase)));
    const term = priceQuestion || asksStock.exec(phrase) || seeksProduct.exec(phrase);
    const stockRequest = term && (product.test(text) || /現貨|现货|有[冇沒有没]?[貨货]|in stock/iu.test(phrase));
    const detailOnly = /(?:有[冇無无]|有沒有|有没有|有).{0,5}(?:盒|塵袋|尘袋|相片|照片|花痕|配件|證書|证书)/u.test(phrase);
    const stockStatement = term && /^有(?:現|现)?[貨货]$/u.test(term[0]) && !questionEnding;
    const asksForProduct = stockRequest && !detailOnly && !stockStatement;
    if (term && (priceQuestion || asksForProduct)) {
      inquiries.push({start:clause.index + term.index, length:term[0].length});
      continue;
    }
    if (budget.test(phrase)) continue;
    for (const match of phrase.matchAll(money)) {
      if (product.test(text) || priceContext.test(text) || phrase.trim() === match[0].trim()) {
        prices.push({start:clause.index + match.index, length:match[0].length});
      }
    }
  }
  if (inquiries.length) return {label:"收到詢價", spans:inquiries};
  if (prices.length) return {label:"收到報價", spans:prices};
  return null;
}

const topics = [
  ["款式偏好", /(?:偏好|喜歡|喜欢|想要|鍾意|钟意).{0,12}(?:色|款|皮|金扣|銀扣|银扣|Kelly|Birkin|Picotin)|有[甚什][麼么][顏颜]色/iu],
  ["補相要求", /(?:補相|补相|補拍|补拍)(?:四角|五金|細節|细节)?|(?:可以看|想看|想睇|可否影|可以影).{0,8}(?:四角|五金|內裡|内里|細節|细节)|細節相|细节照/u],
];

const photoAcknowledgement = /(?:不必|不用|唔使|已經|已经|會安排|会安排|已安排|已補|已补).{0,6}(?:補相|补相|補拍|补拍|拍|相)/u;

export function keyPassages(message) {
  const parts = [];
  for (const sentence of message.text.matchAll(/[^。！？!?；;\n]+[。！？!?；;]*/gu)) {
    let prefix = "";
    let last;
    for (const clause of sentence[0].matchAll(/(?:[^，,]|,(?=\d{3}(?:\D|$)))+[，,]*/gu)) {
      const text = clause[0];
      const marked = messageImportance({...message,text});
      const spans = (marked?.spans || []).map(span => ({...span,label:marked.label}));
      for (const [label,pattern] of topics) {
        if (label === "補相要求" && photoAcknowledgement.test(text)) continue;
        for (const match of text.matchAll(new RegExp(pattern.source, pattern.flags + "g"))) {
          spans.push({start:match.index,length:match[0].length,label});
        }
      }
      if (spans.length) {
        spans.sort((a,b) => a.start - b.start);
        for (const span of spans) span.start += prefix.length;
        last = {text:prefix + text, labels:[...new Set(spans.map(span => span.label))], spans};
        prefix = "";
        parts.push(last);
      } else if (last) last.text += text;
      else prefix += text;
    }
  }
  return parts;
}
