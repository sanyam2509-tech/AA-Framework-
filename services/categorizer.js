const { GoogleGenerativeAI } = require("@google/generative-ai");

const CATEGORY_RULES = [
  { category: "FOOD", keywords: ["zomato", "swiggy", "restaurant", "cafe", "dining", "food"] },
  { category: "SHOPPING", keywords: ["amazon", "flipkart", "myntra", "ajio", "store", "shopping"] },
  { category: "INCOME", keywords: ["salary", "interest", "refund", "cashback", "credited", "bonus"] },
  { category: "TRANSFER", keywords: ["upi", "imps", "neft", "rtgs", "transfer", "bank transfer"] },
  { category: "BILLS", keywords: ["electricity", "recharge", "broadband", "water", "gas", "bill", "mobile"] },
];

const ALLOWED_CATEGORIES = new Set([
  "FOOD",
  "SHOPPING",
  "INCOME",
  "TRANSFER",
  "BILLS",
  "OTHER",
]);

let modelInstance = null;

function getGeminiModel() {
  if (!process.env.GEMINI_API_KEY) {
    return null;
  }

  if (!modelInstance) {
    const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    modelInstance = client.getGenerativeModel({
      model: process.env.GEMINI_MODEL || "gemini-1.5-flash",
    });
  }

  return modelInstance;
}

function normalizeCategory(value) {
  const normalized = String(value || "").trim().toUpperCase();
  return ALLOWED_CATEGORIES.has(normalized) ? normalized : "OTHER";
}

function categorizeByRules(text) {
  const haystack = String(text || "").toLowerCase();

  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((keyword) => haystack.includes(keyword))) {
      return rule.category;
    }
  }

  return null;
}

async function categorizeWithGemini(text) {
  const model = getGeminiModel();
  if (!model) {
    return "OTHER";
  }

  const prompt = `Classify this financial transaction into one category:
FOOD, SHOPPING, INCOME, TRANSFER, BILLS, OTHER

Transaction: ${text}

Return category only.`;

  try {
    const result = await model.generateContent(prompt);
    const response = await result.response;
    return normalizeCategory(response.text());
  } catch (error) {
    console.warn("[categorizer] Gemini categorization failed", { error: error.message });
    return "OTHER";
  }
}

async function categorizeTransaction(input) {
  const text = [input?.merchant, input?.description, input?.type].filter(Boolean).join(" ");
  const ruleCategory = categorizeByRules(text);

  if (ruleCategory) {
    return ruleCategory;
  }

  if (input?.type === "income") {
    return "INCOME";
  }

  return categorizeWithGemini(text);
}

module.exports = {
  ALLOWED_CATEGORIES,
  normalizeCategory,
  categorizeTransaction,
};
