import jwt from "jsonwebtoken";
import { one } from "../db.js";

const JWT_SECRET = process.env.JWT_SECRET || "accessable-super-secure-jwt-key-2026";

/**
 * Customer authentication middleware
 * Validates JWT session tokens issued upon passkey/device verification.
 */
export const customerAuth = (req, res, next) => {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) {
    return res.status(401).json({ error: "Please authenticate to continue." });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const customer = one(
      "SELECT * FROM customers WHERE id = ? AND (deleted_at IS NULL)",
      [payload.sub]
    );

    if (!customer) {
      return res.status(401).json({ error: "Customer record not found or has been removed." });
    }

    if (customer.status !== "active") {
      return res.status(403).json({ error: "Your account is currently inactive. Please contact bank staff." });
    }

    req.session = payload;
    req.customer = customer;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Session expired or invalid. Please authenticate again." });
  }
};
