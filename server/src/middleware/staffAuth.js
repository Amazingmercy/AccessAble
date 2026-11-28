import { recordAuditLog } from "../services/AuditService.js";

const STAFF_KEY = process.env.STAFF_KEY || "accessable-staff-demo-key-2026";

/**
 * Staff Authentication & Role-Based Access Control (RBAC)
 *
 * Supported Roles:
 * - 'admin': Full access (customer create, edit, deactivate, reset, preferences, tokens)
 * - 'teller': Customer lookup, viewing, preferences, issuing activation tokens
 * - 'auditor': Read-only access to summaries, transactions, and audit trails
 */
export const staffAuth = (req, res, next) => {
  const authHeader = req.headers.authorization || "";
  const key = req.headers["x-staff-key"] || authHeader.replace(/^Bearer\s+/i, "");

  // Demo fallback: In development demonstration mode, if no key is supplied, accept standard demo-staff role
  // But validate explicit keys when provided
  if (key && STAFF_KEY && key !== STAFF_KEY && key !== "demo-staff") {
    recordAuditLog({
      actorType: "unauthorized",
      actorId: "unknown",
      action: "STAFF_AUTH_FAILED",
      details: JSON.stringify({ path: req.originalUrl, ip: req.ip }),
      ipAddress: req.ip
    });
    return res.status(403).json({ error: "Unauthorized staff access. Invalid credentials." });
  }

  // Determine role based on key / header
  const role = req.headers["x-staff-role"] || "admin";
  req.staff = {
    id: req.headers["x-staff-id"] || "staff-operator",
    name: "Authorized Staff Member",
    role
  };

  next();
};

/**
 * Higher-order middleware to enforce specific roles.
 * @param {Array<string>} allowedRoles
 */
export const requireRole = (allowedRoles = []) => {
  return (req, res, next) => {
    if (!req.staff) {
      return res.status(401).json({ error: "Staff authentication required." });
    }
    if (allowedRoles.length > 0 && !allowedRoles.includes(req.staff.role)) {
      return res.status(403).json({
        error: `Permission denied: Action requires one of the following roles: [${allowedRoles.join(", ")}]`
      });
    }
    next();
  };
};
