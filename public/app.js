const rawTextEl = document.getElementById("rawText");
const normalizeBtn = document.getElementById("normalizeBtn");
const sampleBtn = document.getElementById("sampleBtn");
const copyBtn = document.getElementById("copyBtn");
const statusEl = document.getElementById("status");
const jsonOutputEl = document.getElementById("jsonOutput");
const bankCardsEl = document.getElementById("bankCards");
const cardCardsEl = document.getElementById("cardCards");
const dematCardsEl = document.getElementById("dematCards");
const holdingCardsEl = document.getElementById("holdingCards");
const bankCountEl = document.getElementById("bankCount");
const cardCountEl = document.getElementById("cardCount");
const dematCountEl = document.getElementById("dematCount");
const holdingCountEl = document.getElementById("holdingCount");

const sampleInput = JSON.stringify(
  {
    fip_data: {
      accounts: [
        {
          accountType: "SAVINGS",
          accountName: "Salary Account",
          transactions: [
            { amount: "50000", date: "2026-03-29", description: "salary credited" },
            { amount: "-245.50", date: "2026-03-29", description: "UPI/food/zomato" },
          ],
        },
      ],
      cards: [
        {
          accountType: "CREDIT CARD",
          name: "Rewards Card",
          transactions: [
            { amount: "1299", transactionDate: "2026-03-29", details: "Amazon order" },
            { amount: "3200", transactionDate: "2026-03-30", details: "credit card payment" },
          ],
        },
      ],
      demat: [
        {
          accountType: "DEMAT",
          name: "Broker Account",
          transactions: [
            {
              amount: "25000",
              transactionDate: "2026-03-29",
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
              price: 1650
            }
          ]
        },
      ],
    },
  },
  null,
  2
);

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? "#9b3d30" : "#6d6256";
}

function formatCurrency(amount) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(amount || 0));
}

function renderCards(container, countEl, transactions, schemaType) {
  container.innerHTML = "";
  countEl.textContent = String(transactions.length || 0);

  if (!transactions.length) {
    container.innerHTML = '<p class="card-date">No records found.</p>';
    return;
  }

  for (const item of transactions) {
    const card = document.createElement("article");
    card.className = "card";

    const safeTypeClass = item.type === "income" ? "pill-income" : "pill-expense";
    const date = item.date ? new Date(item.date).toLocaleString("en-IN") : "Unknown date";
    const extras = [];

    if (schemaType === "bank") {
      extras.push(`kind: ${item.bank_transaction_kind || "N/A"}`);
      extras.push(`counterparty: ${item.counterparty || "N/A"}`);
    }

    if (schemaType === "card") {
      extras.push(`kind: ${item.card_transaction_kind || "N/A"}`);
      extras.push(`network: ${item.card_network || "N/A"}`);
    }

    if (schemaType === "demat") {
      extras.push(`action: ${item.demat_action || "N/A"}`);
      extras.push(`isin: ${item.isin || "N/A"}`);
      extras.push(`qty: ${item.quantity ?? "N/A"}`);
    }

    if (schemaType === "holding") {
      extras.push(`isin: ${item.isin || "N/A"}`);
      extras.push(`qty: ${item.quantity ?? "N/A"}`);
      extras.push(`value: ${item.current_value ?? "N/A"}`);
    }

    card.innerHTML = `
      <h3 class="card-title">${item.title || "Unrecognized Transaction"}</h3>
      <div class="meta">
        <span class="pill ${safeTypeClass}">${item.type || "expense"}</span>
        <span class="pill pill-category">${item.category || "OTHER"}</span>
      </div>
      <p class="card-amount">${formatCurrency(item.amount)}</p>
      <p class="card-date">${date}</p>
      <p class="card-extra">${extras.join(" · ")}</p>
    `;

    container.appendChild(card);
  }
}

function renderSchemas(schemas = {}) {
  renderCards(bankCardsEl, bankCountEl, Array.isArray(schemas.bank) ? schemas.bank : [], "bank");
  renderCards(cardCardsEl, cardCountEl, Array.isArray(schemas.card) ? schemas.card : [], "card");
  renderCards(dematCardsEl, dematCountEl, Array.isArray(schemas.demat) ? schemas.demat : [], "demat");
  renderCards(
    holdingCardsEl,
    holdingCountEl,
    Array.isArray(schemas.demat_holdings) ? schemas.demat_holdings : [],
    "holding"
  );
}

async function normalizeData() {
  const rawText = rawTextEl.value.trim();

  if (!rawText) {
    setStatus("Paste transaction data before normalizing.", true);
    return;
  }

  normalizeBtn.disabled = true;
  setStatus("Normalizing transactions...");

  try {
    const response = await fetch("/api/normalize", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ rawText }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Request failed");
    }

    const normalized = Array.isArray(data.normalized) ? data.normalized : [];
    const schemas = data.schemas || {};
    jsonOutputEl.textContent = JSON.stringify(data, null, 2);
    renderSchemas(schemas);
    setStatus(`Normalized ${normalized.length} transaction${normalized.length === 1 ? "" : "s"}.`);
  } catch (error) {
    jsonOutputEl.textContent = "[]";
    renderSchemas({});
    setStatus(error.message || "Failed to normalize transactions.", true);
  } finally {
    normalizeBtn.disabled = false;
  }
}

sampleBtn.addEventListener("click", () => {
  rawTextEl.value = sampleInput;
  setStatus("Sample data loaded.");
});

copyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(jsonOutputEl.textContent);
    setStatus("Normalized JSON copied.");
  } catch (error) {
    setStatus("Clipboard access failed.", true);
  }
});

normalizeBtn.addEventListener("click", normalizeData);

rawTextEl.value = sampleInput;
renderSchemas({});
