import { Router } from "express";
import {
  createPurchase,
  getPurchases,
} from "../controllers/purchase.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";

const router = Router();

router.get("/", authenticate, getPurchases);
router.post("/", authenticate, createPurchase);

export default router;