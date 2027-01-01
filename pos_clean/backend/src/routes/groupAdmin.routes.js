import { Router } from "express";

import {
  getAssignedCompanies,
  getGroupAdminSales,
  getGroupAdminCustomers,
  getGroupAdminInventory,
  getGroupAdminPayments,
} from "../controllers/groupAdmin.controller.js";

import { authenticate } from "../middleware/auth.middleware.js";
import { authorize } from "../middleware/role.middleware.js";

const router = Router();

router.get(
  "/companies",
  authenticate,
  authorize("GROUP_ADMIN"),
  getAssignedCompanies
);

router.get(
  "/sales",
  authenticate,
  authorize("GROUP_ADMIN"),
  getGroupAdminSales
);

router.get(
  "/customers",
  authenticate,
  authorize("GROUP_ADMIN"),
  getGroupAdminCustomers
);

router.get(
  "/inventory",
  authenticate,
  authorize("GROUP_ADMIN"),
  getGroupAdminInventory
);

router.get(
  "/payments",
  authenticate,
  authorize("GROUP_ADMIN"),
  getGroupAdminPayments
);

export default router;