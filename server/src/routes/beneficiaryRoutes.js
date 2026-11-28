import { Router } from "express";
import { one } from "../db.js";
import { staffAuth, requireRole } from "../middleware/staffAuth.js";
import {
  getBeneficiaries,
  addBeneficiary,
  updateBeneficiary,
  deleteBeneficiary
} from "../services/BeneficiaryService.js";

const router = Router();

router.get("/customers/:id/beneficiaries", staffAuth, (req, res) => {
  const c = one("SELECT id FROM customers WHERE id = ? AND (deleted_at IS NULL)", [req.params.id]);
  if (!c) return res.status(404).json({ error: "Customer not found." });
  const list = getBeneficiaries(c.id);
  res.json(list);
});

router.post("/customers/:id/beneficiaries", staffAuth, requireRole(["admin", "teller"]), (req, res, next) => {
  try {
    const c = one("SELECT id FROM customers WHERE id = ? AND (deleted_at IS NULL)", [req.params.id]);
    if (!c) return res.status(404).json({ error: "Customer not found." });
    const ben = addBeneficiary(c.id, req.body, req.staff);
    res.status(201).json({ success: true, beneficiary: ben });
  } catch (err) {
    next(err);
  }
});

router.put("/customers/:id/beneficiaries/:bId", staffAuth, requireRole(["admin", "teller"]), (req, res, next) => {
  try {
    const ben = updateBeneficiary(req.params.id, req.params.bId, req.body, req.staff);
    res.json({ success: true, beneficiary: ben });
  } catch (err) {
    next(err);
  }
});

router.delete("/customers/:id/beneficiaries/:bId", staffAuth, requireRole(["admin", "teller"]), (req, res, next) => {
  try {
    const result = deleteBeneficiary(req.params.id, req.params.bId, req.staff);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
