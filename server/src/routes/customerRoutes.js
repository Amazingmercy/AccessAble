import { Router } from "express";
import { query, one } from "../db.js";
import { staffAuth, requireRole } from "../middleware/staffAuth.js";
import {
  safeCustomer,
  getCustomerPreferences,
  createCustomer,
  updateCustomer,
  setCustomerStatus,
  softDeleteCustomer,
  updateCustomerPreferences,
  regenerateActivationToken,
  money
} from "../services/CustomerService.js";

const router = Router();
const PUBLIC_CUSTOMER_URL = process.env.PUBLIC_CUSTOMER_URL || "http://localhost:5174";

// List all customers
router.get("/customers", staffAuth, (req, res) => {
  const includeDeleted = req.query.includeDeleted === "true";
  const sql = `
    SELECT c.*,
      (SELECT COUNT(*) FROM credentials k WHERE k.customer_id = c.id) AS passkeys,
      (SELECT COUNT(*) FROM beneficiaries b WHERE b.customer_id = c.id AND (b.deleted_at IS NULL)) AS beneficiary_count
    FROM customers c
    ${includeDeleted ? "" : "WHERE (c.deleted_at IS NULL)"}
    ORDER BY c.created_at DESC
  `;
  const rows = query(sql);
  res.json(rows.map(c => ({
    ...safeCustomer(c),
    passkeyRegistered: Number(c.passkeys) > 0,
    beneficiaryCount: Number(c.beneficiary_count) || 0,
    activationUrl: `${PUBLIC_CUSTOMER_URL}/activate/${c.activation_token}`
  })));
});

// Single customer details
router.get("/customers/:id", staffAuth, (req, res) => {
  const c = one("SELECT * FROM customers WHERE id = ?", [req.params.id]);
  if (!c) return res.status(404).json({ error: "Customer not found." });

  const prefs = getCustomerPreferences(c.id);
  const beneficiaries = query(
    `SELECT id, nickname, account_holder_name AS accountHolderName,
            account_number AS accountNumber, bank_name AS bankName, created_at AS createdAt
     FROM beneficiaries
     WHERE customer_id = ? AND (deleted_at IS NULL)
     ORDER BY nickname ASC`,
    [c.id]
  );
  const credentials = query(
    "SELECT id, credential_id AS credentialId, created_at AS createdAt FROM credentials WHERE customer_id = ?",
    [c.id]
  );
  const transactions = query(
    `SELECT id, reference, type, description, amount, status, channel, created_at AS createdAt
     FROM transactions
     WHERE customer_id = ?
     ORDER BY created_at DESC
     LIMIT 15`,
    [c.id]
  );

  res.json({
    customer: safeCustomer(c, prefs),
    accessibilityPreferences: prefs,
    beneficiaries,
    credentials: credentials.map(k => ({ ...k, type: "platform_passkey" })),
    transactions: transactions.map(t => ({ ...t, formattedAmount: money(t.amount) })),
    activationUrl: `${PUBLIC_CUSTOMER_URL}/activate/${c.activation_token}`
  });
});

// Create new customer
router.post("/customers", staffAuth, requireRole(["admin", "teller"]), (req, res, next) => {
  try {
    const result = createCustomer(req.body, req.staff);
    res.status(201).json({
      success: true,
      customer: result.customer,
      activationUrl: result.activationUrl
    });
  } catch (err) {
    next(err);
  }
});

// Edit customer details
router.put("/customers/:id", staffAuth, requireRole(["admin", "teller"]), (req, res, next) => {
  try {
    const updated = updateCustomer(req.params.id, req.body, req.staff);
    res.json({
      success: true,
      customer: updated
    });
  } catch (err) {
    next(err);
  }
});

// Status change (activate / deactivate / suspend)
router.patch("/customers/:id/status", staffAuth, requireRole(["admin", "teller"]), (req, res, next) => {
  try {
    const { status } = req.body || {};
    const updated = setCustomerStatus(req.params.id, status, req.staff);
    res.json({
      success: true,
      message: `Customer profile is now ${status}.`,
      customer: updated
    });
  } catch (err) {
    next(err);
  }
});

// Soft delete customer
router.delete("/customers/:id", staffAuth, requireRole(["admin"]), (req, res, next) => {
  try {
    const result = softDeleteCustomer(req.params.id, req.staff);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Update customer accessibility preferences
router.put("/customers/:id/preferences", staffAuth, requireRole(["admin", "teller"]), (req, res, next) => {
  try {
    const prefs = updateCustomerPreferences(req.params.id, req.body, req.staff);
    res.json({
      success: true,
      accessibilityPreferences: prefs
    });
  } catch (err) {
    next(err);
  }
});

// Customer activation link
router.post("/customers/:id/activation-link", staffAuth, (req, res) => {
  const c = one("SELECT * FROM customers WHERE id = ? AND (deleted_at IS NULL)", [req.params.id]);
  if (!c) return res.status(404).json({ error: "Customer not found." });
  res.json({
    activationUrl: `${PUBLIC_CUSTOMER_URL}/activate/${c.activation_token}`,
    token: c.activation_token,
    status: c.status
  });
});

// Regenerate activation token
router.post("/customers/:id/regenerate-token", staffAuth, requireRole(["admin", "teller"]), (req, res, next) => {
  try {
    const result = regenerateActivationToken(req.params.id, req.staff);
    res.json({
      success: true,
      activationUrl: result.activationUrl,
      token: result.token
    });
  } catch (err) {
    next(err);
  }
});

export default router;
