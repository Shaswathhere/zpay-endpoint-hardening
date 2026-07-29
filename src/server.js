const express = require("express");
const { sendError } = require("./utils/apiError");
const paymentsRouter = require("./routes/payments");

const app = express();

app.use(express.json());

// Malformed JSON body -> structured 400 instead of Express's default HTML error.
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return sendError(res, 400, "invalid_json", null, "Request body is not valid JSON.");
  }
  next(err);
});

app.use(paymentsRouter);

// Fallback 404 in the same structured error shape.
app.use((req, res) => {
  return sendError(res, 404, "not_found", null, "Route not found.");
});

// Generic error handler (structured, no stack traces leaked).
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  return sendError(res, 500, "internal_error", null, "An unexpected error occurred.");
});

const PORT = process.env.PORT || 3000;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`ZPay hardened payments API listening on port ${PORT}`);
  });
}

module.exports = app;
