const sampleRows = [
  ["H-001", "Hermès", "Mini Evelyne", "奶茶色 · 銀扣 · U Stamp", "98%", "編織帶、全套配件及單據", "HK$19,500", "在售", "/img/evelyne-1.jpg"],
  ["H-002", "Hermès", "Birkin 25", "杏仁綠 · Togo · 銀扣 · B Stamp", "90%", "全套配件及單據", "詢價", "預留", "/img/birkin25.jpg"],
  ["C-003", "Chanel", "22P Clutch with Chain", "Baby Blue · 淡金扣 · 珍珠鏈條", "", "31 卡、全套配件，無單據", "HK$9,XXX", "待核實", "/img/chanel-1.jpg"],
  ["H-004", "Hermès", "Kelly 28", "76 Blue Indigo · Epsom · 金扣", "98%", "全套配件及單據", "詢價", "在售", "/img/kelly-3.jpg"],
];
export const sampleProducts = sampleRows.map(([sku, brand, name, details, condition, accessories, price, status, image]) =>
  ({sku, brand, name, details, condition, accessories, price, status, image, published: true, revision: 1})
);
// Synthetic acquisition costs and staff selling prices for the inventory demo only.
const demoPrices = new Map([
  ["H-001", { cost: 14200 }],
  ["H-002", { cost: 128000, sale: 158000 }],
  ["C-003", { cost: 6800, sale: 9500 }],
  ["H-004", { cost: 78000, sale: 98000 }],
]);

export function demoProduct(item, prefix = "") {
  const photos = item.images ?? productPhotos(item);
  const images = photos.map(src => src.startsWith("/img/") ? prefix + src : src);
  return { ...item, image: images[0] || "", images, demoPrices: demoPrices.get(item.sku) };
}

const catalogImages = new Set(sampleProducts.map(p => p.image));
const lengths = {sku: 36, brand: 60, name: 100, details: 180, accessories: 180, condition: 80, price: 40};
export function readProduct(body) {
  const item = {};
  for (const [key, max] of Object.entries(lengths)) {
    if (typeof body[key] !== "string" || body[key].length > max) throw new TypeError("商品欄位過長或格式不符");
    item[key] = body[key].trim();
  }
  item.sku = item.sku.toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{0,35}$/.test(item.sku)) throw new TypeError("SKU 請使用字母、數字、連字號或底線");
  if (!item.brand || !item.name) throw new TypeError("請填寫品牌及款式名稱");
  if (!["待整理", "待核實", "在售", "預留", "已售"].includes(body.status)) throw new TypeError("商品狀態有誤");
  const photo = body.image;
  const isUpload = typeof photo === "string" && photo.length < 700000 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(photo);
  if (photo !== "" && !catalogImages.has(photo) && !isUpload) throw new TypeError("請重新選擇商品相片");
  return {...item, status: body.status, image: photo};
}

export function isPublished(item) {
  return item?.published === true && item.status !== "待整理";
}

function productPhotos(item, publicOnly = false, prefix = "") {
  const sku = encodeURIComponent(item.sku);
  const base = publicOnly ? `/api/catalog/${sku}` : `/api/admin/products/${sku}`;
  const images = [];
  if (catalogImages.has(item.image)) images.push(prefix + item.image);
  else if (item.image?.startsWith("data:image/jpeg;base64,")) {
    images.push(base + (publicOnly ? "/image" : "/media/image") + "?v=" + item.revision);
  }
  if (item.sku === "H-001" && item.image === "/img/evelyne-1.jpg")
    images.push(prefix + "/img/evelyne-2.jpg");
  for (const id of item.photoIds || []) images.push(base + "/media/" + id);
  return images;
}

function describeProduct(item, publicOnly, prefix = "") {
  const { sku, brand, name, details, condition, accessories, price, status } = item;
  const images = productPhotos(item, publicOnly, prefix);
  return { sku, brand, name, details, condition, accessories, price, status, image: images[0] || "", images };
}

export function publicProduct(item, prefix = "") {
  return isPublished(item) ? describeProduct(item, true, prefix) : null;
}

export function adminProduct(item) {
  return {
    ...describeProduct(item, false), revision: item.revision,
    published: isPublished(item), hasIntake: item.hasIntake === true,
  };
}
