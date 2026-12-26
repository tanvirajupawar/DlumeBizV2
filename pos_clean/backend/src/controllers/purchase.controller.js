import mongoose from "mongoose";
import Purchase, { PurchaseCounter } from "../models/purchase.model.js";
import Vendor from "../models/vendor.model.js";
import Product from "../models/product.model.js";
import StockManagement from "../models/stock_management.model.js";

const round = (n) => Number(n.toFixed(2));

const fail = (status, message) => {
  const error = new Error(message);
  error.statusCode = status;
  throw error;
};

export const createPurchase = async (req, res) => {
  const session = await mongoose.startSession();
  let purchase;
  const startedAt = Date.now();

  try {
    await session.withTransaction(async () => {
      const companyId = req.user.company_id;
      const {
        vendor_id,
        purchase_date,
        items,
        amount_paid = 0,
        payment_method = "cash",
        discount_amount = 0,
      } = req.body;

      if (!mongoose.isValidObjectId(vendor_id)) fail(400, "Select a vendor");
      if (!Array.isArray(items) || items.length === 0) fail(400, "At least one item is required");

      for (const item of items) {
        const qty = Number(item.qty);
        const rate = Number(item.rate);
        if (!Number.isFinite(qty) || qty <= 0) fail(400, "Quantity must be greater than 0");
        if (!Number.isFinite(rate) || rate <= 0) fail(400, "Rate must be greater than 0");
      }

      const date = purchase_date ? new Date(`${purchase_date}T12:00:00`) : new Date();
      if (Number.isNaN(date.getTime())) fail(400, "Invalid purchase date");

      const vendor = await Vendor.findOne({
        _id: vendor_id,
        company_id: companyId,
        is_active: true,
      }).session(session).lean();
      if (!vendor) fail(404, "Vendor not found");

      // All products in one query
      const ids = [...new Set(items.filter((i) => i.product_id).map((i) => String(i.product_id)))];
      const products = ids.length
        ? await Product.find({ _id: { $in: ids }, company_id: companyId })
            .select("product")
            .session(session)
            .lean()
        : [];
      const productMap = new Map(products.map((p) => [String(p._id), p]));

      const qtyByProduct = new Map();
      const rateByProduct = new Map();

      const preparedItems = items.map((item) => {
        const qty = Number(item.qty);
        const rate = Number(item.rate);
        let product = null;

        if (item.product_id) {
          product = productMap.get(String(item.product_id));
          if (!product) fail(404, "Product not found");
          const key = String(product._id);
          qtyByProduct.set(key, (qtyByProduct.get(key) || 0) + qty);
          rateByProduct.set(key, rate);
        }

        return {
          product_id: product?._id || null,
          product_name: item.product_name || product?.product || "Item",
          qty,
          bags: Number(item.bags) || 0,
          units_per_bag: Number(item.units_per_bag) || 0,
          rate,
          amount: round(qty * rate),
        };
      });

      const subtotal = round(preparedItems.reduce((sum, i) => sum + i.amount, 0));
      const discount = round(Number(discount_amount) || 0);
      if (discount < 0 || discount > subtotal) fail(400, "Invalid discount");
      const total = round(subtotal - discount);

      // Only unpaid purchases, oldest first
      const earlier = await Purchase.find({
        company_id: companyId,
        vendor_id: vendor._id,
        $expr: { $lt: ["$amount_paid", "$total_amount"] },
      })
        .select("total_amount amount_paid")
        .sort({ purchase_date: 1, createdAt: 1 })
        .session(session)
        .lean();

      const previousDue = earlier.reduce(
        (sum, p) => sum + p.total_amount - p.amount_paid,
        Number(vendor.opening_balance || 0)
      );

      const paid = Number(amount_paid);
      if (!Number.isFinite(paid) || paid < 0 || paid > total + Math.max(0, previousDue) + 0.01) {
        fail(400, "Paid amount is more than the total payable");
      }

      const counter = await PurchaseCounter.findOneAndUpdate(
        { _id: companyId },
        { $inc: { seq: 1 } },
        { new: true, upsert: true, session }
      );

      [purchase] = await Purchase.create(
        [{
          company_id: companyId,
          vendor_id: vendor._id,
          purchase_no: `PUR-${String(counter.seq).padStart(4, "0")}`,
          purchase_date: date,
          items: preparedItems,
          discount_amount: discount,
          total_amount: total,
          amount_paid: Math.min(round(paid), total),
          payment_method,
          created_by: req.user._id,
        }],
        { session }
      );

      // Extra money clears old dues in one bulk write
      let extra = round(Math.max(0, paid - total));
      const dueUpdates = [];
      for (const old of earlier) {
        if (extra <= 0) break;
        const due = round(old.total_amount - old.amount_paid);
        if (due <= 0) continue;
        const applied = Math.min(due, extra);
        dueUpdates.push({
          updateOne: {
            filter: { _id: old._id, company_id: companyId },
            update: { $set: { amount_paid: round(old.amount_paid + applied) } },
          },
        });
        extra = round(extra - applied);
      }
      if (dueUpdates.length) await Purchase.bulkWrite(dueUpdates, { session });

      if (extra > 0) {
        await Vendor.updateOne(
          { _id: vendor._id, company_id: companyId },
          { $inc: { opening_balance: -extra } },
          { session }
        );
      }

      if (!qtyByProduct.size) return;

      // All stock records in one query
      const stocks = await StockManagement.find({
        company_id: companyId,
        product_id: { $in: [...qtyByProduct.keys()] },
      }).session(session);
      const stockMap = new Map(stocks.map((s) => [String(s.product_id), s]));

      // Saved one by one so your model still recalculates total_stock
      for (const [productId, qty] of qtyByProduct) {
        const stock =
          stockMap.get(productId) ||
          new StockManagement({ company_id: companyId, product_id: productId, in: 0, out: 0 });
        stock.in = Number(stock.in || 0) + qty;
        await stock.save({ session });
      }

      await Product.bulkWrite(
        [...rateByProduct].map(([productId, rate]) => ({
          updateOne: {
            filter: { _id: productId, company_id: companyId },
            update: { $set: { purchase_price: rate } },
          },
        })),
        { session }
      );
    });

    console.log(`CREATE PURCHASE took ${Date.now() - startedAt} ms`);

    return res.status(201).json({ success: true, message: "Purchase saved", data: purchase });
  } catch (error) {
    console.error("Create purchase error:", error);
    const status =
      error.statusCode || (["ValidationError", "CastError"].includes(error.name) ? 400 : 500);

    return res.status(status).json({
      success: false,
      message: status === 500 ? "Failed to save purchase" : error.message,
    });
  } finally {
    await session.endSession();
  }
};
export const getPurchases = async (req, res) => {
  try {
    const filter = { company_id: req.user.company_id };
    if (req.query.vendor_id) filter.vendor_id = req.query.vendor_id;

    const data = await Purchase.find(filter)
      .populate("vendor_id", "first_name last_name company_name contact_no_1")
      .sort({ purchase_date: -1, createdAt: -1 })
      .lean();

    return res.json({ success: true, data });
  } catch (error) {
    console.error("Get purchases error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch purchases" });
  }
};