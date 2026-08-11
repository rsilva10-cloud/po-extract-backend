# PO Extraction Backend

Uses the Claude API to read an uploaded customer purchase order (PDF or
image) and extract structured fields — customer name, ship-to address,
order date, and line items — including a best-effort match of each line
item to a SKU in your item catalog.

- `POST /api/extract-po` — multipart form with a `file` (PDF or image) and
  a `catalog` field (JSON string of `[{sku, name}, ...]`). Returns
  structured JSON with extracted fields and matched line items.

## This is a different kind of backend than the others

Saia and Fidelitone needed *their* credentials. This one needs **your own**
Anthropic API key — a separate, billed account from any Claude.ai
subscription, used here specifically to call Claude's document-understanding
capability from your own server.

### Getting an API key

1. Go to [console.anthropic.com](https://console.anthropic.com) and sign up
   or log in.
2. Add billing (this is pay-per-use, not a flat subscription — cost scales
   with how many documents you process and how large they are).
3. Create an API key under Settings \u2192 API Keys.
4. Put it in `.env` as `ANTHROPIC_API_KEY`. Never put this key in front-end
   code or anywhere a browser could see it — that's the whole reason this
   is a separate backend instead of calling the API directly from the app.

## What it returns

```json
{
  "customerName": "Acculink",
  "shipStreet": null,
  "shipCity": "Greenville",
  "shipState": "NC",
  "shipZip": "27834",
  "customerPoNumber": "PO-4471-A",
  "orderDate": "2026-08-12",
  "lineItems": [
    {
      "description": "Baby bib, white, case of 50",
      "quantity": 200,
      "unitPrice": 4.15,
      "matchedSku": "babybib",
      "matchConfidence": "high"
    }
  ]
}
```

`matchConfidence` is Claude's own judgment of how sure it is about the SKU
match — the front end treats "high"/"medium" as auto-fillable and flags
"low"/"none" for manual review, since a wrong silent match is worse than no
match at all.

## Accuracy expectations

This is genuinely good at reading messy real-world documents, but it isn't
perfect — always review the pre-filled PO before saving it, especially
prices and quantities on scanned or handwritten documents. Nothing here
auto-submits anything; it only pre-fills a form for you to check.

## Local setup

```bash
cd po-extract-backend
cp .env.example .env
npm install
npm start
```

Runs on `http://localhost:3004` by default. Test it:

```bash
curl http://localhost:3004/api/health
# {"ok":true,"hasApiKey":true}
```

## Deploying

Same pattern as the other backends — push to a repo, deploy on Render or
Railway, set the environment variables, and paste the resulting URL into PO
Control's Settings panel under "PO Extraction backend URL."
