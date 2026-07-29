/**
 * MOCK "database" of processed payments, keyed by transaction_ref.
 * In production this would be a unique constraint on transaction_ref
 * in the payments table.
 */
const transactionsByRef = new Map();

function findByRef(transactionRef) {
  return transactionsByRef.get(transactionRef) || null;
}

function save(transactionRef, payment) {
  transactionsByRef.set(transactionRef, payment);
}

module.exports = { findByRef, save, transactionsByRef };
