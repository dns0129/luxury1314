# 1314 Luxury 客服智能體

這是一份可獨立交給 GPT 的客服包。它包含回覆規則、查貨過濾，以及一個試聊網頁。試聊不會寫入官網客人對話，也不會發送 WhatsApp。

## 怎麼試

需要 Node.js 24。

```bash
npm install
cp .env.example .env
# 在 .env 填入 AI_API_KEY、AI_BASE_URL、AI_MODEL
npm start
```

打開 `http://127.0.0.1:3014/`。頁面可以切換「網站」和「WhatsApp」。

沒有 API key 時，頁面仍可打開，送出後會看到門市聯絡提示。

```bash
npm test
```

## 回覆方式

網站：有禮貌、句子完整，像真人，一則最多兩個 emoji，例如 😊 ✨。

WhatsApp：短句粵語，可引用客人上一句，長回覆拆成幾則，道謝或確認時可發一張表情。表情只有 thanks、wait、ok、love、sorry。

## 查貨

這份獨立包會讀：

- 香港官網公開目錄 `https://43.103.52.76/api/catalog`
- Google 試算表「庫存表(未售)」的品牌、品名、條碼、銷售價
- 若設定 `SHOP_DATA_DIR` 且其中有 `products.sqlite`，讀其中 `MCP-` 開頭的店內庫存

給模型的資料最多 6 件，而且會拿掉條碼、MCP 編號、來貨價、貨主和客人資料。款式相近只可追問，不能當成報價或有貨證明。銷售價空白或是 0 時只說詢價。

香港正式站還有更完整的核價：店內 SQLite 先做款式辨認，未售／存貨快取和 MCP 條碼都對上、而且價錢大於 0，才可以向客人報手袋價錢或現貨。這份包沒有接上正式站的 MCP 金鑰和快取庫，所以不能代替正式站報價。

## 檔案

| 檔案 | 用途 |
|---|---|
| `ai/system-prompt.mjs` | 客服底稿 |
| `ai/whatsapp-reply.mjs` | WhatsApp 拆句、引用、表情 |
| `backend/catalog-search.mjs` | 公開欄位搜尋，隱藏內部編號 |
| `backend/shop-catalog.mjs` | 讀官網目錄、未售表和本機 MCP 庫存 |
| `backend/reply.mjs` | 組裝提示並呼叫 OpenAI 相容服務 |
| `server.mjs` | 試聊頁和 `/api/cs-test` |
| `public/cs-test/` | 試聊網頁 |

不要把 `.env`、API key、`products.sqlite` 原文或試算表整表放進對話。
