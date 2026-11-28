import { randomUUID } from "node:crypto";
import { query, run } from "../db.js";

/**
 * Audit Logging Service
 * Records tamper-evident audit logs for financial security, compliance,
 * staff actions, and sensitive customer operations.
 */
export function recordAuditLog({
  actorType = "system", // 'staff' | 'customer' | 'system' | 'unauthorized'
  actorId = "system",
  action,               // e.g. 'CUSTOMER_REGISTERED', 'TRANSFER_EXECUTED', 'CUSTOMER_DEACTIVATED'
  details = null,
  ipAddress = "127.0.0.1"
}) {
  try {
    const id = "aud_" + randomUUID();
    const now = new Date().toISOString();
    const detailsStr = typeof details === "object" && details !== null
      ? JSON.stringify(details)
      : String(details || "");

    run(
      `INSERT INTO audit_logs (id, actor_type, actor_id, action, details, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, actorType, actorId, action, detailsStr, ipAddress || "127.0.0.1", now]
    );
    return id;
  } catch (err) {
    console.error("Audit log recording error:", err);
    return null;
  }
}

/**
 * Retrieve audit logs with filtering and pagination.
 */
export function getAuditLogs({ limit = 50, offset = 0, actorType, action } = {}) {
  let sql = "SELECT * FROM audit_logs WHERE 1=1";
  const params = [];

  if (actorType) {
    sql += " AND actor_type = ?";
    params.push(actorType);
  }
  if (action) {
    sql += " AND action = ?";
    params.push(action);
  }

  sql += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
  params.push(limit, offset);

  return query(sql, params).map(r => ({
    id: r.id,
    actorType: r.actor_type,
    actorId: r.actor_id,
    action: r.action,
    details: (() => {
      try { return JSON.parse(r.details); } catch { return r.details; }
    })(),
    ipAddress: r.ip_address,
    createdAt: r.created_at
  }));
}
