# AA Framework

AA Framework is a Node.js + Express project for normalizing raw Account Aggregator financial data into clean, structured output that product features can actually use.

It is designed for consented data coming from:
- bank accounts
- credit cards
- demat / investment accounts

The project accepts messy AA-style JSON, extracts records from nested payloads, cleans merchant/title/date/amount fields, classifies categories, and separates the output into source-specific schemas.

## What It Does

- Extracts nested transactions from AA-like payloads
- Normalizes common fields:
  - `id`
  - `title`
  - `amount`
  - `type`
  - `category`
  - `date`
  - `confidence`
  - `needs_review`
- Separates normalized records into:
  - `bank`
  - `card`
  - `demat`
  - `demat_holdings`
- Uses rule-based categorization first, with Gemini fallback for unknown cases
- Flags low-confidence records for review

## Tech Stack

- Node.js
- Express
- body-parser
- cors
- dotenv
- `@google/generative-ai`

## Project Structure

```text
services/
  categorizer.js
  normalizer.js
routes/
  normalize.js
public/
  index.html
  app.js
  styles.css
tests/
  normalizer.edge.test.js
server.js
package.json
```

## API

### `POST /api/normalize`

Accepts either:

```json
{
  "rawText": "stringified JSON or plain text"
}
```

or:

```json
{
  "rawData": { "fip_data": {} }
}
```

### Response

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

## Local Setup

```bash
npm install
cp .env.example .env
npm start
```

Open:

[http://localhost:3000](http://localhost:3000)

## Environment Variables

`.env`

```env
PORT=3000
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-1.5-flash
```

`GEMINI_API_KEY` is optional. If it is missing, the normalizer still works using rule-based categorization.

## Example Input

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
          },
          {
            "txnId": "bank-002",
            "amount": "-245.50",
            "date": "2026-03-29",
            "description": "UPI/food/zomato"
          }
        ]
      }
    ],
    "cards": [
      {
        "accountType": "CREDIT CARD",
        "name": "Rewards Card",
        "transactions": [
          {
            "txnId": "card-001",
            "amount": "1299",
            "transactionDate": "2026-03-29",
            "details": "Amazon order"
          }
        ]
      }
    ],
    "demat": [
      {
        "accountType": "DEMAT",
        "name": "Broker Account",
        "transactions": [
          {
            "txnId": "demat-001",
            "amount": "25000",
            "transactionDate": "2026-03-29",
            "description": "INFY buy",
            "isin": "INE009A01021",
            "quantity": 10,
            "price": 2500
          }
        ],
        "holdings": [
          {
            "holdingId": "hold-001",
            "instrumentName": "Infosys Ltd",
            "isin": "INE009A01021",
            "quantity": 25,
            "currentValue": 41250,
            "price": 1650
          }
        ]
      }
    ]
  }
}
```

## Testing

Run the regression test suite:

```bash
npm run test:edge
```

This covers:
- nested extraction
- bad dates
- missing descriptions
- low-confidence fallbacks
- bank/card/demat separation
- demat holdings extraction
- card repayment detection

## Current Scope

Implemented:
- bank transaction normalization
- credit card transaction normalization
- demat transaction normalization
- demat holdings extraction
- low-confidence detection and review flagging

Next upgrades:
- insurance schema
- loan schema
- credit card due summary
- institution-specific AA adapters
- holdings valuation enrichment

## Notes

- `.env` and `node_modules` are intentionally ignored from git
- low-confidence records are preserved instead of silently discarded
- ambiguous records are marked with `needs_review: true`
