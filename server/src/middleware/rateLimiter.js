/**
 * Lightweight In-Memory Sliding-Window Rate Limiter
 * Does not require external Redis, suitable for single-instance or local deployment.
 */
export function rateLimiter({ windowMs = 60000, maxRequests = 30, message = "Too many requests. Please try again shortly." }) {
  const store = new Map();

  return (req, res, next) => {
    const key = req.ip || req.headers["x-forwarded-for"] || "127.0.0.1";
    const now = Date.now();
    const timestamps = store.get(key) || [];

    // Filter out timestamps outside the sliding window
    const validTimestamps = timestamps.filter(ts => now - ts < windowMs);

    if (validTimestamps.length >= maxRequests) {
      return res.status(429).json({
        error: message,
        retryAfterSeconds: Math.ceil((windowMs - (now - validTimestamps[0])) / 1000)
      });
    }

    validTimestamps.push(now);
    store.set(key, validTimestamps);

    // Periodic cleanup of stale keys
    if (store.size > 2000) {
      for (const [k, v] of store.entries()) {
        if (v.every(ts => now - ts >= windowMs)) {
          store.delete(k);
        }
      }
    }

    next();
  };
}
