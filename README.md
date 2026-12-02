# 1314 Luxury 官方網站

粉色系品牌網站，附帶 AI 客服。支援任何 OpenAI 相容的 AI 服務商（OpenAI、DeepSeek、通義千問、Kimi、智譜、Gemini…）。

## 本機演示

執行 `npm run preview`，統一入口為 `http://127.0.0.1:3000/`。官網與門店後台共用這個服務，在網址後加 `admin/` 即可登入。本機已建立 `output/demo_account/owner.json` 時，預覽使用該目錄及店主帳號 `demo_account`，重新啟動會沿用商品、工作單、對話與模擬報告。未建立此帳號的環境沿用原有 `output/手机快速上架预览/`。

## 啟動

```bash
npm install --registry=https://registry.npmmirror.com
cp .env.example .env   # 然後在 .env 填入 AI_API_KEY / AI_BASE_URL / AI_MODEL
npm start              # http://127.0.0.1:3000
```

`.env.example` 已列出各服務商的 `AI_BASE_URL` 範例。未填 API key 時網站照常運作，AI 客服會引導客人改用 WhatsApp。
AI 客服狀態及連線錯誤可在老闆後台查看。

## 老闆 AI 後台

啟動後開啟 `http://127.0.0.1:3000/admin/`，帳號為 `owner`。首次啟動會生成隨機密碼，登入資料放在 `data/admin-access.txt`，也可在首次啟動前透過 `ADMIN_PASSWORD` 指定至少 12 字元的密碼。

- 客戶對話提供完整訊息、回覆時間與模型版本、搜尋、未讀、跟進標記及內部備註，每 15 秒更新。
- AI 調試室可修改指令、店舖知識、模型、API 連線及參數。試聊使用目前草稿，點擊「儲存並生效」後才會套用至新的客服回覆。
- 後台儲存的 AI 設定會優先於 `.env` 及 `ai/system-prompt.mjs`。API key 只保存在伺服器端，後台以空白金鑰欄位沿用既有設定。
- 聊天及設定保存在 `data/`，可用 `DATA_DIR` 調整位置。備份及搬機時需保留整個資料目錄，部署需使用持久磁碟及單一 Node.js 服務實例。
- 從這個版本開始保存網站客服的新對話。訪客以匿名編號識別，登入有效期為 12 小時，重啟服務後需重新登入。

## 檔案說明

| 檔案 | 用途 |
|---|---|
| `public/index.html` | 網頁內容（產品卡、服務、門市資料） |
| `public/styles.css` | 樣式；顏色集中在最頂的 `:root` |
| `public/app.js` | AI 客服聊天視窗、產品展台／大圖、直播間 |
| `live.config.json` | 直播設定：重溫清單、手動開播網址 |
| `public/img/` | Logo 及產品相片（來自 Threads @1314luxury_preowned） |
| `ai/system-prompt.mjs` | AI 客服首次啟動的預設店舖知識及規則，後台儲存後以後台設定為準 |
| `public/admin/` | 老闆後台介面 |
| `backend/workspace.mjs` | 登入驗證、聊天記錄及 AI 設定與調試接口 |
| `server.mjs` | 網頁伺服器 + `/api/chat` + `/api/live`（API key 只存在伺服器端） |

## 手機快速上架

登入 Node.js 後台，在「商品管理」選擇「快速上架」。填寫品牌和款式，貨號留空會自動編配。可同時拍攝或選取最多 6 張商品相片，首張作封面。加入的店內憑證支援 JPEG、PNG、WebP 和 PDF，每件貨品最多 8 份，每份最多 4 MiB，每次上傳合計最多 12 MiB。勾選「立即在品牌官網展示」可公開貨品，亦可先儲存店內草稿。已有貨品可在「檔案與跟進」選「補充相片及憑證」。

開啟「AI 辨識財務資料」會把本次選取的發票及聊天截圖交給店舖設定的 AI 服務。圖片需要視覺模型，PDF 需要該模型支援檔案輸入。可在伺服器以 `INTAKE_AI_MODEL` 指定憑證模型，另設服務商時使用 `INTAKE_AI_BASE_URL` 和 `INTAKE_AI_API_KEY`。憑證會連同商品先行保存，辨識完成後可在商品卡「店內憑證與財務」查看原件、金額、幣別及原文，核對或修改後儲存。遇到辨識失敗、沒有明確金額或沒有設定模型，可手動登記。確認資料歸入該貨號的財務紀錄。

商品、附件與憑證核對紀錄保存在 `DATA_DIR/products.sqlite`。首次使用會匯入既有商品 JSON，保留來源檔案。設定 `INVENTORY_DEMO=1` 使用獨立示例庫；GitHub Pages 維持公開唯讀樣例。

## 直播（Facebook 專頁 1314 Luxury ForLady）

網站「直播間」連接 Facebook 專頁直播。開播時導覽列會顯示「直播中」、出現浮動提示，播放器會直接播放直播。

- **自動偵測**：在 `.env` 填入 `FB_PAGE_ID` 及 `FB_PAGE_TOKEN`（專頁存取權杖），伺服器每分鐘查詢一次，並自動更新重溫清單。
- **手動**：開播時把直播影片網址填入 `live.config.json` 的 `"liveNow"`，完結後清空（約一分鐘內生效，毋須重啟）。
- 重溫清單：未設定權杖時，顯示 `live.config.json` 內的 `replays`，有新直播時手動加上網址即可。

## 查貨、補圖、預約與門市交班

在 Node.js 官網按貨號搜尋已公開的商品，可從詳情提交補圖或到店預約。店員在「商品管理」儲存商品後，官網重新讀取同一份貨品資料。「在售」及「預留」可登記預約；確認到店時間不會更改庫存。顧客用原瀏覽器在商品目錄的「查詢補圖及預約進度」查看回覆與私人相片。

門市交班預設暫停。顧客可照常提交補圖、預約及查閱自己的進度，既有工單與相片會保留。處理工單前請在伺服器設定 `ADMIN_HANDOFFS=1` 並重新啟動；移除設定或改為 `0` 後重新啟動即可再次暫停。

啟用後，店主可在「門市交班 → 管理交班店員」新增獨立帳號。店員可認領未分派的工作單，登記補圖、確認預約或交給下一班。接班人可看到原說明與處理紀錄；內部備註只在後台顯示。停用店員後，店主可重新分派其工作單。

工作單及私人補圖保存在 `DATA_DIR/service-cases.sqlite`，店員帳號保存在 `DATA_DIR/staff.json`。示例模式使用獨立的 `-demo` 檔案。顧客身份由本站 cookie 識別，清除 cookie 或更換瀏覽器後無法自行取回原記錄。GitHub Pages 僅供查閱樣例。

## 老闆後台的消息巡查員

登入後選「消息巡查員」。可依渠道、是否同行及訊息方向搜尋，開啟記錄查看原文，或按「儲存為線索」保留搜尋結果。範圍為 WhatsApp 私訊及已取得的同行私訊。最近對話、巡查私訊及貨源的摘要從右側開啟，左側導覽可照常使用。「查看完整對話」可另開原文。

官網 AI 對話中的明確商品問價或查貨會自動登記為「收到詢價」，同一對話對同款商品的補充會追加在進行中的案件。店員可在「訊息巡查員 → 手動登記」建案，在本人案件上調整「詢價／收到詢價／發出採購邀請」及綠色一般、黃色優先、紅色緊急。採購邀請標籤記錄業務進度；實際發送需經門市渠道處理。

在「匯入私訊」可載入 WhatsApp 的文字匯出檔、登記其他渠道的同行私訊，或貼入單則訊息。匯入文字檔時，請確認匯出日期格式、時區及自己的發言名稱。再次匯入同一段對話時沿用原聯絡人名稱，方便辨識重複記錄。頁面提供批量 JSON 欄位範例。

正式私訊保存在 `DATA_DIR/patrol.json`。設置 `PATROL_DEMO=1` 可使用獨立樣例庫 `patrol-demo.json`。

在本機 `PATROL_DEMO=1` 的演示工作台，進入「訊息巡查員 → 詢價案件」。選一宗詢價或建立新案，記錄客戶、必須符合的條件、偏好及負責人。「匯入群聊」接受脫敏的 WhatsApp 文字匯出或貼上的原文，內附報價、改價及售出示例。「用 Pi 巡查群聊」會將演示詢價與群聊原文交給本機已登入的 Pi 或 Codex 訂閱模型比對。

在候選貨源點「核貨」，查閱原文及變更，確認幣種、同行價格性質、成色依據、貨況與該客戶的售價。選擇可約看的貨源後，可預覽或用 Pi 整理，再確認投遞到該案件的模擬收件箱。若貨況或客價在預覽後變更，請重新核貨。案件可按負責人及進度篩選，並可登記約看或繼續等貨。演示案件、群聊、貨源及收件記錄持久保存在 `DATA_DIR/patrol-flow-demo.json`；舊版已送報告會帶入歷史收件記錄。

## 巡查員的 WhatsApp 私訊來源

在正式資料模式填妥 `WHATSAPP_PATROL_PHONE_NUMBER_ID`、`WHATSAPP_PATROL_VERIFY_TOKEN` 和 `WHATSAPP_PATROL_APP_SECRET` 並重啟後，可把已授權商務帳號的 HTTPS 回調指向 `/webhooks/whatsapp/patrol`。在 Meta 訂閱 `messages` 以接收該號碼的一對一文字訊息，以及圖片、影片和文件的文字說明。原始媒體留在 WhatsApp。`PATROL_DEMO=1` 會關閉回調。

採用 WhatsApp Business App 共存方案的帳號可另訂閱 `smb_message_echoes`，接收由 App 或支援的關聯裝置發出的訊息。一般 Cloud API 的出站狀態回執僅提供訊息編號和送達等狀態；如需其正文，可從原發送系統匯入。巡查員保存首次收到的訊息內容，同一訊息 ID 的重送會去重。這個接收入口不會發送訊息、回溯歷史或同步編輯及撤回。詳見 [Meta 訊息回調](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/) 及 [Business App 發送回聲](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/smb_message_echoes/)。

## GitHub Pages

[品牌網站](https://dns0129.github.io/luxury1314/) · [後台唯讀預覽](https://dns0129.github.io/luxury1314/admin/)

推送到 `main` 後，GitHub Actions 會重新產生並發布靜態網站。商品管理展示內建樣例，門市查詢可在 WhatsApp 確認後發送。更新 `live.config.json` 並推送即可更新重溫清單。

正式帳號登入、商品寫入、AI 對話及私訊回調由 Node.js 服務提供。請依上方啟動說明運行，並為 `DATA_DIR` 配置持久儲存。
