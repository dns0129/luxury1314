// Fictional boutique contacts in the customer's WeChat inbox.
export const wechatContacts = {
  wechat: { name: "1314 Luxury", avatar: "ai-mark.svg" },
  showroom: {
    name: "尖沙咀門市", avatar: "kelly-3.jpg",
    initial: [
      { role: "user", content: "我想睇 Kelly 28，星期六可以過嚟試孭嗎？" },
      { role: "assistant", content: "你星期六幾點方便？出發前要同門市確認返隻袋同時段。" },
    ],
    prompts: ["下午三點可以嗎？", "門市喺邊？", "星期六幾點收？"],
  },
  accessories: {
    name: "配件查詢", avatar: "chanel-1.jpg",
    initial: [
      { role: "user", content: "想問 Chanel 呢款有冇跟原盒？" },
      { role: "assistant", content: "你有貨號或者商品截圖嗎？我哋要對返係邊一件，先可以確認配件。" },
    ],
    prompts: ["有冇跟單據？", "想睇肩帶扣位", "運費點計？"],
  },
  condition: {
    name: "手袋細節", avatar: "birkin25.jpg",
    initial: [
      { role: "user", content: "Birkin 25 嘅袋角要點睇？" },
      { role: "assistant", content: "睇袋角最好有四邊嘅自然光近照。你想先睇底角定係五金？" },
    ],
    prompts: ["想睇四角近照", "鎖扣有冇花痕？", "可唔可以到店試孭？"],
  },
};

export const whatsappContacts = {
  whatsapp: { name: "1314 Luxury", avatar: "ai-mark.svg" },
  concierge: {
    name: "Boutique Concierge", avatar: "kelly-3.jpg",
    initial: [
      { role: "user", content: "Which MTR exit is closest to the boutique?" },
      { role: "assistant", content: "Take Exit H at Tsim Sha Tsui station. The boutique is opposite iSQUARE, in Room 803 at 57 Peking Road." },
    ],
    prompts: ["What are your opening hours?", "Could I try on a Kelly 28?", "Saturday morning works for me."],
  },
  sourcing: {
    name: "Bag Enquiries", avatar: "birkin25.jpg",
    initial: [
      { role: "user", content: "I'm looking for a Birkin 25. Does the one I saw come with its box?" },
      { role: "assistant", content: "Could you share the listing or item number? The boutique can check the accessories for that particular bag." },
    ],
    prompts: ["How much is it?", "Can I see photos of the corners?", "Does it come with a dust bag?"],
  },
  delivery: {
    name: "Delivery Desk", avatar: "evelyne-1.jpg",
    initial: [
      { role: "user", content: "Can I get a delivery estimate for a Mini Evelyne?" },
      { role: "assistant", content: "Which city would it be going to? The boutique can check shipping options and timing for that destination." },
    ],
    prompts: ["How much is shipping to London?", "Can I visit the boutique instead?", "What’s the price of the bag?"],
  },
};
