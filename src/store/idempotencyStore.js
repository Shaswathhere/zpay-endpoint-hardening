/**
 * MOCK idempotency cache. In production this would be Redis (or a DB
 * table) with a TTL (e.g. 24h) so keys don't live forever and don't
 * leak across processes.
 *
 * Key: `${userId}:${idempotencyKey}` (scoped per-user so two users can't
 *      collide on the same client-generated key)
 * Value: { requestFingerprint, statusCode, body }
 */
const idempotencyCache = new Map();

function makeCacheKey(userId, idempotencyKey) {
  return `${userId}:${idempotencyKey}`;
}

function get(userId, idempotencyKey) {
  return idempotencyCache.get(makeCacheKey(userId, idempotencyKey)) || null;
}

function set(userId, idempotencyKey, record) {
  idempotencyCache.set(makeCacheKey(userId, idempotencyKey), record);
}

module.exports = { get, set, idempotencyCache };
