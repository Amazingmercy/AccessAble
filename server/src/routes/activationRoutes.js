import { Router } from "express";
import jwt from "jsonwebtoken";
import { one } from "../db.js";
import { safeCustomer, getCustomerPreferences } from "../services/CustomerService.js";
import { rateLimiter } from "../middleware/rateLimiter.js";
import { recordAuditLog } from "../services/AuditService.js";

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || "accessable-super-secure-jwt-key-2026";

// Rate limiter for activation and fallback endpoints: 30 requests per minute
const authLimiter = rateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 30,
  message: "Too many authentication attempts. Please wait a minute before retrying."
});

// Resolve NFC Activation Token
router.get("/activate/:token", authLimiter, (req, res) => {
  const token = (req.params.token || "").trim();

  // 1. Check activation_tokens table first
  const tokenRecord = one("SELECT * FROM activation_tokens WHERE token = ?", [token]);
  if (tokenRecord) {
    if (tokenRecord.status === "revoked") {
      return res.status(403).json({
        error: "This activation link has been revoked. Please request a new AccessAble NFC tag from bank staff."
      });
    }
    if (new Date(tokenRecord.expires_at) < new Date()) {
      return res.status(403).json({
        error: "This activation link has expired. Please visit your bank branch for a replacement NFC tag."
      });
    }
  }

  // 2. Check customer record
  const c = one(
    "SELECT * FROM customers WHERE activation_token = ? AND (deleted_at IS NULL)",
    [token]
  );

  if (!c) {
    recordAuditLog({
      actorType: "unauthorized",
      actorId: "unknown",
      action: "NFC_TOKEN_INVALID",
      details: { tokenProvided: token.substring(0, 8) + "..." },
      ipAddress: req.ip
    });
    return res.status(404).json({
      error: "This activation link is invalid or expired. Please contact your bank branch for a new AccessAble tag."
    });
  }

  if (c.status !== "active") {
    recordAuditLog({
      actorType: "customer",
      actorId: c.id,
      action: "NFC_TOKEN_DEACTIVATED_ATTEMPT",
      details: { customerId: c.id, status: c.status },
      ipAddress: req.ip
    });
    return res.status(403).json({
      error: "This customer profile is currently deactivated. Please contact your bank branch."
    });
  }

  const credential = one("SELECT credential_id FROM credentials WHERE customer_id = ? LIMIT 1", [c.id]);
  const prefs = getCustomerPreferences(c.id);

  recordAuditLog({
    actorType: "customer",
    actorId: c.id,
    action: "NFC_TAG_TAPPED",
    details: { customerId: c.id, hasPasskey: Boolean(credential) },
    ipAddress: req.ip
  });

  res.json({
    customer: safeCustomer(c, prefs),
    hasPasskey: Boolean(credential),
    accessibilityPreferences: prefs
  });
});

// Device fallback authentication
router.post("/auth/fallback", authLimiter, (req, res) => {
  const { token } = req.body || {};
  if (!token) return res.status(400).json({ error: "Activation token is required." });

  const c = one(
    "SELECT * FROM customers WHERE activation_token = ? AND (deleted_at IS NULL)",
    [token.trim()]
  );

  if (!c) {
    return res.status(404).json({ error: "Activation link not found." });
  }

  if (c.status !== "active") {
    return res.status(403).json({ error: "Account is inactive." });
  }

  const sessionToken = jwt.sign({ sub: c.id }, JWT_SECRET, { expiresIn: "1h" });
  const prefs = getCustomerPreferences(c.id);

  recordAuditLog({
    actorType: "customer",
    actorId: c.id,
    action: "CUSTOMER_FALLBACK_AUTH",
    details: { customerId: c.id, method: "platform_device_fallback" },
    ipAddress: req.ip
  });

  res.json({
    verified: true,
    token: sessionToken,
    customer: safeCustomer(c, prefs),
    accessibilityPreferences: prefs,
    method: "platform_device_fallback"
  });
});

export default router;
