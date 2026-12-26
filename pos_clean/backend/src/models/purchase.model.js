import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;

const purchaseItemSchema = new mongoose.Schema({
  product_id: { type: ObjectId, ref: "Product", default: null },
  product_name: { type: String, default: "", trim: true },
  qty: { type: Number, required: true, min: 0 },
  bags: { type: Number, default: 0, min: 0 },
  units_per_bag: { type: Number, default: 0, min: 0 },
  rate: { type: Number, required: true, min: 0 },
  amount: { type: Number, required: true, min: 0 },
});

const purchaseSchema = new mongoose.Schema(
  {
    company_id: { type: ObjectId, ref: "Company", required: true },
    vendor_id: { type: ObjectId, ref: "Vendor", required: true },
    purchase_no: { type: String, required: true },
    purchase_date: { type: Date, default: Date.now },
    items: [purchaseItemSchema],
    total_amount: { type: Number, required: true, min: 0 },
    amount_paid: { type: Number, default: 0, min: 0 },
    payment_method: { type: String, enum: ["cash", "upi", "card"], default: "cash" },
    created_by: { type: ObjectId, ref: "User", required: true },
    discount_amount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

purchaseSchema.index({ company_id: 1, purchase_no: 1 }, { unique: true });
purchaseSchema.index({ company_id: 1, vendor_id: 1, purchase_date: -1 });
purchaseSchema.index({ company_id: 1, purchase_date: -1, createdAt: -1 });

// One running purchase number per company
const counterSchema = new mongoose.Schema({
  _id: ObjectId, // company_id
  seq: { type: Number, default: 0 },
});

export const PurchaseCounter = mongoose.model("PurchaseCounter", counterSchema);
export default mongoose.model("Purchase", purchaseSchema);