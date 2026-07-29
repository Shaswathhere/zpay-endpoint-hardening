const express = require("express");
const crypto = require("crypto");
const { sendError } = require("../utils/apiError");
const idempotencyStore = require("../store/idempotencyStore");
const transactionStore = require("../store/transactionStore");
const { authenticate, requireRole } = require("../middleware/auth");
const { rateLimit } = require("../middleware/rateLimit");

const router = express.Router();

const MAX_AMOUNT_INR = 100000; // ₹1,00,000

/**
 * Resolve the charge amount, supporting both the legacy `amount_inr`
 * field and the new `amount` field.
 *
 * Versioning rule:
 *  - if only amount_inr is sent -> use it
 *  - if both are sent -> amount wins
 *
 * v2: remove amount_inr fallback
 */
function resolveAmount(body) {
  if (body.amount !== undefined && body.amount !== null) {
    return body.amount;
  }
  if (body.amount_inr !== undefined && body.amount_inr !== null) {
    return body.amount_inr; // v2: remove amount_inr fallback
  }
  return undefined;
}

router.post(
  "/v1/payments",
  authenticate,
  requireRole(["operator", "admin"]),
  rateLimit,
  (req, res) => {
    const body = req.body || {};
    const userId = req.user.userId;
    const idempotencyKey = req.headers["idempotency-key"];

    // --- Requirement 4: versioning / backward compatibility ---
    const amount = resolveAmount(body);

    // --- Requirement 1: 400 when amount missing ---
    if (amount === undefined) {
      return sendError(
        res,
        400,
        "missing_field",
        "amount",
        "The 'amount' field is required (or legacy 'amount_inr')."
      );
    }

    if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
      return sendError(
        res,
        400,
        "invalid_field",
        "amount",
        "The 'amount' field must be a positive number."
      );
    }

    const transactionRef = body.transaction_ref;
    if (!transactionRef || typeof transactionRef !== "string") {
      return sendError(
        res,
        400,
        "missing_field",
        "transaction_ref",
        "The 'transaction_ref' field is required and must be a string."
      );
    }

    // --- Requirement 2: idempotency ---
    if (idempotencyKey) {
      const cached = idempotencyStore.get(userId, idempotencyKey);
      if (cached) {
        if (cached.requestFingerprint.amount === amount) {
          // Same key, same amount -> replay the original response, no
          // duplicate payment creation.
          return res.status(cached.statusCode).json(cached.body);
        }
        // Same key, different amount -> reject as a contract violation.
        return sendError(
          res,
          400,
          "idempotency_key_conflict",
          "Idempotency-Key",
          "This Idempotency-Key was already used with a different amount."
        );
      }
    }

    // --- Requirement 1: 422 when amount exceeds ₹1,00,000 ---
    if (amount > MAX_AMOUNT_INR) {
      return sendError(
        res,
        422,
        "amount_exceeds_limit",
        "amount",
        `Amount exceeds the maximum allowed value of ₹${MAX_AMOUNT_INR}.`
      );
    }

    // --- Requirement 1: 409 when transaction_ref already processed ---
    const existingTxn = transactionStore.findByRef(transactionRef);
    if (existingTxn) {
      return sendError(
        res,
        409,
        "duplicate_transaction",
        "transaction_ref",
        `A payment with transaction_ref '${transactionRef}' has already been processed.`
      );
    }

    // --- Process payment (mocked) ---
    const payment = {
      id: `pay_${crypto.randomBytes(8).toString("hex")}`,
      amount,
      currency: "INR",
      transaction_ref: transactionRef,
      status: "succeeded",
      created_by: userId,
      created_at: new Date().toISOString(),
    };
    transactionStore.save(transactionRef, payment);

    const responseBody = { data: payment };
    const statusCode = 201;

    // Cache the response for idempotent retries.
    if (idempotencyKey) {
      idempotencyStore.set(userId, idempotencyKey, {
        requestFingerprint: { amount },
        statusCode,
        body: responseBody,
      });
    }

    return res.status(statusCode).json(responseBody);
  }
);

module.exports = router;
