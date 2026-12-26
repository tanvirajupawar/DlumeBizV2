import Payment from "../models/payment.model.js";
import PaymentAllocation from "../models/payment_allocation.model.js";
import Sale from "../models/sale.model.js";
import Company from "../models/company.model.js";
import Customer from "../models/customer.model.js";
import CustomerLedger from "../models/customer_ledger.model.js";
import CustomerReturn from "../models/customer_return.model.js";
import CustomerReturnAllocation from "../models/customer_return_allocation.model.js";
import mongoose from "mongoose";

export const createPayment = async (req, res) => {
  let session = null;
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const fail = (status, message) =>
    res.status(status).json({ success: false, message });

  try {
    const companyId = req.user.company_id;
    const {
      sale_id,
      customer_id,
      amount,
      payment_method,
      payment_date,
      reference_no = "",
      remarks = "",
    } = req.body;

    if (!sale_id && !customer_id) return fail(400, "sale_id or customer_id is required");

    const paymentAmount = Number(amount);
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      return fail(400, "Payment amount must be greater than 0");
    }
    if (!["CASH", "CARD", "UPI", "OTHER"].includes(payment_method)) {
      return fail(400, "Invalid payment method");
    }

    session = await mongoose.startSession();
    session.startTransaction();
    // Queries in one transaction must run one at a time (no Promise.all)

    const company = await Company.findById(companyId).session(session).lean();
    if (!company) return fail(404, "Company not found");

    let sale = null;
    if (sale_id) {
      sale = await Sale.findOne({ _id: sale_id, company_id: companyId })
        .session(session)
        .lean();
      if (!sale) return fail(404, "Sale not found");
    }

    let customer = null;
    const targetCustomerId = sale?.customer_id || customer_id;
    if (targetCustomerId) {
      customer = await Customer.findOne({
        _id: targetCustomerId,
        company_id: companyId,
        is_active: true,
      })
        .session(session)
        .lean();
      if (!customer) return fail(404, "Customer not found");
    }

    // Full payment rules (rounded, so 100.30000000000001 equals 100.3)
    if (sale && r2(paymentAmount) < r2(sale.total_amount)) {
      if (company.payment_mode === "NON_CREDIT") {
        return fail(400, "Full payment is required for NON_CREDIT mode");
      }
      if (company.payment_mode === "CREDIT" && !sale.customer_id) {
        return fail(400, "Walk-in sale must be paid in full");
      }
    }

    const isCredit = !!customer && company.payment_mode === "CREDIT";

    // Other invoices of this customer, oldest first
    const otherSales = isCredit
      ? await Sale.find({
          company_id: companyId,
          customer_id: customer._id,
          ...(sale ? { _id: { $ne: sale._id } } : {}),
        })
          .select("_id total_amount")
          .sort({ invoice_date: 1, createdAt: 1, _id: 1 })
          .session(session)
          .lean()
      : [];

    const saleIds = [...(sale ? [sale._id] : []), ...otherSales.map((s) => s._id)];
    const allocationFilter = { company_id: companyId, sale_id: { $in: saleIds } };

    const paidRows = await PaymentAllocation.find(allocationFilter)
      .select("sale_id amount")
      .session(session)
      .lean();
    const returnRows = await CustomerReturnAllocation.find(allocationFilter)
      .select("sale_id amount")
      .session(session)
      .lean();

    const sumBySale = (rows) => {
      const map = new Map();
      for (const row of rows) {
        const key = String(row.sale_id);
        map.set(key, (map.get(key) || 0) + Number(row.amount || 0));
      }
      return map;
    };
    const paidMap = sumBySale(paidRows);
    const returnMap = sumBySale(returnRows);
    const paidOf = (s) => paidMap.get(String(s._id)) || 0;
    const returnedOf = (s) => returnMap.get(String(s._id)) || 0;
    const balanceOf = (s) =>
      Math.max(0, r2(Number(s.total_amount || 0) - paidOf(s) - returnedOf(s)));

    let openingRemaining = 0;
    if (isCredit) {
      const openingPayments = await CustomerLedger.find({
        company_id: companyId,
        customer_id: customer._id,
        type: "PAYMENT",
        sale_id: null,
        description: "Payment against opening balance",
      })
        .select("credit")
        .session(session)
        .lean();

      const openingPaid = openingPayments.reduce((t, e) => t + Number(e.credit || 0), 0);
      openingRemaining = Math.max(0, r2(Number(customer.opening_balance || 0) - openingPaid));
    }

    const previousOutstanding = isCredit
      ? r2(openingRemaining + otherSales.reduce((t, s) => t + balanceOf(s), 0))
      : 0;

    const currentRemaining = sale ? balanceOf(sale) : 0;
    if (sale && currentRemaining <= 0) {
      return fail(400, "This invoice has no pending balance.");
    }

    // Stop two payments for one customer from overlapping
    if (customer) {
      const update = await Customer.updateOne(
        {
          _id: customer._id,
          company_id: companyId,
          ...(customer.account_version == null
            ? { $or: [{ account_version: { $exists: false } }, { account_version: null }] }
            : { account_version: Number(customer.account_version) }),
        },
        { $inc: { account_version: 1 } },
        { session }
      );
      if (update.modifiedCount !== 1) {
        throw new Error("Customer account was updated by another transaction. Please try again.");
      }
    }

    // Allocation: current invoice, then oldest invoices, then opening balance
    let remaining = r2(paymentAmount);
    const plan = [];

    for (const s of [...(sale ? [sale] : []), ...otherSales]) {
      if (remaining <= 0) break;
      const part = Math.min(remaining, balanceOf(s));
      if (part <= 0) continue;
      plan.push({ sale: s, sale_id: s._id, amount: r2(part) });
      remaining = r2(remaining - part);
    }

    const openingBalancePayment = r2(Math.min(remaining, openingRemaining));
    remaining = r2(remaining - openingBalancePayment);

    const netOutstanding = isCredit ? r2(previousOutstanding + currentRemaining) : 0;

    if (isCredit && paymentAmount > netOutstanding + 0.009) {
      return fail(400, "Payment cannot exceed total outstanding amount after returns");
    }
    if (remaining > 0.009) {
      return fail(400, "Payment cannot exceed total outstanding amount");
    }

    const [payment] = await Payment.create(
      [{
        company_id: companyId,
        customer_id: customer?._id || null,
        amount: paymentAmount,
        payment_method,
        payment_date: payment_date || new Date().toISOString().slice(0, 10),
        reference_no: String(reference_no || "").trim(),
        remarks: String(remarks || "").trim(),
        received_by: req.user._id,
      }],
      { session }
    );

    let createdAllocations = [];

    if (plan.length) {
      createdAllocations = await PaymentAllocation.create(
        plan.map((p) => ({
          company_id: companyId,
          payment_id: payment._id,
          sale_id: p.sale_id,
          amount: p.amount,
        })),
        { session, ordered: true }
      );

      await Sale.bulkWrite(
        plan.map((p) => {
          const totalPaid = r2(paidOf(p.sale) + p.amount);
          const balance = Math.max(
            0,
            r2(Number(p.sale.total_amount || 0) - totalPaid - returnedOf(p.sale))
          );
          return {
            updateOne: {
              filter: { _id: p.sale_id, company_id: companyId },
              update: {
                $set: {
                  paid_amount: totalPaid,
                  balance_amount: balance,
                  status: balance <= 0.009 ? "PAID" : "PARTIAL",
                },
              },
            },
          };
        }),
        { session }
      );
    }

    if (isCredit) {
      const entry = (saleId, credit, description) => ({
        company_id: companyId,
        customer_id: customer._id,
        type: "PAYMENT",
        sale_id: saleId,
        payment_id: payment._id,
        debit: 0,
        credit,
        description,
        transaction_date: payment.payment_date,
      });

      const entries = plan.map((p) => entry(p.sale_id, p.amount, "Payment against invoice"));
      if (openingBalancePayment > 0) {
        entries.push(entry(null, openingBalancePayment, "Payment against opening balance"));
      }
      if (entries.length) await CustomerLedger.create(entries, { session, ordered: true });
    }

    const currentPart = sale
      ? plan.find((p) => String(p.sale_id) === String(sale._id))?.amount || 0
      : 0;
    const newPaid = sale ? r2(paidOf(sale) + currentPart) : 0;
    const newRemaining = sale
      ? Math.max(0, r2(Number(sale.total_amount || 0) - newPaid - returnedOf(sale)))
      : 0;
    const invoiceAmount = Number(sale?.total_amount || 0);

    await session.commitTransaction();

    return res.status(201).json({
      success: true,
      message: "Payment recorded successfully",
      data: {
        payment_id: payment._id,
        sale_id: sale?._id || null,
        invoice_no: sale?.invoice_no || null,
        customer_id: customer?._id || null,
        payment_amount: paymentAmount,
        current_invoice_paid: currentPart,
        previous_invoices_paid: r2(
          plan.reduce((t, p) => t + p.amount, 0) - currentPart
        ),
        opening_balance_paid: openingBalancePayment,
        invoice_amount: invoiceAmount,
        previous_outstanding: previousOutstanding,
        total_amount: r2(previousOutstanding + invoiceAmount),
        total_paid: paymentAmount,
        remaining_outstanding: Math.max(
          0,
          r2((isCredit ? netOutstanding : invoiceAmount) - paymentAmount)
        ),
        paid_amount: newPaid,
        remaining_amount: newRemaining,
        status: !sale
          ? "ALLOCATED"
          : newRemaining === 0 ? "PAID" : newPaid > 0 ? "PARTIAL" : "UNPAID",
        allocations: createdAllocations.map((a) => ({
          allocation_id: a._id,
          sale_id: a.sale_id,
          amount: a.amount,
        })),
      },
    });
  } catch (error) {
    console.error("Create payment error:", error);
    const conflict =
      error?.hasErrorLabel?.("TransientTransactionError") || error?.code === 112;

    return res.status(conflict ? 409 : 500).json({
      success: false,
      message: conflict
        ? "Payment could not be completed because another operation updated the account. Please verify the payment history before retrying."
        : "Failed to create payment",
      error: error.message,
    });
  } finally {
    if (session) {
      if (session.inTransaction()) await session.abortTransaction().catch(() => {});
      await session.endSession();
    }
  }
};

// ================= GET PAYMENTS =================

export const getPayments = async (req, res) => {
  try {
    const companyId = req.user.company_id;
    const { customer_id } = req.query;

    console.log("🔥 GET PAYMENTS HIT");
    console.log("🔥 COMPANY:", companyId);
    console.log("🔥 CUSTOMER FILTER:", customer_id || "ALL");

    // --------------------------------
    // PAYMENT FILTER
    // --------------------------------

    const paymentFilter = {
      company_id: companyId,
    };

    if (customer_id) {
      paymentFilter.customer_id = customer_id;
    }

    // --------------------------------
    // GET PAYMENTS
    // --------------------------------

const payments = await Payment.find(paymentFilter)
  .populate(
    "customer_id",
    "first_name last_name name company_name"
  )
  .sort({
    payment_date: -1,
    createdAt: -1,
  })
  .lean();

    console.log("🔥 PAYMENTS FOUND:", payments.length);

    // --------------------------------
    // PAYMENT IDS
    // --------------------------------

    const paymentIds = payments.map(
      (payment) => payment._id
    );

    // --------------------------------
    // GET ALLOCATIONS
    // --------------------------------

    const allocations = paymentIds.length
      ? await PaymentAllocation.find({
          company_id: companyId,
          payment_id: { $in: paymentIds },
        }).lean()
      : [];

    // --------------------------------
    // GET SALES
    // --------------------------------

    const saleIds = allocations
      .map((allocation) => allocation.sale_id)
      .filter(Boolean);

    const sales = saleIds.length
      ? await Sale.find({
          company_id: companyId,
          _id: { $in: saleIds },
        })
          .select("_id invoice_no")
          .lean()
      : [];

    // --------------------------------
    // SALE MAP
    // --------------------------------

    const saleMap = new Map(
      sales.map((sale) => [
        String(sale._id),
        sale,
      ])
    );

    // --------------------------------
    // GROUP ALLOCATIONS BY PAYMENT
    // --------------------------------

    const allocationMap = new Map();

    for (const allocation of allocations) {
      const paymentId = String(allocation.payment_id);
      const sale = saleMap.get(
        String(allocation.sale_id)
      );

      if (!allocationMap.has(paymentId)) {
        allocationMap.set(paymentId, []);
      }

      allocationMap.get(paymentId).push({
        allocation_id: allocation._id,
        sale_id: allocation.sale_id,
        invoice_no: sale?.invoice_no || "-",
        amount: Number(allocation.amount || 0),
      });
    }

    // --------------------------------
    // FINAL RESULT
    // --------------------------------

    const result = payments.map((payment) => {
      const paymentAllocations =
        allocationMap.get(String(payment._id)) || [];

      return {
        ...payment,

        allocations: paymentAllocations,

        invoice_ids: paymentAllocations.map(
          (allocation) =>
            String(allocation.sale_id)
        ),

        invoice_no:
          paymentAllocations[0]?.invoice_no || "-",
      };
    });

    return res.status(200).json({
      success: true,
      data: result,
    });

  } catch (error) {
    console.error("❌ Get payments error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch payments",
      error: error.message,
    });
  }
};