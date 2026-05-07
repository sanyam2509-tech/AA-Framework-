const { randomUUID } = require("crypto");
const { categorizeTransaction, normalizeCategory } = require("./categorizer");

const JSON_START_PATTERN = /^\s*[\[{]/;
const TEXT_LINE_SPLIT_PATTERN = /\r?\n|;/;
const TRANSACTION_ARRAY_KEYS = new Set([
  "transactions",
  "transaction",
  "txns",
  "entries",
  "records",
  "statement",
]);

const TITLE_FIELD_CANDIDATES = [
  "description",
  "narration",
  "remark",
  "remarks",
  "merchant",
  "merchantName",
  "payee",
  "name",
  "title",
  "txnDesc",
  "details",
];

const AMOUNT_FIELD_CANDIDATES = [
  "amount",
  "txnAmount",
  "transactionAmount",
  "value",
  "amt",
  "netAmount",
  "creditAmount",
  "debitAmount",
];

const DATE_FIELD_CANDIDATES = [
  "date",
  "txnDate",
  "transactionDate",
  "valueDate",
  "postedDate",
  "createdAt",
  "timestamp",
];

const TYPE_FIELD_CANDIDATES = [
  "type",
  "transactionType",
  "drCr",
  "creditDebitIndicator",
  "entryType",
  "direction",
  "mode",
];

const TITLE_STOP_WORDS = new Set([
  "food",
  "order",
  "txn",
  "txnid",
  "transaction",
  "payment",
  "paid",
  "debit",
  "credit",
  "upi",
  "via",
  "to",
  "from",
  "purchase",
  "merchant",
  "online",
  "offline",
  "bank",
  "transfer",
]);

const HOLDING_ARRAY_KEYS = new Set(["holdings", "positions", "securities", "investments", "assets"]);

function logParsing(level, message, context = {}) {
  const logger = console[level] || console.log;
  logger(`[normalizer] ${message}`, context);
}

function hasMeaningfulText(value) {
  return Boolean(value) && String(value).trim().length > 0;
}

function toIST(date) {
  if (!date) {
    return null;
  }

  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(parsed);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function safeJsonParse(rawInput) {
  if (typeof rawInput !== "string" || !JSON_START_PATTERN.test(rawInput)) {
    return rawInput && typeof rawInput === "object" ? rawInput : null;
  }

  try {
    return JSON.parse(rawInput);
  } catch (error) {
    logParsing("warn", "JSON parse failed, falling back to plain-text extraction", {
      error: error.message,
    });
    return null;
  }
}

function pickFirstField(record, candidates) {
  for (const key of candidates) {
    if (record[key] !== undefined && record[key] !== null && String(record[key]).trim() !== "") {
      return record[key];
    }
  }

  return null;
}

function looksLikeTransaction(record) {
  if (!isPlainObject(record)) {
    return false;
  }

  const hasAmount = pickFirstField(record, AMOUNT_FIELD_CANDIDATES) !== null;
  const hasDescription = pickFirstField(record, TITLE_FIELD_CANDIDATES) !== null;
  const hasDate = pickFirstField(record, DATE_FIELD_CANDIDATES) !== null;

  return hasAmount || (hasDescription && hasDate);
}

function mapTransactionRecord(record, parentContext = {}) {
  return {
    id: record.id || record.transactionId || record.txnId || randomUUID(),
    description: pickFirstField(record, TITLE_FIELD_CANDIDATES),
    amount: pickFirstField(record, AMOUNT_FIELD_CANDIDATES),
    date: pickFirstField(record, DATE_FIELD_CANDIDATES),
    typeHint: pickFirstField(record, TYPE_FIELD_CANDIDATES),
    category: record.category || record.txnCategory || null,
    raw: record,
    parentContext,
  };
}

function mapHoldingRecord(record, parentContext = {}) {
  return {
    id: record.id || record.holdingId || record.isin || randomUUID(),
    raw: record,
    parentContext,
  };
}

function buildNextContext(node, parentContext = {}, overrides = {}) {
  return {
    accountType: node.accountType || node.type || parentContext.accountType || null,
    accountName: node.accountName || node.name || parentContext.accountName || null,
    source: node.source || parentContext.source || null,
    containerKey: parentContext.containerKey || null,
    sourceType: parentContext.sourceType || null,
    ...overrides,
  };
}

function walkForTransactions(node, results, parentContext = {}) {
  if (Array.isArray(node)) {
    for (const item of node) {
      walkForTransactions(item, results, parentContext);
    }
    return;
  }

  if (!isPlainObject(node)) {
    return;
  }

  const nextContext = buildNextContext(node, parentContext);

  for (const [key, value] of Object.entries(node)) {
    if (Array.isArray(value) && TRANSACTION_ARRAY_KEYS.has(key.toLowerCase())) {
      for (const entry of value) {
        if (looksLikeTransaction(entry)) {
          results.push(mapTransactionRecord(entry, nextContext));
        } else {
          walkForTransactions(entry, results, nextContext);
        }
      }
      continue;
    }

    walkForTransactions(value, results, buildNextContext(node, nextContext, {
      containerKey: Array.isArray(value) ? key : nextContext.containerKey,
    }));
  }

  if (looksLikeTransaction(node)) {
    results.push(mapTransactionRecord(node, nextContext));
  }
}

function dedupeTransactions(records) {
  const seen = new Set();
  const deduped = [];

  for (const record of records) {
    const fingerprint = [
      record.id,
      record.description,
      record.amount,
      record.date,
      record.typeHint,
    ].join("|");

    if (seen.has(fingerprint)) {
      continue;
    }

    seen.add(fingerprint);
    deduped.push(record);
  }

  return deduped;
}

function extractTransactions(parsedInput) {
  const results = [];

  if (parsedInput === null || parsedInput === undefined) {
    return results;
  }

  walkForTransactions(parsedInput, results);

  if (!results.length && Array.isArray(parsedInput)) {
    for (const record of parsedInput) {
      if (looksLikeTransaction(record)) {
        results.push(mapTransactionRecord(record));
      }
    }
  }

  const deduped = dedupeTransactions(results);
  logParsing("info", "Extracted transactions", { count: deduped.length });
  return deduped;
}

function looksLikeHolding(record) {
  if (!isPlainObject(record)) {
    return false;
  }

  return Boolean(
    record.isin ||
      record.folioNumber ||
      record.quantity !== undefined ||
      record.units !== undefined ||
      record.currentValue !== undefined ||
      record.instrumentName ||
      record.schemeName
  );
}

function walkForHoldings(node, results, parentContext = {}) {
  if (Array.isArray(node)) {
    for (const item of node) {
      walkForHoldings(item, results, parentContext);
    }
    return;
  }

  if (!isPlainObject(node)) {
    return;
  }

  const nextContext = buildNextContext(node, parentContext);

  for (const [key, value] of Object.entries(node)) {
    if (Array.isArray(value) && HOLDING_ARRAY_KEYS.has(key.toLowerCase())) {
      for (const entry of value) {
        if (looksLikeHolding(entry)) {
          results.push(mapHoldingRecord(entry, buildNextContext(node, nextContext, {
            containerKey: key,
            sourceType: "demat",
          })));
        } else {
          walkForHoldings(entry, results, buildNextContext(node, nextContext, { containerKey: key }));
        }
      }
      continue;
    }

    walkForHoldings(value, results, buildNextContext(node, nextContext, {
      containerKey: Array.isArray(value) ? key : nextContext.containerKey,
    }));
  }
}

function extractHoldings(parsedInput) {
  const results = [];
  if (parsedInput === null || parsedInput === undefined) {
    return results;
  }

  walkForHoldings(parsedInput, results);
  logParsing("info", "Extracted holdings", { count: results.length });
  return results;
}

function collectSourceScopedTransactions(parsedInput) {
  const scoped = {
    bank: [],
    card: [],
    demat: [],
  };

  if (!isPlainObject(parsedInput)) {
    return scoped;
  }

  const fipData = parsedInput.fip_data && isPlainObject(parsedInput.fip_data) ? parsedInput.fip_data : parsedInput;

  const containers = [
    { key: "accounts", sourceType: "bank" },
    { key: "cards", sourceType: "card" },
    { key: "demat", sourceType: "demat" },
  ];

  for (const container of containers) {
    const records = Array.isArray(fipData[container.key]) ? fipData[container.key] : [];
    for (const record of records) {
      const extracted = [];
      walkForTransactions(record, extracted, buildNextContext(record, {
        containerKey: container.key,
        sourceType: container.sourceType,
      }));
      scoped[container.sourceType].push(...extracted);
    }
  }

  return scoped;
}

function cleanAmount(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return {
      amount: Math.abs(value),
      sign: Math.sign(value) || 1,
      raw: value,
    };
  }

  if (value === null || value === undefined) {
    return { amount: null, sign: 0, raw: value };
  }

  const normalized = String(value)
    .trim()
    .replace(/[₹,\s]/g, "")
    .replace(/[^\d.+-]/g, "");

  if (!normalized) {
    return { amount: null, sign: 0, raw: value };
  }

  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) {
    logParsing("warn", "Failed to parse amount", { value });
    return { amount: null, sign: 0, raw: value };
  }

  return {
    amount: Math.abs(parsed),
    sign: Math.sign(parsed) || 1,
    raw: value,
  };
}

function normalizeDate(value) {
  if (!value) {
    return null;
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }

  const raw = String(value).trim();
  if (!raw) {
    return null;
  }

  const separatorMatch = raw.match(/^(\d{1,4})[/-](\d{1,2})[/-](\d{1,4})$/);
  if (separatorMatch) {
    let year;
    let month;
    let day;

    if (separatorMatch[1].length === 4) {
      year = Number(separatorMatch[1]);
      month = Number(separatorMatch[2]);
      day = Number(separatorMatch[3]);
    } else {
      day = Number(separatorMatch[1]);
      month = Number(separatorMatch[2]);
      year = Number(separatorMatch[3]);
      if (year < 100) {
        year += 2000;
      }
    }

    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }

  const compactMatch = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compactMatch) {
    const parsed = new Date(
      Date.UTC(Number(compactMatch[1]), Number(compactMatch[2]) - 1, Number(compactMatch[3]))
    );
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }

  const direct = new Date(raw);
  if (!Number.isNaN(direct.getTime())) {
    return direct.toISOString();
  }

  logParsing("warn", "Failed to normalize date", { value });
  return null;
}

function cleanDescription(text) {
  return String(text || "")
    .replace(/[|/\\]+/g, " ")
    .replace(/\b(?:upi|pos|imps|neft|rtgs|vpa|txn|txnid|ref|utr|card|debit|credit)\b/gi, " ")
    .replace(/\b\d{6,}\b/g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/[^\p{L}\p{N}\s&]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractMerchant(description, rawRecord = {}) {
  const original = String(description || "").trim();
  const cleaned = cleanDescription(original);
  const searchable = cleaned || original;

  if (!searchable) {
    return rawRecord.raw?.merchant || rawRecord.raw?.merchantName || null;
  }

  const prioritizedPatterns = [
    /\b(zomato|swiggy|amazon|flipkart|salary|electricity|recharge)\b/i,
  ];

  for (const pattern of prioritizedPatterns) {
    const match = searchable.match(pattern);
    if (match) {
      return match[1];
    }
  }

  const tokens = searchable
    .split(" ")
    .filter(Boolean)
    .filter((token) => !/^\d+$/.test(token));

  const filtered = tokens.filter((token) => !TITLE_STOP_WORDS.has(token.toLowerCase()));

  if (filtered.length) {
    return filtered[0];
  }

  if (tokens.length) {
    return tokens[0];
  }

  return rawRecord.raw?.merchant || rawRecord.raw?.merchantName || null;
}

function formatTitle(value) {
  const cleaned = cleanDescription(value)
    .split(" ")
    .filter(Boolean)
    .filter((token) => !TITLE_STOP_WORDS.has(token.toLowerCase()))
    .slice(0, 2)
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1).toLowerCase())
    .join(" ");

  if (!cleaned) {
    return null;
  }

  return cleaned;
}

function cleanTitle(merchant, description, rawRecord = {}) {
  const candidates = [
    merchant,
    rawRecord.raw?.merchant,
    rawRecord.raw?.merchantName,
    description,
    rawRecord.raw?.description,
    rawRecord.raw?.narration,
    rawRecord.raw?.details,
    rawRecord.raw?.remark,
    rawRecord.raw?.remarks,
  ];

  for (const candidate of candidates) {
    const formatted = formatTitle(candidate);
    if (formatted) {
      return formatted;
    }
  }

  return null;
}

function inferType(record, amountDetails) {
  const hintText = [
    record.typeHint,
    record.description,
    record.raw?.creditDebitIndicator,
    record.raw?.drCr,
    record.raw?.entryType,
    record.raw?.mode,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (/\b(credit|cr|salary|refund|interest|cashback|income|deposit|received)\b/.test(hintText)) {
    return "income";
  }

  if (/\b(debit|dr|purchase|spent|expense|withdrawal|payment|paid)\b/.test(hintText)) {
    return "expense";
  }

  if (amountDetails.sign > 0 && /\+\d/.test(String(amountDetails.raw || ""))) {
    return "income";
  }

  if (amountDetails.sign < 0) {
    return "expense";
  }

  return "expense";
}

function computeConfidence({ merchant, title, category, description, type, amount }) {
  const hasMerchant = Boolean(merchant && formatTitle(merchant));
  const hasCategory = Boolean(category && category !== "OTHER");
  const hasDescription = hasMeaningfulText(description);
  const normalizedTitle = String(title || "").trim();

  let score = 0.2;

  if (hasMerchant && hasCategory) {
    score = 0.9;
  } else if (hasMerchant || hasCategory) {
    score = 0.65;
  } else if (hasDescription && normalizedTitle && normalizedTitle !== "Unrecognized Transaction") {
    score = 0.45;
  }

  if (type === "income" && category === "INCOME") {
    score += 0.05;
  }

  if (amount === null) {
    score -= 0.15;
  }

  if (normalizedTitle === "Unrecognized Transaction") {
    score = 0.2;
  }

  return Math.max(0, Math.min(1, Number(score.toFixed(2))));
}

function getFallbackTitle(transaction) {
  const candidates = [
    transaction.raw?.merchant,
    transaction.raw?.merchantName,
    transaction.raw?.description,
    transaction.raw?.narration,
    transaction.raw?.details,
    transaction.raw?.remark,
    transaction.raw?.remarks,
    transaction.description,
  ];

  for (const candidate of candidates) {
    const formatted = formatTitle(candidate);
    if (formatted) {
      return formatted;
    }
  }

  const txnId =
    transaction.raw?.txn_id ||
    transaction.raw?.txnId ||
    transaction.raw?.transactionId ||
    transaction.id;

  if (hasMeaningfulText(txnId)) {
    return String(txnId).trim();
  }

  return "Unrecognized Transaction";
}

function inferSchemaType(transaction) {
  if (transaction.parentContext?.sourceType) {
    return transaction.parentContext.sourceType;
  }

  const signals = [
    transaction.parentContext?.containerKey,
    transaction.parentContext?.accountType,
    transaction.parentContext?.accountName,
    transaction.raw?.accountType,
    transaction.raw?.type,
    transaction.raw?.productType,
    transaction.raw?.securityType,
    transaction.raw?.instrumentType,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (/\b(card|credit card|visa|mastercard|rupay|amex)\b/.test(signals)) {
    return "card";
  }

  if (
    /\b(demat|broker|trading|equity|mutual fund|mf|stock|share|isin|folio|security)\b/.test(signals) ||
    transaction.raw?.isin ||
    transaction.raw?.folioNumber ||
    transaction.raw?.quantity !== undefined
  ) {
    return "demat";
  }

  return "bank";
}

function inferDematAction(transaction) {
  const text = [
    transaction.description,
    transaction.typeHint,
    transaction.raw?.transactionType,
    transaction.raw?.entryType,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (/\b(buy|purchase|allotment|sip)\b/.test(text)) {
    return "BUY";
  }

  if (/\b(sell|redeem|redemption)\b/.test(text)) {
    return "SELL";
  }

  if (/\b(dividend|payout|interest)\b/.test(text)) {
    return "DIVIDEND";
  }

  return "OTHER";
}

function inferCardTransactionKind(transaction) {
  const text = [
    transaction.description,
    transaction.typeHint,
    transaction.raw?.description,
    transaction.raw?.details,
    transaction.raw?.narration,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (/\b(card bill|credit card payment|cc payment|autopay|outstanding due|payment received)\b/.test(text)) {
    return "CARD_REPAYMENT";
  }

  if (/\b(fee|finance charge|interest charge|late fee)\b/.test(text)) {
    return "CARD_CHARGE";
  }

  if (/\b(refund|reversal)\b/.test(text)) {
    return "CARD_REFUND";
  }

  return "CARD_SPEND";
}

function buildHoldingSchemaRecord(holding) {
  return {
    id: holding.id,
    schema_type: "DEMAT_HOLDING",
    source_name: holding.parentContext?.accountName || null,
    source_type: holding.parentContext?.accountType || null,
    instrument_name:
      holding.raw?.instrumentName || holding.raw?.securityName || holding.raw?.schemeName || null,
    isin: holding.raw?.isin || null,
    folio_number: holding.raw?.folioNumber || null,
    quantity: holding.raw?.quantity ?? holding.raw?.units ?? holding.raw?.shares ?? null,
    unit_price: holding.raw?.unitPrice ?? holding.raw?.price ?? holding.raw?.nav ?? null,
    current_value: holding.raw?.currentValue ?? holding.raw?.marketValue ?? null,
    holding_type: holding.raw?.holdingType || holding.raw?.assetClass || null,
  };
}

function buildSchemaRecord(baseRecord, transaction) {
  const schemaType = inferSchemaType(transaction);
  const common = {
    ...baseRecord,
    schema_type: schemaType.toUpperCase(),
    source_name: transaction.parentContext?.accountName || null,
    source_type: transaction.parentContext?.accountType || null,
  };

  if (schemaType === "card") {
    return {
      ...common,
      card_last4: transaction.raw?.last4 || transaction.raw?.cardLast4 || null,
      card_network: transaction.raw?.network || transaction.raw?.cardNetwork || null,
      card_transaction_kind: inferCardTransactionKind(transaction),
    };
  }

  if (schemaType === "demat") {
    return {
      ...common,
      instrument_name:
        transaction.raw?.instrumentName ||
        transaction.raw?.securityName ||
        transaction.raw?.schemeName ||
        baseRecord.title,
      isin: transaction.raw?.isin || null,
      quantity:
        transaction.raw?.quantity ??
        transaction.raw?.units ??
        transaction.raw?.shares ??
        null,
      unit_price:
        transaction.raw?.unitPrice ??
        transaction.raw?.price ??
        transaction.raw?.nav ??
        null,
      demat_action: inferDematAction(transaction),
    };
  }

  return {
    ...common,
    bank_transaction_kind: common.category === "INCOME" ? "CREDIT" : "DEBIT",
    counterparty: baseRecord.title,
  };
}

function parsePlainTextTransaction(line) {
  const amountMatch = String(line).match(/[+-]?\s*₹?\s*\d[\d,]*(?:\.\d+)?/);
  if (!amountMatch) {
    return null;
  }

  const dateMatch = String(line).match(
    /\b\d{4}[/-]\d{1,2}[/-]\d{1,2}\b|\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b|\b\d{4}\d{2}\d{2}\b/
  );

  return {
    id: randomUUID(),
    description: String(line).trim(),
    amount: amountMatch[0],
    date: dateMatch ? dateMatch[0] : null,
    typeHint: String(line).trim(),
    category: null,
    raw: { source: "plain_text", line: String(line).trim() },
    parentContext: {},
  };
}

async function normalizeTransaction(transaction) {
  const amountDetails = cleanAmount(transaction.amount);
  const normalizedDate = normalizeDate(transaction.date);
  const merchant = extractMerchant(transaction.description, transaction);
  const title = cleanTitle(merchant, transaction.description, transaction);
  const type = inferType(transaction, amountDetails);
  const category = normalizeCategory(
    transaction.category ||
    (await categorizeTransaction({
      description: transaction.description,
      merchant,
      type,
      amount: amountDetails.amount,
    }))
  );

  if (amountDetails.amount === null) {
    logParsing("warn", "Transaction skipped because amount is missing or invalid", {
      id: transaction.id,
      description: transaction.description,
    });
    return null;
  }

  const fallbackTitle = getFallbackTitle(transaction);
  const finalTitle = title || fallbackTitle;
  const confidence = computeConfidence({
    merchant,
    title: finalTitle,
    category,
    description: transaction.description,
    type,
    amount: amountDetails.amount,
  });
  const needsReview = confidence < 0.5;

  if (needsReview) {
    console.warn("Low confidence transaction:", transaction.raw || transaction);
  }

  return {
    id: transaction.id || randomUUID(),
    title: finalTitle,
    amount: amountDetails.amount,
    type,
    category,
    date: normalizedDate,
    confidence,
    needs_review: needsReview,
  };
}

async function normalizeFinancialData(rawInput) {
  const parsed = safeJsonParse(rawInput);
  const scopedTransactions = parsed !== null ? collectSourceScopedTransactions(parsed) : null;
  const extracted = parsed !== null ? extractTransactions(parsed) : [];
  const holdings = parsed !== null ? extractHoldings(parsed) : [];

  let transactions =
    scopedTransactions && Object.values(scopedTransactions).some((items) => items.length)
      ? [...scopedTransactions.bank, ...scopedTransactions.card, ...scopedTransactions.demat]
      : extracted;

  if (!transactions.length && typeof rawInput === "string") {
    transactions = rawInput
      .split(TEXT_LINE_SPLIT_PATTERN)
      .map((line) => line.trim())
      .filter(Boolean)
      .map(parsePlainTextTransaction)
      .filter(Boolean);

    logParsing("info", "Plain-text transactions extracted", { count: transactions.length });
  }

  const normalized = [];
  const schemas = {
    bank: [],
    card: [],
    demat: [],
    demat_holdings: [],
  };

  for (const transaction of transactions) {
    try {
      const baseRecord = await normalizeTransaction(transaction);
      if (baseRecord) {
        normalized.push(baseRecord);
        const schemaRecord = buildSchemaRecord(baseRecord, transaction);
        schemas[schemaRecord.schema_type.toLowerCase()].push(schemaRecord);
      }
    } catch (error) {
      logParsing("error", "Failed to normalize transaction", {
        id: transaction.id,
        error: error.message,
      });
    }
  }

  for (const holding of holdings) {
    try {
      schemas.demat_holdings.push(buildHoldingSchemaRecord(holding));
    } catch (error) {
      logParsing("error", "Failed to normalize holding", {
        id: holding.id,
        error: error.message,
      });
    }
  }

  return {
    normalized,
    schemas,
  };
}

async function normalizeTransactions(rawInput) {
  const result = await normalizeFinancialData(rawInput);
  return result.normalized;
}

module.exports = {
  extractTransactions,
  cleanAmount,
  normalizeDate,
  toIST,
  extractMerchant,
  cleanTitle,
  computeConfidence,
  normalizeTransaction,
  normalizeFinancialData,
  normalizeTransactions,
};
