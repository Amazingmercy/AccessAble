import { randomUUID } from "node:crypto";
import { BankingAdapterInterface } from "./BankingAdapterInterface.js";
import { query, one, run, transaction } from "../db.js";

/**
 * SimulatedBankingAdapter
 *
 * Implements IBankingAdapter for local demonstration, sandbox evaluation, and testing.
 * Enforces strict transactional integrity, idempotency deduplication, and ledger checks
 * without connecting to live money rails.
 */
export class SimulatedBankingAdapter extends BankingAdapterInterface {
  constructor() {
    super();
    this.name = "Simulated Core Banking Rails";
    this.maxDemoTransferKobo = 20000000; // ₦200,000 maximum per single demo transfer
  }

  async getAccountBalance(accountNumber) {
    const customer = one(
      "SELECT id, account_number, balance, status FROM customers WHERE account_number = ? AND (deleted_at IS NULL)",
      [accountNumber]
    );
    if (!customer) {
      throw new Error(`Account '${accountNumber}' was not found in core banking ledger.`);
    }

    return {
      accountNumber: customer.account_number,
      currency: "NGN",
      availableBalanceKobo: customer.balance,
      ledgerBalanceKobo: customer.balance,
      status: customer.status
    };
  }

  async getAccountDetails(accountNumber) {
    const customer = one(
      "SELECT id, name, account_number, phone, email, status, created_at FROM customers WHERE account_number = ? AND (deleted_at IS NULL)",
      [accountNumber]
    );
    if (!customer) {
      throw new Error(`Account '${accountNumber}' was not found in core banking.`);
    }

    return {
      accountNumber: customer.account_number,
      accountName: customer.name,
      phone: customer.phone,
      email: customer.email,
      kycLevel: 3,
      status: customer.status,
      openedAt: customer.created_at
    };
  }

  async validateBeneficiary(destinationAccountNumber, destinationBankName) {
    // In simulated sandbox, validate format (standard 10-digit NUBAN)
    const cleanAccount = String(destinationAccountNumber).trim();
    if (!/^\d{10}$/.test(cleanAccount) && !cleanAccount.startsWith("AB-")) {
      return {
        valid: false,
        accountName: "",
        reason: "Invalid account number format. Expected 10-digit NUBAN."
      };
    }

    // Check if the beneficiary corresponds to an existing customer or saved record
    const existing = one(
      "SELECT name FROM customers WHERE account_number = ?",
      [cleanAccount]
    );

    return {
      valid: true,
      accountName: existing ? existing.name : "Verified Account Holder",
      bankName: destinationBankName || "Commercial Bank",
      kycStatus: "verified"
    };
  }

  async executeTransfer(params) {
    const {
      fromAccountNumber,
      toAccountNumber,
      destinationBank,
      recipientName,
      amountKobo,
      narration,
      idempotencyKey,
      channel = "voice_pwa"
    } = params;

    if (!fromAccountNumber) throw new Error("Source account number is required.");
    if (!toAccountNumber) throw new Error("Destination account number is required.");
    if (!amountKobo || amountKobo <= 0) throw new Error("Transfer amount must be greater than zero.");
    if (amountKobo > this.maxDemoTransferKobo) {
      throw new Error(`Transfer amount exceeds maximum demonstration limit of ₦200,000.`);
    }

    // Check for idempotency replay
    if (idempotencyKey) {
      const existingTx = one(
        "SELECT id, reference, amount, created_at FROM transactions WHERE idempotency_key = ?",
        [idempotencyKey]
      );
      if (existingTx) {
        // Return existing successful transaction details (idempotent result)
        const currentBal = one("SELECT balance FROM customers WHERE account_number = ?", [fromAccountNumber])?.balance || 0;
        return {
          success: true,
          reference: existingTx.reference,
          newBalanceKobo: currentBal,
          status: "successful",
          timestamp: existingTx.created_at,
          isReplay: true
        };
      }
    }

    return transaction(() => {
      // 1. Fetch and lock sender
      const sender = one(
        "SELECT id, name, account_number, balance, status FROM customers WHERE account_number = ?",
        [fromAccountNumber]
      );

      if (!sender) {
        throw new Error(`Debited account '${fromAccountNumber}' does not exist.`);
      }
      if (sender.status !== "active") {
        throw new Error("Cannot execute transfer: Debited account is currently inactive or suspended.");
      }
      if (sender.balance < amountKobo) {
        const reqNaira = (amountKobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 });
        const balNaira = (sender.balance / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 });
        throw new Error(`Insufficient available balance. You requested ₦${reqNaira}, but your balance is ₦${balNaira}.`);
      }

      // 2. Generate references
      const txId = "tx_" + randomUUID();
      const timestampStr = new Date().toISOString().replace(/\D/g, "").slice(2, 12);
      const randomSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
      const reference = `TXN-${timestampStr}-${randomSuffix}`;
      const now = new Date().toISOString();
      const cleanNarration = narration || `Transfer to ${recipientName} (${destinationBank || 'Bank'})`;

      // 3. Debit sender
      run("UPDATE customers SET balance = balance - ? WHERE id = ?", [amountKobo, sender.id]);

      // 4. Record transaction in ledger
      run(
        `INSERT INTO transactions
          (id, reference, idempotency_key, customer_id, type, description, amount, status, channel, created_at)
          VALUES (?, ?, ?, ?, 'debit', ?, ?, 'successful', ?, ?)`,
        [txId, reference, idempotencyKey || null, sender.id, cleanNarration, amountKobo, channel, now]
      );

      // 5. If destination account is internal customer, credit them
      const receiver = one("SELECT id FROM customers WHERE account_number = ?", [toAccountNumber]);
      if (receiver) {
        run("UPDATE customers SET balance = balance + ? WHERE id = ?", [amountKobo, receiver.id]);
        const creditTxId = "tx_" + randomUUID();
        const creditRef = `TXN-${timestampStr}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
        run(
          `INSERT INTO transactions
            (id, reference, idempotency_key, customer_id, type, description, amount, status, channel, created_at)
            VALUES (?, ?, NULL, ?, 'credit', ?, ?, 'successful', ?, ?)`,
          [creditTxId, creditRef, receiver.id, `Transfer from ${sender.name}`, amountKobo, channel, now]
        );
      }

      const newBalance = sender.balance - amountKobo;
      return {
        success: true,
        transactionId: txId,
        reference,
        newBalanceKobo: newBalance,
        status: "successful",
        timestamp: now,
        isReplay: false
      };
    });
  }

  async getTransactionHistory(accountNumber, options = {}) {
    const { limit = 20, offset = 0 } = options;
    const customer = one("SELECT id FROM customers WHERE account_number = ?", [accountNumber]);
    if (!customer) return [];

    const rows = query(
      `SELECT id, reference, type, description, amount, status, channel, created_at AS createdAt
       FROM transactions
       WHERE customer_id = ?
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [customer.id, limit, offset]
    );

    return rows.map(r => ({
      id: r.id,
      reference: r.reference || `TXN-${r.id.substring(0, 6).toUpperCase()}`,
      type: r.type,
      description: r.description,
      amountKobo: r.amount,
      status: r.status,
      channel: r.channel,
      date: r.createdAt
    }));
  }

  async getTransactionStatus(reference) {
    const tx = one(
      "SELECT id, reference, type, description, amount, status, created_at FROM transactions WHERE reference = ?",
      [reference]
    );
    if (!tx) {
      throw new Error(`Transaction reference '${reference}' not found.`);
    }

    return {
      reference: tx.reference,
      status: tx.status,
      amountKobo: tx.amount,
      type: tx.type,
      description: tx.description,
      timestamp: tx.created_at
    };
  }
}
