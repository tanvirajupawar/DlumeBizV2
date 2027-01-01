import mongoose from "mongoose";

const { ObjectId } = mongoose.Schema.Types;
const text = { type: String, default: "", trim: true };
const number = { type: Number, default: 0, min: 0 };

const purchaseItemSchema = new mongoose.Schema(
  {
    purchase_id: { type: ObjectId, ref: "Purchase", required: true },
    company_id: { type: ObjectId, ref: "Company", required: true },
    product_id: { type: ObjectId, ref: "Product", default: null },

    product_name: text,
    type: text,
    size: text,
    description: text,

    // Total quantity in the product's base UOM
    qty: { ...number, required: true },

    bags: number,
    units_per_bag: number,

    rate: { ...number, required: true },
    amount: { ...number, required: true },

    discount_type: {
      type: String,
      enum: ["amount", "percent"],
      default: "amount",
    },

    discount_value: number,
    discount_amount: number,

    // Snapshot of the product's base UOM at the time of purchase
    unit: {
      type: String,
      default: "PCS",
      trim: true,
      uppercase: true,
    },

    hsn: text,
    gst_rate: number,
  },
  { timestamps: true }
);

purchaseItemSchema.index({ purchase_id: 1 });
purchaseItemSchema.index({ company_id: 1 });
purchaseItemSchema.index({ product_id: 1 });

export default mongoose.model(
  "PurchaseItem",
  purchaseItemSchema
);