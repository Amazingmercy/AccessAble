import { Router } from "express";

const router = Router();

router.get("/health", (req, res) => {
  res.json({
    ok: true,
    service: "AccessAble Banking API",
    version: "2.2.0",
    environment: "demonstration",
    timestamp: new Date().toISOString()
  });
});

export default router;
