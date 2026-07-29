const { sendError } = require("../utils/apiError");

const WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS_PER_WINDOW = 50;

/**
 * In-memory sliding-window rate limiter, keyed per authenticated user.
 * Map<userId, number[]> -> timestamps (ms) of recent requests.
 *
 * NOTE: This is process-local. In a multi-instance deployment this would
 * be backed by Redis (e.g. INCR + EXPIRE, or a sorted set) so all
 * instances share the same counters. Swapping the Map for a Redis client
 * behind the same get/record interface below is a drop-in change.
 */
const requestLog = new Map();

function pruneOldRequests(timestamps, now) {
  const cutoff = now - WINDOW_MS;
  let start = 0;
  while (start < timestamps.length && timestamps[start] <= cutoff) {
    start++;
  }
  return start === 0 ? timestamps : timestamps.slice(start);
}

/**
 * Requires req.user to be set (run after `authenticate`).
 * Enforces max 50 requests / minute / user.
 * On limit exceeded: 429 + Retry-After header + structured error body.
 */
function rateLimit(req, res, next) {
  if (!req.user) {
    return sendError(
      res,
      401,
      "unauthorized",
      "authorization",
      "Missing authentication context."
    );
  }

  const userId = req.user.userId;
  const now = Date.now();

  let timestamps = requestLog.get(userId) || [];
  timestamps = pruneOldRequests(timestamps, now);

  if (timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    const oldest = timestamps[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + WINDOW_MS - now) / 1000)
    );
    requestLog.set(userId, timestamps);
    res.set("Retry-After", String(retryAfterSeconds));
    return sendError(
      res,
      429,
      "rate_limit_exceeded",
      null,
      `Rate limit exceeded: max ${MAX_REQUESTS_PER_WINDOW} requests per minute per user. Retry after ${retryAfterSeconds}s.`
    );
  }

  timestamps.push(now);
  requestLog.set(userId, timestamps);
  next();
}

module.exports = { rateLimit, requestLog, WINDOW_MS, MAX_REQUESTS_PER_WINDOW };
