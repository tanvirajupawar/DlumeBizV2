import mongoose from "mongoose";
import Vendor from "../models/vendor.model.js";
import Purchase from "../models/purchase.model.js";

const FIELDS = [
  "first_name", "last_name", "company_name", "contact_no_1", "email",
  "address_line_1", "address_line_2", "city", "state", "pincode",
  "opening_balance", "is_active",
];

// Only allow known fields (company_id can never come from the client)
const pick = (body) =>
  Object.fromEntries(
    FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f]])
  );

// outstanding = opening balance + unpaid amount of all purchases
const withOutstanding = async (companyId, vendors) => {
  const totals = await Purchase.aggregate([
    {
      $match: {
        company_id: new mongoose.Types.ObjectId(String(companyId)),
        vendor_id: { $in: vendors.map((s) => s._id) },
      },
    },
    {
      $group: {
        _id: "$vendor_id",
        due: { $sum: { $subtract: ["$total_amount", "$amount_paid"] } },
      },
    },
  ]);

  const dueBy = new Map(totals.map((t) => [String(t._id), t.due]));

  return vendors.map((s) => ({
    ...s,
    outstanding: Number(
      (Number(s.opening_balance || 0) + (dueBy.get(String(s._id)) || 0)).toFixed(2)
    ),
  }));
};

const handleError = (res, error, message) => {
  console.error(message, error);
  const invalid = ["ValidationError", "CastError"].includes(error.name);
  return res.status(invalid ? 400 : 500).json({
    success: false,
    message: invalid ? error.message : message,
  });
};

export const getVendors = async (req, res) => {
  try {
    const companyId = req.user.company_id;
    const vendors = await Vendor.find({ company_id: companyId })
      .sort({ first_name: 1 })
      .lean();

    return res.json({ success: true, data: await withOutstanding(companyId, vendors) });
  } catch (error) {
    return handleError(res, error, "Failed to fetch vendors");
  }
};

export const createVendor = async (req, res) => {
  try {
    const companyId = req.user.company_id;
    const vendor = await Vendor.create({ ...pick(req.body), company_id: companyId });
    const [data] = await withOutstanding(companyId, [vendor.toObject()]);

    return res.status(201).json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to create vendor");
  }
};

export const updateVendor = async (req, res) => {
  try {
    const companyId = req.user.company_id;
    const vendor = await Vendor.findOneAndUpdate(
      { _id: req.params.id, company_id: companyId },
      { $set: pick(req.body) },
      { new: true, runValidators: true }
    ).lean();

    if (!vendor) {
      return res.status(404).json({ success: false, message: "Vendor not found" });
    }

    const [data] = await withOutstanding(companyId, [vendor]);
    return res.json({ success: true, data });
  } catch (error) {
    return handleError(res, error, "Failed to update vendor");
  }
};