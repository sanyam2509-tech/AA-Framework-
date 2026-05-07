const express = require("express");
const { normalizeFinancialData } = require("../services/normalizer");

const router = express.Router();

router.post("/", async (req, res) => {
  const { rawText, rawData } = req.body || {};
  const payload = rawData ?? rawText;

  const isEmptyString = typeof payload === "string" && !payload.trim();
  const isMissingObject =
    payload === null ||
    payload === undefined ||
    (typeof payload === "object" && !Array.isArray(payload) && !Object.keys(payload).length);

  if (isEmptyString || isMissingObject) {
    return res.status(400).json({
      error: "rawText or rawData is required",
    });
  }

  try {
    const result = await normalizeFinancialData(payload);
    return res.json(result);
  } catch (error) {
    console.error("[normalize-route] normalization failed", { error: error.message });
    return res.status(500).json({
      error: "Failed to normalize transactions",
      details: error.message,
    });
  }
});

module.exports = router;
