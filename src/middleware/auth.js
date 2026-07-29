const { sendError } = require("../utils/apiError");
const { validateToken } = require("../store/userStore");

/**
 * Requires a valid `Authorization: Bearer <token>` header.
 * - Missing header/token           -> 401
 * - Token not recognised / invalid -> 401
 * On success attaches req.user = { userId, role }
 */
function authenticate(req, res, next) {
  const header = req.headers["authorization"];

  if (!header || !header.startsWith("Bearer ")) {
    return sendError(
      res,
      401,
      "unauthorized",
      "authorization",
      "Missing or malformed Authorization header. Expected 'Bearer <token>'."
    );
  }

  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    return sendError(
      res,
      401,
      "unauthorized",
      "authorization",
      "Missing bearer token."
    );
  }

  const user = validateToken(token);
  if (!user) {
    return sendError(
      res,
      401,
      "unauthorized",
      "authorization",
      "Invalid or expired auth token."
    );
  }

  req.user = user;
  next();
}

/**
 * Requires req.user.role to be one of `allowedRoles`.
 * Must run after `authenticate`.
 * - Authenticated but wrong role -> 403
 */
function requireRole(allowedRoles) {
  return function (req, res, next) {
    if (!req.user) {
      // Defensive: should never happen if authenticate() ran first.
      return sendError(
        res,
        401,
        "unauthorized",
        "authorization",
        "Missing authentication context."
      );
    }

    if (!allowedRoles.includes(req.user.role)) {
      return sendError(
        res,
        403,
        "forbidden",
        "role",
        `Role '${req.user.role}' is not permitted to perform this action. Requires one of: ${allowedRoles.join(", ")}.`
      );
    }

    next();
  };
}

module.exports = { authenticate, requireRole };
