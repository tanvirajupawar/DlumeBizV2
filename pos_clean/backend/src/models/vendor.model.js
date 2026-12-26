import mongoose from "mongoose";

const text = { type: String, default: "", trim: true };

const vendorSchema = new mongoose.Schema(
  {
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },
    first_name: { ...text, required: true },
    last_name: text,
    company_name: text,
    contact_no_1: text,
    email: text,
    address_line_1: text,
    address_line_2: text,
    city: text,
    state: text,
    pincode: text,
    opening_balance: { type: Number, default: 0 },
    is_active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

vendorSchema.index({ company_id: 1, first_name: 1 });

export default mongoose.model("Vendor", vendorSchema);