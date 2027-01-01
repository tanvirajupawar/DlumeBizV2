
import mongoose from "mongoose";

const customerReturnItemSchema = new mongoose.Schema(
  {
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },

    return_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CustomerReturn",
      required: true,
      index: true,
    },

    product_id: {
  type: mongoose.Schema.Types.ObjectId,
  ref: "Product",
  default: null,
  index: true,
},

    description: {
      type: String,
      default: "",
      trim: true,
    },

 // Returned quantity in the product's base UOM
qty: {
  type: Number,
  required: true,
  min: 0.000001,
},


// Snapshot of the product's base UOM at the time of return
unit: {
  type: String,
  default: "PCS",
  trim: true,
  uppercase: true,
},

    price: {
      type: Number,
      required: true,
      min: 0,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  {
    timestamps: true,
  }
);

customerReturnItemSchema.index({
  company_id: 1,
  return_id: 1,
});

const CustomerReturnItem = mongoose.model(
  "CustomerReturnItem",
  customerReturnItemSchema
);

export default CustomerReturnItem;
