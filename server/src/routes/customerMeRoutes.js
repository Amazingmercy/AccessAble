import { Router } from "express";
import { query } from "../db.js";
import { customerAuth } from "../middleware/auth.js";
import { rateLimiter } from "../middleware/rateLimiter.js";
import { safeCustomer, getCustomerPreferences, money } from "../services/CustomerService.js";
import { getBeneficiaries } from "../services/BeneficiaryService.js";
import { executeCustomerTransfer } from "../services/TransferService.js";
import { DialogueManager } from "../ai/DialogueManager.js";

const router = Router();

// Rate limiter for transfers: max 10 transfer requests per minute per IP
const transferLimiter = rateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 10,
  message: "Transfer rate limit reached. Please wait a moment before sending another transfer."
});

// Authenticated customer profile & preferences
router.get("/me", customerAuth, (req, res) => {
  const prefs = getCustomerPreferences(req.customer.id);
  res.json({
    customer: safeCustomer(req.customer, prefs),
    accessibilityPreferences: prefs
  });
});

// Saved beneficiaries
router.get("/me/beneficiaries", customerAuth, (req, res) => {
  const list = getBeneficiaries(req.session.sub);
  res.json(list);
});

// Customer transaction history
router.get("/me/transactions", customerAuth, (req, res) => {
  const rows = query(
    `SELECT id, reference, type, description, amount, status, channel, created_at AS createdAt
     FROM transactions
     WHERE customer_id = ?
     ORDER BY created_at DESC
     LIMIT 20`,
    [req.session.sub]
  );
  res.json(rows.map(t => ({
    ...t,
    reference: t.reference || `TXN-${t.id.substring(0, 6).toUpperCase()}`,
    formattedAmount: money(t.amount),
    rawAmount: t.amount
  })));
});

// Execute transfer
router.post("/me/transfer", customerAuth, transferLimiter, async (req, res, next) => {
  try {
    const { beneficiaryId, amount, nickname, idempotencyKey } = req.body || {};
    const result = await executeCustomerTransfer({
      customer: req.customer,
      beneficiaryId,
      nickname,
      amount,
      idempotencyKey: idempotencyKey || req.headers["idempotency-key"],
      channel: "voice_pwa"
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// AI Conversational Banking Dialogue Turn
router.post("/me/ai/dialog", customerAuth, async (req, res, next) => {
  try {
    const { text, dialogState = { step: "idle" } } = req.body || {};
    const beneficiaries = getBeneficiaries(req.customer.id);

    const turn = DialogueManager.processTurn({
      speechText: text,
      customer: req.customer,
      beneficiaries,
      dialogState
    });

    // If an operation is ready to execute (e.g. verbally confirmed transfer):
    let executionResult = null;
    if (turn.operationToExecute?.type === "EXECUTE_TRANSFER") {
      executionResult = await executeCustomerTransfer({
        customer: req.customer,
        beneficiaryId: turn.operationToExecute.beneficiaryId,
        amount: turn.operationToExecute.amount,
        channel: "voice_ai_dialog"
      });
      turn.reply = executionResult.message + ` Your new balance is ${executionResult.formattedBalance}. What else would you like to do?`;
      turn.requiresListen = true;
    }

    res.json({
      reply: turn.reply,
      nextState: turn.nextState,
      executionResult,
      requiresListen: turn.requiresListen
    });
  } catch (err) {
    next(err);
  }
});

export default router;
