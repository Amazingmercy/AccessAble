import { one, query } from "../db.js";
import { bankingAdapter } from "../banking/index.js";
import { money } from "./CustomerService.js";
import { recordAuditLog } from "./AuditService.js";

/**
 * Transfer Service
 * Manages transfer validation, beneficiary resolution, core banking adapter invocation,
 * idempotency enforcement, and audit trail capture.
 */
export async function executeCustomerTransfer({
  customer,
  beneficiaryId,
  nickname,
  amount,
  idempotencyKey,
  channel = "voice_pwa"
}) {
  if (customer.status !== "active") {
    const err = new Error("Account is currently inactive or deactivated. Please contact your bank.");
    err.status = 403;
    throw err;
  }

  // 1. Resolve Beneficiary
  let b = null;
  if (beneficiaryId) {
    b = one(
      "SELECT * FROM beneficiaries WHERE id = ? AND customer_id = ? AND (deleted_at IS NULL)",
      [beneficiaryId, customer.id]
    );
  } else if (nickname) {
    const cleanNick = String(nickname).trim().toLowerCase();
    const list = query(
      "SELECT * FROM beneficiaries WHERE customer_id = ? AND LOWER(nickname) = ? AND (deleted_at IS NULL)",
      [customer.id, cleanNick]
    );
    if (list.length === 1) {
      b = list[0];
    } else if (list.length > 1) {
      const err = new Error(`Multiple beneficiaries found with nickname '${nickname}'. Please specify the exact beneficiary.`);
      err.status = 400;
      throw err;
    }
  }

  if (!b) {
    const err = new Error("Saved beneficiary not found.");
    err.status = 400;
    throw err;
  }

  // 2. Parse Amount (in Naira to Kobo)
  const kobo = Math.round(Number(amount) * 100);
  if (!Number.isFinite(kobo) || kobo <= 0) {
    const err = new Error("Please provide a valid transfer amount in Naira.");
    err.status = 400;
    throw err;
  }

  // 3. Available balance verification
  if (kobo > customer.balance) {
    const err = new Error(`Insufficient available balance. You requested ${money(kobo)}, but your balance is ${money(customer.balance)}.`);
    err.status = 400;
    throw err;
  }

  const recipientName = b.nickname || b.account_holder_name || b.name;

  // 4. Execute via Core Banking Adapter
  const result = await bankingAdapter.executeTransfer({
    fromAccountNumber: customer.account_number,
    toAccountNumber: b.account_number,
    destinationBank: b.bank_name,
    recipientName,
    amountKobo: kobo,
    narration: `Transfer to ${recipientName} (${b.bank_name})`,
    idempotencyKey,
    channel
  });

  // 5. Record Audit Log
  recordAuditLog({
    actorType: "customer",
    actorId: customer.id,
    action: "TRANSFER_EXECUTED",
    details: {
      reference: result.reference,
      amountKobo: kobo,
      beneficiaryId: b.id,
      beneficiaryName: recipientName,
      toAccount: b.account_number,
      bank: b.bank_name,
      channel
    }
  });

  return {
    success: true,
    reference: result.reference,
    transactionId: result.transactionId || result.reference,
    amount: kobo,
    formattedAmount: money(kobo),
    balance: result.newBalanceKobo,
    formattedBalance: money(result.newBalanceKobo),
    beneficiary: {
      id: b.id,
      nickname: recipientName,
      accountHolderName: b.account_holder_name || recipientName,
      accountNumber: b.account_number,
      bankName: b.bank_name
    },
    message: `Your transfer of ${money(kobo)} to ${recipientName} was successful.`
  };
}
