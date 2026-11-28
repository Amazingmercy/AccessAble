import { recordAuditLog } from "../services/AuditService.js";

/**
 * Centralized error handling middleware
 */
export function errorHandler(err, req, res, next) {
  console.error("Unhandled error caught in middleware:", err);

  recordAuditLog({
    actorType: req.staff ? "staff" : req.customer ? "customer" : "system",
    actorId: req.staff?.id || req.customer?.id || "anonymous",
    action: "SERVER_ERROR",
    details: {
      message: err.message,
      stack: process.env.NODE_ENV === "development" ? err.stack : undefined,
      path: req.originalUrl,
      method: req.method
    },
    ipAddress: req.ip
  });

  const statusCode = err.status || err.statusCode || 500;
  const message = err.clientMessage || (statusCode === 500 ? "Something went wrong on the server." : err.message);

  res.status(statusCode).json({ error: message });
}
