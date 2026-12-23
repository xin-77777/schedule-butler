/**
 * Gemini 2.5 Flash 視覺辨識 API 封裝
 * 注意：API Key 僅由使用者於「設定與備份」輸入並存於瀏覽器 localStorage，程式碼絕不內嵌金鑰
 */

import { dataUrlToBase64 } from './image-utils.js';

const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

const VALID_CATEGORIES = ['日用品', '清潔', '化妝水棉片', '精華液', '乳液', '其他'];

function parseStrictJson(text) {
  if (!text) throw new Error('Gemini 未回傳有效內容');
  const trimmed = text.trim();
  const fenced = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  return JSON.parse(fenced);
}

async function callGemini(apiKey, payload) {
  const key = (apiKey || '').trim();
  if (!key) {
    throw new Error('尚未設定 Gemini API Key，請先至「設定備份」分頁貼上金鑰。');
  }

  const res = await fetch(`${GEMINI_ENDPOINT}?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `API 請求失敗（HTTP ${res.status}）`;
    throw new Error(msg);
  }

  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('無法從 AI 回應中取得辨識文字');
  }
  return text;
}

/**
 * 測試 Gemini API Key 連線是否正常
 */
export async function testGeminiConnection(apiKey) {
  const text = await callGemini(apiKey, {
    contents: [{ parts: [{ text: '請僅回覆 OK' }] }],
    generationConfig: { maxOutputTokens: 16, temperature: 0 }
  });
  return { ok: true, reply: text.trim() };
}

/**
 * 拍包裝自動辨識效期、品名與建議分類
 */
export async function analyzePackagingImage(apiKey, dataUrl) {
  const { mimeType, base64 } = dataUrlToBase64(dataUrl);
  const prompt = [
    '你是一位專門整理台灣日用品與保養品庫存的助理。請分析這張商品包裝照片，並只回傳一個合法 JSON 物件：',
    '{',
    '  "productName": "品牌與品名（若照片看不出來請回傳空字串）",',
    '  "expiryDate": "有效日期 YYYY-MM-DD（若只印到年月如 2027/08 請轉為該月月底 2027-08-31；若僅印製造日期 MFG 與保存期限例如 3 年，請自動推算有效日期並轉為 YYYY-MM-DD；若完全找不到日期則回傳空字串）",',
    '  "suggestedCategory": "從以下六個選項中擇一：日用品、清潔、化妝水棉片、精華液、乳液、其他"',
    '}'
  ].join('\n');

  const text = await callGemini(apiKey, {
    contents: [
      {
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: base64 } }
        ]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1
    }
  });

  const parsed = parseStrictJson(text);
  const category = VALID_CATEGORIES.includes(parsed.suggestedCategory)
    ? parsed.suggestedCategory
    : '其他';
  const expiryDate = /^\d{4}-\d{2}-\d{2}$/.test(parsed.expiryDate || '') ? parsed.expiryDate : '';

  return {
    productName: typeof parsed.productName === 'string' ? parsed.productName.trim() : '',
    expiryDate,
    suggestedCategory: category
  };
}

/**
 * 拍台灣電子發票或購物明細，自動擷取消費日期、店家與品項金額陣列
 */
export async function analyzeReceiptImage(apiKey, dataUrl) {
  const { mimeType, base64 } = dataUrlToBase64(dataUrl);
  const prompt = [
    '你是一位台灣電子發票與購物明細記帳助理。請分析這張發票或購物明細照片，並只回傳一個合法 JSON 物件：',
    '{',
    '  "purchaseDate": "消費日期 YYYY-MM-DD（民國年請自動加 1911 轉西元年，找不到則回傳空字串）",',
    '  "storeName": "店家或通路名稱（例如屈臣氏、康是美、Olive Young、寶雅等）",',
    '  "items": [',
    '    { "name": "商品品名", "quantity": 1, "amount": 199 }',
    '  ]',
    '}',
    '規則：amount 為該品項小計新台幣整數金額（純數字），quantity 為正整數；排除純找零、載具或發票號碼行。'
  ].join('\n');

  const text = await callGemini(apiKey, {
    contents: [
      {
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: base64 } }
        ]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1
    }
  });

  const parsed = parseStrictJson(text);
  const purchaseDate = /^\d{4}-\d{2}-\d{2}$/.test(parsed.purchaseDate || '')
    ? parsed.purchaseDate
    : '';
  const storeName = typeof parsed.storeName === 'string' ? parsed.storeName.trim() : '';
  const items = Array.isArray(parsed.items)
    ? parsed.items
        .map((it) => ({
          name: String(it?.name || '').trim(),
          quantity: Math.max(1, Math.round(Number(it?.quantity) || 1)),
          amount: Math.max(0, Math.round(Number(it?.amount) || 0))
        }))
        .filter((it) => it.name)
    : [];

  return { purchaseDate, storeName, items };
}
