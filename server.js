require("dotenv").config();
const express = require("express");
const cors = require("cors");
const multer = require("multer");

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

const allowedOrigins = (process.env.ALLOWED_ORIGINS || "*").split(",").map((s) => s.trim());
app.use(
  cors({
    origin: allowedOrigins.includes("*") ? true : allowedOrigins,
  })
);

app.get("/api/health", (req, res) => {
  res.json({ ok: true, hasApiKey: !!process.env.ANTHROPIC_API_KEY });
});

function buildPrompt(catalog) {
  // Keep the catalog compact (sku + name only) to control prompt size.
  const catalogText = catalog
    .slice(0, 1000)
    .map((c) => `${c.sku}: ${c.name}`)
    .join("\n");

  return `Extract the purchase order fields from the attached document and respond with ONLY valid JSON (no markdown fences, no commentary, no explanation) matching exactly this shape:

{
  "customerName": string or null,
  "shipStreet": string or null,
  "shipCity": string or null,
  "shipState": string or null,
  "shipZip": string or null,
  "customerPoNumber": string or null,
  "orderDate": string or null (format YYYY-MM-DD if determinable, otherwise null),
  "lineItems": [
    {
      "description": string,
      "quantity": number or null,
      "unitPrice": number or null,
      "matchedSku": string or null,
      "matchConfidence": "high" or "medium" or "low" or "none"
    }
  ]
}

Rules:
- If a field isn't present in the document, use null. Do not guess or invent values that aren't there.
- For each line item, choose the closest matching SKU from the list of items we sell below (format is "SKU: Name"). Set matchConfidence to "high" only if you're confident it's the same product, "medium" if plausible but uncertain, "low" if it's a weak guess, or "none" with matchedSku as null if nothing reasonably matches.
- Extract every line item on the document, even ones you can't match to our catalog.

Items we sell (SKU: Name):
${catalogText}`;
}

app.post("/api/extract-po", upload.single("file"), async (req, res) => {
  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "ANTHROPIC_API_KEY is not configured on this server" });
    }
    if (!req.file) {
      return res.status(400).json({ error: "A file upload is required (field name: file)" });
    }

    let catalog = [];
    try {
      catalog = JSON.parse(req.body.catalog || "[]");
    } catch {
      // proceed with an empty catalog rather than fail the whole request
    }

    const mimeType = req.file.mimetype;
    const isPdf = mimeType === "application/pdf";
    const isImage = mimeType.startsWith("image/");
    if (!isPdf && !isImage) {
      return res.status(400).json({ error: `Unsupported file type: ${mimeType}. Upload a PDF or image (PNG/JPG).` });
    }

    const base64 = req.file.buffer.toString("base64");
    const contentBlock = isPdf
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } }
      : { type: "image", source: { type: "base64", media_type: mimeType, data: base64 } };

    const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: [contentBlock, { type: "text", text: buildPrompt(catalog) }],
          },
        ],
      }),
    });

    const data = await anthropicRes.json();
    if (!anthropicRes.ok) {
      console.error("Anthropic API error:", data);
      return res.status(502).json({ error: "Claude API request failed", detail: data });
    }

    const textBlock = (data.content || []).find((b) => b.type === "text");
    if (!textBlock) {
      return res.status(502).json({ error: "Claude returned no text content" });
    }

    let extracted;
    try {
      const cleaned = textBlock.text
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/```\s*$/i, "")
        .trim();
      extracted = JSON.parse(cleaned);
    } catch (parseErr) {
      return res.status(502).json({ error: "Couldn't parse Claude's response as JSON", raw: textBlock.text });
    }

    res.json(extracted);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Extraction failed" });
  }
});

const port = process.env.PORT || 3004;
app.listen(port, () => {
  console.log(`PO extraction backend listening on :${port}`);
});
