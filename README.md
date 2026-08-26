# AA Framework

A Node.js + Express data-normalization service that turns messy Account Aggregator-style financial data into clean, predictable schemas for downstream products.

The project focuses on a practical problem in financial-data applications: raw data can be deeply nested, inconsistent across sources, and ambiguous enough that silently guessing is dangerous.

## What it does

- Extracts nested transactions from AA-style payloads
- Normalizes IDs, titles, amounts, dates, transaction types and categories
- Separates output into `bank`, `card`, `demat`, and `demat_holdings` schemas
- Uses deterministic rules first and Gemini as a fallback for unknown categories
- Assigns confidence and `needs_review` flags to ambiguous records
- Preserves low-confidence records instead of silently dropping them
- Includes edge/regression tests for malformed and incomplete data

## Architecture

```text
Raw AA-style JSON
       │
       ▼
  Input extraction
       │
       ▼
  Field normalization
       │
       ├── deterministic categorization
       │
       └── Gemini fallback
                │
                ▼
      confidence + review flag
                │
                ▼
        source-specific schemas
```

## Tech stack

- Node.js
- Express
- JavaScript
- Gemini API (`@google/generative-ai`)
- Jest / regression tests
- dotenv / CORS

## API

### `POST /api/normalize`

Accept raw JSON:

```json
{
  "rawData": { "fip_data": {} }
}
```

or stringified/raw input:

```json
{
  "rawText": "stringified JSON or plain text"
}
```

Example response shape:

```json
{
  "normalized": [],
  "schemas": {
    "bank": [],
    "card": [],
    "demat": [],
    "demat_holdings": []
  }
}
```

## Project structure

```text
services/
├── categorizer.js
└── normalizer.js
routes/
└── normalize.js
public/
├── index.html
├── app.js
└── styles.css
tests/
└── normalizer.edge.test.js
server.js
package.json
```

## Engineering decisions

### Rules before LLM

Known transaction patterns are handled deterministically. Gemini is used only when the rules cannot confidently classify an input. This reduces unnecessary model calls and keeps common cases predictable.

### Confidence-aware output

Ambiguous records are returned with `confidence` and `needs_review` metadata rather than being silently discarded or presented as certain.

### Source-specific schemas

Bank, card, and demat records have different useful fields, so the normalized output keeps source-specific schemas instead of forcing every record into an overly generic shape.

## Run locally

```bash
npm install
cp .env.example .env
npm start
```

The server runs on `http://localhost:3000` by default.

## Environment variables

```env
PORT=3000
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-1.5-flash
```

`GEMINI_API_KEY` is optional. Without it, the deterministic normalization and categorization path still works.

## Testing

```bash
npm run test:edge
```

The regression suite covers nested extraction, malformed dates, missing descriptions, low-confidence fallbacks, source separation, demat holdings extraction, and card-repayment detection.

## Example input

```json
{
  "fip_data": {
    "accounts": [
      {
        "accountType": "SAVINGS",
        "accountName": "Salary Account",
        "transactions": [
          {
            "txnId": "bank-001",
            "amount": "50000",
            "date": "2026-03-29",
            "description": "salary credited"
          }
        ]
      }
    ]
  }
}
```

## Roadmap

- Insurance and loan schemas
- Institution-specific adapters
- Credit-card due summaries
- Holdings valuation enrichment
- PostgreSQL persistence and API observability

## Notes

`.env` and `node_modules` are intentionally excluded from version control.
