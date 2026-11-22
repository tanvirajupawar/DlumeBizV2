import { Router } from "express";
import {
  getCustomerLedger,
  getAllCustomerOutstanding,
} from "../controllers/customer_ledger.controller.js";

import { authenticate } from "../middleware/auth.middleware.js";

const router = Router();

// IMPORTANT: Keep this route BEFORE /:id
router.get("/outstanding", authenticate, getAllCustomerOutstanding);

router.get("/:id", authenticate, getCustomerLedger);

export default router;