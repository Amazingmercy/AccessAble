import { randomUUID } from "node:crypto";
import { query, one, run } from "../db.js";
import { recordAuditLog } from "./AuditService.js";

export function getBeneficiaries(customerId) {
  return query(
    `SELECT id, nickname, account_holder_name AS accountHolderName,
            nickname AS name, account_number AS accountNumber, bank_name AS bankName,
            created_at AS createdAt
     FROM beneficiaries
     WHERE customer_id = ? AND (deleted_at IS NULL)
     ORDER BY nickname ASC`,
    [customerId]
  );
}

export function addBeneficiary(customerId, { nickname, accountHolderName, accountNumber, bankName = "Commercial Bank" }, actor = null) {
  if (!nickname?.trim()) {
    const err = new Error("Beneficiary nickname is required (e.g. Mama).");
    err.status = 400;
    throw err;
  }
  if (!accountNumber?.trim()) {
    const err = new Error("Account number is required.");
    err.status = 400;
    throw err;
  }

  const bId = "b_" + randomUUID();
  const nick = nickname.trim();
  const holder = (accountHolderName || nick).trim();
  const acct = accountNumber.trim();
  const bank = (bankName || "Commercial Bank").trim();
  const now = new Date().toISOString();

  run(
    `INSERT INTO beneficiaries
      (id, customer_id, name, nickname, account_holder_name, account_number, bank_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [bId, customerId, nick, nick, holder, acct, bank, now]
  );

  recordAuditLog({
    actorType: actor?.role ? "staff" : "customer",
    actorId: actor?.id || customerId,
    action: "BENEFICIARY_ADDED",
    details: { customerId, beneficiaryId: bId, nickname: nick, accountNumber: acct, bank }
  });

  return {
    id: bId,
    nickname: nick,
    accountHolderName: holder,
    accountNumber: acct,
    bankName: bank,
    createdAt: now
  };
}

export function updateBeneficiary(customerId, bId, { nickname, accountHolderName, accountNumber, bankName }, actor = null) {
  const b = one(
    "SELECT * FROM beneficiaries WHERE id = ? AND customer_id = ? AND (deleted_at IS NULL)",
    [bId, customerId]
  );
  if (!b) {
    const err = new Error("Beneficiary not found.");
    err.status = 404;
    throw err;
  }

  const nick = (nickname || b.nickname || b.name).trim();
  const holder = (accountHolderName || b.account_holder_name || nick).trim();
  const acct = (accountNumber || b.account_number).trim();
  const bank = (bankName || b.bank_name).trim();

  run(
    `UPDATE beneficiaries
      SET name = ?, nickname = ?, account_holder_name = ?, account_number = ?, bank_name = ?
      WHERE id = ? AND customer_id = ?`,
    [nick, nick, holder, acct, bank, b.id, customerId]
  );

  recordAuditLog({
    actorType: actor?.role ? "staff" : "customer",
    actorId: actor?.id || customerId,
    action: "BENEFICIARY_UPDATED",
    details: { customerId, beneficiaryId: bId, nickname: nick }
  });

  return {
    id: b.id,
    nickname: nick,
    accountHolderName: holder,
    accountNumber: acct,
    bankName: bank
  };
}

export function deleteBeneficiary(customerId, bId, actor = null) {
  const b = one(
    "SELECT * FROM beneficiaries WHERE id = ? AND customer_id = ? AND (deleted_at IS NULL)",
    [bId, customerId]
  );
  if (!b) {
    const err = new Error("Beneficiary not found.");
    err.status = 404;
    throw err;
  }

  // Soft deletion or hard deletion with audit record
  run("DELETE FROM beneficiaries WHERE id = ? AND customer_id = ?", [b.id, customerId]);

  recordAuditLog({
    actorType: actor?.role ? "staff" : "customer",
    actorId: actor?.id || customerId,
    action: "BENEFICIARY_DELETED",
    details: { customerId, beneficiaryId: bId, nickname: b.nickname || b.name }
  });

  return { success: true, message: `Beneficiary '${b.nickname || b.name}' removed.` };
}
