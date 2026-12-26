import { Router } from "express";
import {
  getVendors,
  createVendor,
  updateVendor,
} from "../controllers/vendor.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";

const router = Router();

router.get("/", authenticate, getVendors);
router.post("/", authenticate, createVendor);
router.put("/:id", authenticate, updateVendor);

export default router;