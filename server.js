require("dotenv").config();

const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const path = require("path");

const normalizeRoute = require("./routes/normalize");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/normalize", normalizeRoute);

app.listen(PORT, () => {
  console.log(`Financial Data Normalizer API running on port ${PORT}`);
});
