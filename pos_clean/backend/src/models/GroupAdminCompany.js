
import mongoose from "mongoose";

const groupAdminCompanySchema = new mongoose.Schema(
  {
    group_admin_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },

    is_active: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate company assignments.
groupAdminCompanySchema.index(
  { group_admin_id: 1, company_id: 1 },
  { unique: true }
);

// Find all companies assigned to a Group Admin.
groupAdminCompanySchema.index({
  group_admin_id: 1,
  is_active: 1,
});

const GroupAdminCompany = mongoose.model(
  "GroupAdminCompany",
  groupAdminCompanySchema
);

export default GroupAdminCompany;
