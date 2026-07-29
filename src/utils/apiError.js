/**
 * Builds the standard ZPay structured error body:
 * {
 *   "error": { "code": "...", "param": "...", "message": "..." }
 * }
 */
function buildError(code, param, message) {
  return {
    error: {
      code,
      param: param || null,
      message,
    },
  };
}

/**
 * Express helper: send a structured error response.
 */
function sendError(res, status, code, param, message) {
  return res.status(status).json(buildError(code, param, message));
}

module.exports = { buildError, sendError };
