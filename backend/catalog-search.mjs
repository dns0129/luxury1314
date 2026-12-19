const STOP = new Set([
  "the", "and", "for", "you", "have", "this", "that", "with", "from", "what", "whats",
  "price", "please", "about", "want", "need", "looking", "hello", "thanks",
  "請問", "唔該", "唔該晒", "你好", "想問", "想问", "有冇", "有沒有", "有没有",
  "幾錢", "几钱", "多少", "可唔可以", "可以", "今日", "而家", "现在",
]);

function tokens(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map(part => part.trim())
    .filter(part => part.length >= 2 && !STOP.has(part));
}

function haystack(item) {
  return [item.sku, item.brand, item.name, item.details, item.condition, item.accessories, item.price, item.status]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function searchCatalog(catalog, query, limit = 8) {
  const items = Array.isArray(catalog) ? catalog : [];
  const text = String(query || "").trim();
  if (!text) return [];
  const skuHits = items.filter(item => item.sku && text.toUpperCase().includes(String(item.sku).toUpperCase()));
  if (skuHits.length) return skuHits.slice(0, limit);
  const barcodeHits = items.filter(item => item.sku && /^\d{8,}$/.test(String(item.sku)) && text.includes(String(item.sku)));
  if (barcodeHits.length) return barcodeHits.slice(0, limit);

  const words = tokens(text);
  if (!words.length) return [];
  return items
    .map(item => {
      const hay = haystack(item);
      const score = words.reduce((sum, word) => sum + (hay.includes(word) ? (word.length >= 4 ? 3 : 2) : 0), 0)
        + (item.name && text.toLowerCase().includes(String(item.name).toLowerCase()) ? 4 : 0)
        + (item.brand && text.toLowerCase().includes(String(item.brand).toLowerCase()) ? 1 : 0);
      return { item, score };
    })
    .filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score || String(a.item.sku).localeCompare(String(b.item.sku)))
    .slice(0, limit)
    .map(row => row.item);
}

export function catalogFacts(items) {
  return items.map(({ sku, brand, name, details, condition, accessories, price, status }) => ({
    sku: /^(?:MCP-\d{1,9}|\d{8,})$/i.test(String(sku || "")) ? "" : sku,
    brand, name, details, condition, accessories, price, status,
  }));
}

export function conversationQuery(messages) {
  return (Array.isArray(messages) ? messages : [])
    .filter(message => message?.role === "user")
    .slice(-4)
    .map(message => message.content)
    .join("\n");
}
