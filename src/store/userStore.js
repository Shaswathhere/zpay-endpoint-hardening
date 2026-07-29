/**
 * MOCK token -> user directory.
 * In production this would be a call to an auth/identity provider
 * (e.g. validating a JWT, or calling an internal auth service).
 *
 * Roles: viewer | operator | admin
 * Only "operator" and "admin" are permitted to create payments.
 */
const TOKENS = {
  "token-admin-1": { userId: "user_admin_1", role: "admin" },
  "token-operator-1": { userId: "user_operator_1", role: "operator" },
  "token-operator-2": { userId: "user_operator_2", role: "operator" },
  "token-viewer-1": { userId: "user_viewer_1", role: "viewer" },
};

function validateToken(token) {
  return TOKENS[token] || null;
}

module.exports = { validateToken, TOKENS };
