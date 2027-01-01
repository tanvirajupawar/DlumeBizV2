import mongoose from "mongoose";

const saleItemSchema = new mongoose.Schema(
  {
    sale_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Sale",
      required: true,
    },

    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },

    // PRODUCT sale → actual product ID
    // CALCULATOR sale → null
    product_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      default: null,
    },

    // Snapshot of the product/item name at the time of sale
    product_name: {
      type: String,
      default: "",
      trim: true,
    },

    // Product type snapshot at the time of sale
    type: {
      type: String,
      default: "",
      trim: true,
    },

    // Product size snapshot at the time of sale
    size: {
      type: String,
      default: "",
      trim: true,
    },

    // Used especially for calculator/manual items
    description: {
      type: String,
      default: "",
      trim: true,
    },

  // Total quantity in the product's base UOM
// Bags mode: bags × units_per_bag
// Measurement mode: decimal quantity (KG, L, M, etc.)
// Direct mode: number of pieces, packets, boxes, etc.
qty: {
  type: Number,
  required: true,
  min: 0,
},

    // Number of bags entered in the POS
    bags: {
      type: Number,
      default: 0,
      min: 0,
    },

    // Number of units in each bag
    units_per_bag: {
      type: Number,
      default: 0,
      min: 0,
    },

    rate: {
      type: Number,
      required: true,
      min: 0,
    },

    // Line total before discount (qty × rate)
    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    // Item-wise discount
    discount_type: {
      type: String,
      enum: ["amount", "percent"],
      default: "amount",
    },

    // What was typed: ₹ value or percentage
    discount_value: {
      type: Number,
      default: 0,
      min: 0,
    },

    // Calculated discount in ₹ for this line
    discount_amount: {
      type: Number,
      default: 0,
      min: 0,
    },

  // Snapshot of the product's base UOM at the time of sale
unit: {
  type: String,
  default: "PCS",
  trim: true,
  uppercase: true,
},

    hsn: {
      type: String,
      default: "",
      trim: true,
    },

    gst_rate: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  }
);

saleItemSchema.index({ sale_id: 1 });
saleItemSchema.index({ company_id: 1 });
saleItemSchema.index({ product_id: 1 });

const SaleItem = mongoose.model("SaleItem", saleItemSchema);

export default SaleItem;