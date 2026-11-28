import { randomUUID } from "node:crypto";
import { query, one, run, transaction } from "../db.js";
import { recordAuditLog } from "./AuditService.js";

const PUBLIC_CUSTOMER_URL = process.env.PUBLIC_CUSTOMER_URL || "http://localhost:5174";
const TOKEN_EXPIRY_DAYS = 30; // Default activation token validity window

export const money = n => `₦${(Number(n) / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function safeCustomer(c, prefs = null) {
  return {
    id: c.id,
    name: c.name,
    accountNumber: c.account_number,
    phone: c.phone || "",
    email: c.email || "",
    balance: c.balance,
    formattedBalance: money(c.balance),
    status: c.status,
    deletedAt: c.deleted_at || null,
    activationToken: c.activation_token,
    createdAt: c.created_at,
    accessibilityPreferences: prefs || getCustomerPreferences(c.id)
  };
}

export function getCustomerPreferences(customerId) {
  const p = one("SELECT * FROM accessibility_preferences WHERE customer_id = ?", [customerId]);
  if (!p) {
    return {
      voiceGuidance: true,
      speechRate: 1.0,
      textSize: "normal",
      highContrast: false,
      screenReader: true,
      preferredInteractionMode: "voice_first"
    };
  }
  return {
    voiceGuidance: Boolean(p.voice_guidance),
    speechRate: Number(p.speech_rate) || 1.0,
    textSize: p.text_size || "normal",
    highContrast: Boolean(p.high_contrast),
    screenReader: Boolean(p.screen_reader),
    preferredInteractionMode: p.preferred_interaction_mode || "voice_first"
  };
}

export function createCustomer({ name, accountNumber, phone = "", email = "", balance = 0, preferences = {}, beneficiaries = [] }, actor = null) {
  if (!name?.trim()) throw new Error("Customer full name is required.");
  if (!accountNumber?.trim()) throw new Error("Account reference / number is required.");

  const cleanAccount = accountNumber.trim();
  const existing = one("SELECT id FROM customers WHERE account_number = ? AND (deleted_at IS NULL)", [cleanAccount]);
  if (existing) {
    const err = new Error("That account number is already registered.");
    err.status = 409;
    throw err;
  }

  const id = "c_" + randomUUID();
  const token = randomUUID().replaceAll("-", "");
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const parsedBalance = Math.max(0, Math.round(Number(balance || 0) * 100));

  transaction(() => {
    // 1. Insert customer
    run(
      `INSERT INTO customers
        (id, name, account_number, phone, email, balance, activation_token, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
      [id, name.trim(), cleanAccount, phone.trim(), email.trim(), parsedBalance, token, now]
    );

    // 2. Track activation token with expiration
    run(
      `INSERT INTO activation_tokens
        (id, token, customer_id, status, expires_at, created_at)
        VALUES (?, ?, ?, 'active', ?, ?)`,
      ["tok_" + randomUUID(), token, id, expiresAt, now]
    );

    // 3. Insert accessibility preferences
    run(
      `INSERT INTO accessibility_preferences
        (customer_id, voice_guidance, speech_rate, text_size, high_contrast, screen_reader, preferred_interaction_mode, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        preferences.voiceGuidance !== false ? 1 : 0,
        Number(preferences.speechRate) || 1.0,
        preferences.textSize || "normal",
        preferences.highContrast ? 1 : 0,
        preferences.screenReader !== false ? 1 : 0,
        preferences.preferredInteractionMode || "voice_first",
        now
      ]
    );

    // 4. Insert beneficiaries
    if (Array.isArray(beneficiaries) && beneficiaries.length > 0) {
      for (const b of beneficiaries) {
        const nick = (b.nickname || b.name || "").trim();
        const holder = (b.accountHolderName || b.name || nick).trim();
        const acct = (b.accountNumber || "").trim();
        const bank = (b.bankName || "Demo Bank").trim();
        if (nick || acct) {
          run(
            `INSERT INTO beneficiaries
              (id, customer_id, name, nickname, account_holder_name, account_number, bank_name, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            ["b_" + randomUUID(), id, nick, nick, holder, acct, bank, now]
          );
        }
      }
    }
  });

  recordAuditLog({
    actorType: actor?.role ? "staff" : "system",
    actorId: actor?.id || "staff-operator",
    action: "CUSTOMER_REGISTERED",
    details: { customerId: id, name: name.trim(), accountNumber: cleanAccount }
  });

  const activationUrl = `${PUBLIC_CUSTOMER_URL}/activate/${token}`;
  return {
    customer: {
      id,
      name: name.trim(),
      accountNumber: cleanAccount,
      phone: phone.trim(),
      email: email.trim(),
      balance: parsedBalance,
      status: "active"
    },
    activationUrl,
    token
  };
}

export function updateCustomer(id, { name, phone = "", email = "", balance }, actor = null) {
  const c = one("SELECT * FROM customers WHERE id = ? AND (deleted_at IS NULL)", [id]);
  if (!c) {
    const err = new Error("Customer not found.");
    err.status = 404;
    throw err;
  }

  if (!name?.trim()) {
    const err = new Error("Customer full name is required.");
    err.status = 400;
    throw err;
  }

  const updatedBalance = balance !== undefined && balance !== null
    ? Math.max(0, Math.round(Number(balance) * 100))
    : c.balance;

  run(
    "UPDATE customers SET name = ?, phone = ?, email = ?, balance = ? WHERE id = ?",
    [name.trim(), phone.trim(), email.trim(), updatedBalance, c.id]
  );

  recordAuditLog({
    actorType: actor?.role ? "staff" : "system",
    actorId: actor?.id || "staff-operator",
    action: "CUSTOMER_UPDATED",
    details: { customerId: id, changes: { name: name.trim(), balance: updatedBalance } }
  });

  return safeCustomer({ ...c, name: name.trim(), phone: phone.trim(), email: email.trim(), balance: updatedBalance });
}

export function setCustomerStatus(id, status, actor = null) {
  const c = one("SELECT * FROM customers WHERE id = ? AND (deleted_at IS NULL)", [id]);
  if (!c) {
    const err = new Error("Customer not found.");
    err.status = 404;
    throw err;
  }

  if (!["active", "deactivated", "suspended"].includes(status)) {
    const err = new Error("Status must be either 'active', 'deactivated', or 'suspended'.");
    err.status = 400;
    throw err;
  }

  run("UPDATE customers SET status = ? WHERE id = ?", [status, c.id]);

  recordAuditLog({
    actorType: actor?.role ? "staff" : "system",
    actorId: actor?.id || "staff-operator",
    action: status === "active" ? "CUSTOMER_REACTIVATED" : "CUSTOMER_DEACTIVATED",
    details: { customerId: id, previousStatus: c.status, newStatus: status }
  });

  return safeCustomer({ ...c, status });
}

export function softDeleteCustomer(id, actor = null) {
  const c = one("SELECT * FROM customers WHERE id = ? AND (deleted_at IS NULL)", [id]);
  if (!c) {
    const err = new Error("Customer not found.");
    err.status = 404;
    throw err;
  }

  const now = new Date().toISOString();
  // Soft deletion preserves transactions, audit logs, and historical balance statements
  run("UPDATE customers SET deleted_at = ?, status = 'deactivated' WHERE id = ?", [now, c.id]);

  recordAuditLog({
    actorType: actor?.role ? "staff" : "system",
    actorId: actor?.id || "staff-operator",
    action: "CUSTOMER_SOFT_DELETED",
    details: { customerId: id, name: c.name, accountNumber: c.account_number }
  });

  return { success: true, message: `Customer ${c.name} has been safely deactivated and soft-deleted.` };
}

export function updateCustomerPreferences(id, prefs, actor = null) {
  const c = one("SELECT * FROM customers WHERE id = ? AND (deleted_at IS NULL)", [id]);
  if (!c) {
    const err = new Error("Customer not found.");
    err.status = 404;
    throw err;
  }

  const {
    voiceGuidance = true,
    speechRate = 1.0,
    textSize = "normal",
    highContrast = false,
    screenReader = true,
    preferredInteractionMode = "voice_first"
  } = prefs;

  const now = new Date().toISOString();
  run(
    `INSERT OR REPLACE INTO accessibility_preferences
      (customer_id, voice_guidance, speech_rate, text_size, high_contrast, screen_reader, preferred_interaction_mode, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      c.id,
      voiceGuidance ? 1 : 0,
      Number(speechRate) || 1.0,
      textSize,
      highContrast ? 1 : 0,
      screenReader ? 1 : 0,
      preferredInteractionMode,
      now
    ]
  );

  recordAuditLog({
    actorType: actor?.role ? "staff" : "customer",
    actorId: actor?.id || c.id,
    action: "ACCESSIBILITY_PREFERENCES_UPDATED",
    details: { customerId: id, preferences: prefs }
  });

  return getCustomerPreferences(c.id);
}

export function regenerateActivationToken(id, actor = null) {
  const c = one("SELECT * FROM customers WHERE id = ? AND (deleted_at IS NULL)", [id]);
  if (!c) {
    const err = new Error("Customer not found.");
    err.status = 404;
    throw err;
  }

  const newToken = randomUUID().replaceAll("-", "");
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + TOKEN_EXPIRY_DAYS * 24 * 60 * 60 * 1000).toISOString();

  transaction(() => {
    // Revoke old tokens
    run("UPDATE activation_tokens SET status = 'revoked' WHERE customer_id = ? AND status = 'active'", [c.id]);

    // Insert new active token
    run(
      `INSERT INTO activation_tokens (id, token, customer_id, status, expires_at, created_at)
       VALUES (?, ?, ?, 'active', ?, ?)`,
      ["tok_" + randomUUID(), newToken, c.id, expiresAt, now]
    );

    // Update customer pointer
    run("UPDATE customers SET activation_token = ? WHERE id = ?", [newToken, c.id]);
  });

  recordAuditLog({
    actorType: actor?.role ? "staff" : "system",
    actorId: actor?.id || "staff-operator",
    action: "NFC_TOKEN_REGENERATED",
    details: { customerId: id, previousToken: c.activation_token }
  });

  return {
    activationUrl: `${PUBLIC_CUSTOMER_URL}/activate/${newToken}`,
    token: newToken
  };
}
