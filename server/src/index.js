import "dotenv/config";
import express from "express";
import cors from "cors";
import { initDb } from "./db.js";

// Routes
import healthRoutes from "./routes/healthRoutes.js";
import staffRoutes from "./routes/staffRoutes.js";
import customerRoutes from "./routes/customerRoutes.js";
import beneficiaryRoutes from "./routes/beneficiaryRoutes.js";
import activationRoutes from "./routes/activationRoutes.js";
import webauthnRoutes from "./routes/webauthnRoutes.js";
import customerMeRoutes from "./routes/customerMeRoutes.js";

// Error Handler
import { errorHandler } from "./middleware/errorHandler.js";

const app = express();
const PORT = Number(process.env.PORT || 4000);

// CORS configuration supporting PWA, Dashboard and secure contexts
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps, curl, or server-to-server)
    if (!origin) return callback(null, true);
    // Allow localhost, 127.0.0.1, LAN IPs or configured origins
    const allowed = [
      process.env.EXPECTED_ORIGIN,
      process.env.DASHBOARD_ORIGIN,
      process.env.PUBLIC_CUSTOMER_URL
    ].filter(Boolean);

    if (allowed.some(o => origin.startsWith(o)) || origin.includes("localhost") || origin.includes("127.0.0.1")) {
      return callback(null, true);
    }
    // In demonstration environment, permit access
    callback(null, true);
  },
  credentials: true
}));

app.use(express.json({ limit: "1mb" }));

// Mount API Route modules under /api
app.use("/api", healthRoutes);
app.use("/api", staffRoutes);
app.use("/api", customerRoutes);
app.use("/api", beneficiaryRoutes);
app.use("/api", activationRoutes);
app.use("/api", webauthnRoutes);
app.use("/api", customerMeRoutes);

// Centralized error handler
app.use(errorHandler);

// Initialize DB and start listening
await initDb();

app.listen(PORT, "0.0.0.0", () => {
  console.log(`AccessAble Banking API (Modular 2.2.0) running at http://0.0.0.0:${PORT}`);
  console.log(`Modular Core Banking Adapter active.`);
  console.log(`Ready for Staff Dashboard and Customer PWA`);
});
