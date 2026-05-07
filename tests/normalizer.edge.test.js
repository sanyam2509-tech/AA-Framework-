const assert = require("assert");
const { normalizeTransactions, normalizeFinancialData, toIST } = require("../services/normalizer");

async function run() {
  const payload = {
    fip_data: {
      accounts: [
        {
          accountName: "Primary Account",
          transactions: [
            { amount: "₹1,23,456", date: "2026/02/14", description: null, merchant: "Amazon Pay" },
            { amount: "-5000", date: "14-02-2026", description: "" },
            { amount: "+20000", date: "2026-02-14T10:20:30Z", description: "salary credited" },
            { amount: 50234, date: "20260214", narration: "UPI/food/zomato" },
            { amount: "999", date: "bad-date", description: "txn 123456" },
            { amount: null, date: "2026-02-14", description: "Swiggy order" },
          ],
        },
      ],
      cards: [
        {
          name: "Travel Card",
          transactions: [
            { amount: "2500", transactionDate: "2026/02/15", details: "   " },
            { amount: "300", transactionDate: "15/02/2026", details: "POS" },
          ],
        },
      ],
    },
  };

  const normalized = await normalizeTransactions(payload);
  const structured = await normalizeFinancialData(payload);

  assert.strictEqual(normalized.length, 7, "should skip only the transaction with null amount");
  assert.strictEqual(structured.normalized.length, normalized.length);
  assert(Array.isArray(structured.schemas.bank), "should expose bank schema records");
  assert(Array.isArray(structured.schemas.card), "should expose card schema records");
  assert(Array.isArray(structured.schemas.demat), "should expose demat schema records");
  assert.strictEqual(structured.schemas.card.length, 2, "should classify card transactions separately");

  const amazon = normalized.find((item) => item.title === "Amazon");
  assert(amazon, "should derive title from merchant when description is missing");
  assert.strictEqual(amazon.category, "SHOPPING");
  assert.strictEqual(amazon.date, "2026-02-14T00:00:00.000Z");

  const zomato = normalized.find((item) => item.title === "Zomato");
  assert(zomato, "should clean noisy merchant descriptions");
  assert.strictEqual(zomato.category, "FOOD");
  assert(zomato.confidence >= 0.8, "known merchant/category matches should have high confidence");

  const salary = normalized.find((item) => item.category === "INCOME");
  assert(salary, "should infer income from salary description");
  assert.strictEqual(salary.type, "income");

  const ambiguous = normalized.find((item) => item.amount === 5000);
  assert(ambiguous, "should retain ambiguous transactions");
  assert(ambiguous.title && ambiguous.title !== "Unknown", "should use txn id or meaningful fallback title");
  assert.strictEqual(ambiguous.category, "OTHER");
  assert(ambiguous.confidence < 0.5, "ambiguous transactions should have low confidence");
  assert.strictEqual(ambiguous.needs_review, true, "ambiguous transactions should require review");

  const badDate = normalized.find((item) => item.amount === 999);
  assert(badDate, "should retain transactions with unparseable dates");
  assert.strictEqual(badDate.date, null);
  assert.notStrictEqual(badDate.title, "Unknown");

  const istDate = toIST("2026-02-14T10:20:30.000Z");
  assert(istDate, "should convert UTC timestamps to IST display strings");

  const mixedPayload = {
    fip_data: {
      accounts: [
        {
          accountType: "SAVINGS",
          accountName: "Salary Account",
          transactions: [{ amount: "1000", date: "2026-02-14", description: "salary credited" }],
        },
      ],
      cards: [
        {
          accountType: "CREDIT CARD",
          name: "Rewards Card",
          transactions: [{ amount: "500", transactionDate: "2026-02-14", details: "Amazon order" }],
        },
      ],
      demat: [
        {
          accountType: "DEMAT",
          name: "Broker Account",
          transactions: [
            {
              amount: "25000",
              transactionDate: "2026-02-14",
              description: "INFY buy",
              isin: "INE009A01021",
              quantity: 10,
              price: 2500,
            },
          ],
          holdings: [
            {
              holdingId: "hold-001",
              instrumentName: "Infosys Ltd",
              isin: "INE009A01021",
              quantity: 25,
              currentValue: 41250,
              price: 1650,
            },
          ],
        },
      ],
    },
  };

  const separated = await normalizeFinancialData(mixedPayload);
  assert.strictEqual(separated.schemas.bank.length, 1, "should classify bank records");
  assert.strictEqual(separated.schemas.card.length, 1, "should classify card records");
  assert.strictEqual(separated.schemas.demat.length, 1, "should classify demat records");
  assert.strictEqual(separated.schemas.demat_holdings.length, 1, "should extract demat holdings separately");
  assert.strictEqual(separated.schemas.demat[0].schema_type, "DEMAT");
  assert.strictEqual(separated.schemas.demat[0].isin, "INE009A01021");
  assert.strictEqual(separated.schemas.demat_holdings[0].schema_type, "DEMAT_HOLDING");
  assert.strictEqual(separated.schemas.demat_holdings[0].instrument_name, "Infosys Ltd");

  const cardPaymentPayload = {
    fip_data: {
      cards: [
        {
          accountType: "CREDIT CARD",
          name: "Travel Card",
          transactions: [
            {
              txnId: "card-payment-001",
              amount: "4500",
              transactionDate: "2026-02-18",
              details: "credit card payment",
            },
          ],
        },
      ],
    },
  };

  const cardPaymentStructured = await normalizeFinancialData(cardPaymentPayload);
  assert.strictEqual(cardPaymentStructured.schemas.card.length, 1);
  assert.strictEqual(
    cardPaymentStructured.schemas.card[0].card_transaction_kind,
    "CARD_REPAYMENT",
    "should classify card bill repayments separately from card spend"
  );

  console.log("Edge-case normalization tests passed.");
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
