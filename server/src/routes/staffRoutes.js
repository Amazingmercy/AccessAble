import { Router } from "express";
import { one, query, run } from "../db.js";
import { staffAuth, requireRole } from "../middleware/staffAuth.js";
import { getAuditLogs, recordAuditLog } from "../services/AuditService.js";
import { money } from "../services/CustomerService.js";

const router = Router();

const RP_NAME = process.env.RP_NAME || "AccessAble Banking";
const RP_ID = process.env.RP_ID || "localhost";
const ORIGIN = process.env.EXPECTED_ORIGIN || "http://localhost:5174";
const STAFF_KEY = process.env.STAFF_KEY || "accessable-staff-demo-key-2026";

// Summary
router.get("/dashboard/summary", staffAuth, (req, res) => {
  const customers = one("SELECT COUNT(*) AS n FROM customers WHERE (deleted_at IS NULL)")?.n || 0;
  const active = one("SELECT COUNT(*) AS n FROM customers WHERE status='active' AND (deleted_at IS NULL)")?.n || 0;
  const deactivated = one("SELECT COUNT(*) AS n FROM customers WHERE status!='active' AND (deleted_at IS NULL)")?.n || 0;
  const tx = one("SELECT COUNT(*) AS n FROM transactions")?.n || 0;
  const volume = one("SELECT COALESCE(SUM(amount),0) AS n FROM transactions WHERE type='debit' AND status='successful'")?.n || 0;
  const passkeys = one("SELECT COUNT(DISTINCT customer_id) AS n FROM credentials")?.n || 0;

  res.json({
    totalCustomers: customers,
    activeCustomers: active,
    deactivatedCustomers: deactivated,
    transactions: tx,
    transferVolume: volume,
    passkeyEnrolledCustomers: passkeys
  });
});

// Transactions list
router.get("/dashboard/transactions", staffAuth, (req, res) => {
  const rows = query(`
    SELECT t.id, t.reference, t.type, t.description, t.amount, t.status, t.channel, t.created_at,
           c.name as customer_name, c.account_number as customer_account
    FROM transactions t
    LEFT JOIN customers c ON c.id = t.customer_id
    ORDER BY t.created_at DESC
    LIMIT 100
  `);
  res.json(rows.map(r => ({
    id: r.id,
    reference: r.reference || `TXN-${r.id.substring(0, 6).toUpperCase()}`,
    customerName: r.customer_name || "Unknown Customer",
    customerAccount: r.customer_account || "—",
    type: r.type,
    description: r.description,
    amount: money(r.amount),
    rawAmount: r.amount,
    status: r.status,
    channel: r.channel || "voice_pwa",
    createdAt: r.created_at
  })));
});

// Audit logs
router.get("/dashboard/audit-logs", staffAuth, (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
  const offset = Math.max(0, Number(req.query.offset || 0));
  const logs = getAuditLogs({ limit, offset, actorType: req.query.actorType, action: req.query.action });
  res.json(logs);
});

// Security settings
router.get("/dashboard/security-settings", staffAuth, (req, res) => {
  res.json({
    rpId: RP_ID,
    rpName: RP_NAME,
    expectedOrigin: ORIGIN,
    challengeTtlSeconds: 300,
    staffKeyConfigured: Boolean(STAFF_KEY),
    userVerification: "required",
    spokenPinPolicy: "strictly_disallowed",
    simulatedFinancialRails: true,
    platformAuthenticatorRequired: true,
    maxDemoTransferLimit: 20000000 // ₦200,000 in kobo
  });
});

// Reset demo data
router.post("/dashboard/reset-demo", staffAuth, requireRole(["admin"]), (req, res) => {
  run("UPDATE customers SET balance = 8500000, status = 'active', deleted_at = NULL WHERE id = 'c_emeka'");
  run("UPDATE customers SET balance = 12500000, status = 'active', deleted_at = NULL WHERE id = 'c_john'");

  recordAuditLog({
    actorType: "staff",
    actorId: req.staff?.id || "staff-operator",
    action: "DEMO_DATA_RESET",
    details: { message: "Balances and statuses for c_emeka and c_john reset." },
    ipAddress: req.ip
  });

  res.json({
    success: true,
    message: "Demo balances and customer statuses reset to default demo values."
  });
});

// Clear all transaction data
router.post("/dashboard/clear-transactions", staffAuth, requireRole(["admin"]), (req, res) => {
  run("DELETE FROM transactions");

  recordAuditLog({
    actorType: "staff",
    actorId: req.staff?.id || "staff-operator",
    action: "TRANSACTIONS_CLEARED",
    details: { message: "All transaction records cleared from database by staff." },
    ipAddress: req.ip
  });

  res.json({
    success: true,
    message: "All transaction data has been successfully cleared from the database."
  });
});

export default router;
