import mongoose from "mongoose";

import GroupAdminCompany from "../models/GroupAdminCompany.js";
import Sale from "../models/sale.model.js";
import SaleItem from "../models/sale_item.model.js";
import PaymentAllocation from "../models/payment_allocation.model.js";
import CustomerReturnAllocation from "../models/customer_return_allocation.model.js";
import Customer from "../models/customer.model.js";
import CustomerLedger from "../models/customer_ledger.model.js";
import Product from "../models/product.model.js";
import StockManagement from "../models/stock_management.model.js";
import Payment from "../models/payment.model.js";
import Company from "../models/company.model.js";
const normalizeUOM = (unit) =>
  String(unit ?? "").trim().toUpperCase() || "PCS";

export const getAssignedCompanies = async (req, res) => {
  try {
    const assignments = await GroupAdminCompany.find({
      group_admin_id: req.user._id,
      is_active: true,
    }).populate(
  "company_id",
  "name email mobile city area address pos_mode business_type payment_mode show_bags_units show_size receipt_size"
);

    const companies = assignments
      .filter((item) => item.company_id)
      .map((item) => item.company_id);

    return res.status(200).json({
      success: true,
      count: companies.length,
      data: companies,
    });
  } catch (error) {
    console.error("Get assigned companies error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch assigned companies",
    });
  }
};


export const getGroupAdminSales = async (req, res) => {
  try {
    const { company_id } = req.query;

    const assignments = await GroupAdminCompany.find({
      group_admin_id: req.user._id,
      is_active: true,
    }).select("company_id");

    const companyIds = assignments.map((item) => item.company_id);

    if (company_id) {
      if (!mongoose.Types.ObjectId.isValid(company_id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid company ID",
        });
      }

      const isAssigned = companyIds.some(
        (id) => String(id) === String(company_id)
      );

      if (!isAssigned) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to access this company",
        });
      }
    }

    const selectedCompanyIds = company_id
      ? [new mongoose.Types.ObjectId(company_id)]
      : companyIds;

    if (selectedCompanyIds.length === 0) {
      return res.status(200).json({
        success: true,
        count: 0,
        data: [],
      });
    }

    const filter = {
      company_id: { $in: selectedCompanyIds },
    };

    const sales = await Sale.find(filter)
      .populate("customer_id")
      .populate("created_by", "name email")
      .sort({ invoice_date: -1 })
      .lean();

    const saleIds = sales.map((sale) => sale._id);

    const [saleItems, payments, returns] = await Promise.all([
      SaleItem.find({
        company_id: { $in: selectedCompanyIds },
        sale_id: { $in: saleIds },
      })
       .populate("product_id", "product type size unit")
        .lean(),

      PaymentAllocation.find({
        company_id: { $in: selectedCompanyIds },
        sale_id: { $in: saleIds },
      }).lean(),

      CustomerReturnAllocation.find({
        company_id: { $in: selectedCompanyIds },
        sale_id: { $in: saleIds },
      }).lean(),
    ]);

 const itemsBySale = {};

saleItems.forEach((item) => {
  const id = String(item.sale_id);

  if (!itemsBySale[id]) {
    itemsBySale[id] = [];
  }

  const unit = normalizeUOM(
    String(item.unit ?? "").trim() ||
    item.product_id?.unit
  );

  itemsBySale[id].push({
    ...item,
    unit,
  });
});

    const paidBySale = {};
    payments.forEach((payment) => {
      const id = String(payment.sale_id);
      paidBySale[id] =
        (paidBySale[id] || 0) + Number(payment.amount || 0);
    });

    const returnedBySale = {};
    returns.forEach((item) => {
      const id = String(item.sale_id);
      returnedBySale[id] =
        (returnedBySale[id] || 0) + Number(item.amount || 0);
    });

    const data = sales.map((sale) => {
      const id = String(sale._id);
      const paidAmount = paidBySale[id] || 0;
      const returnedAmount = returnedBySale[id] || 0;

      const remainingAmount = Math.max(
        0,
        Number(sale.total_amount || 0) -
          paidAmount -
          returnedAmount
      );

      let status = "UNPAID";
      if (remainingAmount === 0) status = "PAID";
      else if (paidAmount > 0 || returnedAmount > 0) {
        status = "PARTIAL";
      }

      return {
        ...sale,
        paid_amount: paidAmount,
        returned_amount: returnedAmount,
        remaining_amount: remainingAmount,
        status,
        items: itemsBySale[id] || [],
      };
    });

    return res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    console.error("Group admin sales error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch sales",
    });
  }
};



export const getGroupAdminCustomers = async (req, res) => {
  try {
    const { company_id } = req.query;

    // Get only companies assigned to this GROUP_ADMIN.
    const assignments = await GroupAdminCompany.find({
      group_admin_id: req.user._id,
      is_active: true,
    }).select("company_id");

    const companyIds = assignments.map((item) => item.company_id);

    // Validate an individually selected company.
    if (company_id) {
      if (!mongoose.Types.ObjectId.isValid(company_id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid company ID",
        });
      }

      const isAssigned = companyIds.some(
        (id) => String(id) === String(company_id)
      );

      if (!isAssigned) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to access this company",
        });
      }
    }

    const selectedCompanyIds = company_id
      ? [new mongoose.Types.ObjectId(company_id)]
      : companyIds;

    if (!selectedCompanyIds.length) {
      return res.status(200).json({
        success: true,
        count: 0,
        data: [],
      });
    }

    // Fetch customers from assigned companies only.
    const customers = await Customer.find({
      company_id: { $in: selectedCompanyIds },
    })
      .sort({ createdAt: -1 })
      .lean();

    if (!customers.length) {
      return res.status(200).json({
        success: true,
        count: 0,
        data: [],
      });
    }

    const customerIds = customers.map((c) => c._id);

    // Fetch all customer sales.
    const sales = await Sale.find({
      company_id: { $in: selectedCompanyIds },
      customer_id: { $in: customerIds },
    }).lean();

    const saleIds = sales.map((s) => s._id);

    // Fetch payments, opening balance payments and returns.
    const [allocations, openingLedgers, returnAllocations] =
      await Promise.all([
        saleIds.length
          ? PaymentAllocation.find({
              company_id: { $in: selectedCompanyIds },
              sale_id: { $in: saleIds },
            }).lean()
          : [],

        CustomerLedger.find({
          company_id: { $in: selectedCompanyIds },
          customer_id: { $in: customerIds },
          type: "PAYMENT",
          sale_id: null,
        }).lean(),

        saleIds.length
          ? CustomerReturnAllocation.find({
              company_id: { $in: selectedCompanyIds },
              sale_id: { $in: saleIds },
            }).lean()
          : [],
      ]);

    // Payments against individual invoices.
    const paidBySale = new Map();

    for (const allocation of allocations) {
      const id = String(allocation.sale_id);

      paidBySale.set(
        id,
        (paidBySale.get(id) || 0) +
          Number(allocation.amount || 0)
      );
    }

    // Total sales and invoice payments by customer.
    const salesByCustomer = new Map();
    const paymentsByCustomer = new Map();

    for (const sale of sales) {
      const customerId = String(sale.customer_id);
      const saleId = String(sale._id);

      salesByCustomer.set(
        customerId,
        (salesByCustomer.get(customerId) || 0) +
          Number(sale.total_amount || 0)
      );

      paymentsByCustomer.set(
        customerId,
        (paymentsByCustomer.get(customerId) || 0) +
          Number(paidBySale.get(saleId) || 0)
      );
    }

    // Opening balance payments.
    const openingPaymentsByCustomer = new Map();

    for (const ledger of openingLedgers) {
      const id = String(ledger.customer_id);

      openingPaymentsByCustomer.set(
        id,
        (openingPaymentsByCustomer.get(id) || 0) +
          Number(ledger.credit || 0)
      );
    }

    // Returns against invoices.
    const returnedBySale = new Map();

    for (const allocation of returnAllocations) {
      const id = String(allocation.sale_id);

      returnedBySale.set(
        id,
        (returnedBySale.get(id) || 0) +
          Number(allocation.amount || 0)
      );
    }

    const returnsByCustomer = new Map();

    for (const sale of sales) {
      const customerId = String(sale.customer_id);
      const returned =
        returnedBySale.get(String(sale._id)) || 0;

      returnsByCustomer.set(
        customerId,
        (returnsByCustomer.get(customerId) || 0) +
          returned
      );
    }

    // Build response using the existing customer balance formula.
    const data = customers.map((customer) => {
      const id = String(customer._id);

      const openingBalance = Number(
        customer.opening_balance || 0
      );

      const totalSales =
        salesByCustomer.get(id) || 0;

      const invoicePayments =
        paymentsByCustomer.get(id) || 0;

      const openingPayments =
        openingPaymentsByCustomer.get(id) || 0;

      const totalReturns =
        returnsByCustomer.get(id) || 0;

      const remainingOpeningBalance = Math.max(
        openingBalance - openingPayments,
        0
      );

      const remainingInvoiceBalance = Math.max(
        totalSales - invoicePayments,
        0
      );

      const outstanding = Number(
        (
          remainingOpeningBalance +
          Math.max(
            0,
            totalSales - invoicePayments - totalReturns
          )
        ).toFixed(2)
      );

      return {
        ...customer,
        outstanding,
        total_sales: Number(totalSales.toFixed(2)),
        invoice_payments: Number(invoicePayments.toFixed(2)),
        opening_balance_paid: Number(
          openingPayments.toFixed(2)
        ),
        remaining_opening_balance: Number(
          remainingOpeningBalance.toFixed(2)
        ),
        remaining_invoice_balance: Number(
          remainingInvoiceBalance.toFixed(2)
        ),
        pending_amount: outstanding,
      };
    });

    return res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    console.error("Group admin customers error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch customers",
      error: error.message,
    });
  }
};


export const getGroupAdminInventory = async (req, res) => {
  try {
    const { company_id } = req.query;

    // Get only companies assigned to this GROUP_ADMIN.
    const assignments = await GroupAdminCompany.find({
      group_admin_id: req.user._id,
      is_active: true,
    })
      .populate("company_id", "name")
      .lean();

    const assignedCompanies = assignments
      .filter((item) => item.company_id)
      .map((item) => item.company_id);

    const companyMap = new Map(
      assignedCompanies.map((company) => [
        String(company._id),
        company.name,
      ])
    );

    const companyIds = assignedCompanies.map(
      (company) => company._id
    );

    // Validate selected company.
    if (company_id) {
      if (!mongoose.Types.ObjectId.isValid(company_id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid company ID",
        });
      }

      if (!companyMap.has(String(company_id))) {
        return res.status(403).json({
          success: false,
          message: "You are not authorized to access this company",
        });
      }
    }

    const selectedCompanyIds = company_id
      ? [new mongoose.Types.ObjectId(company_id)]
      : companyIds;

    if (!selectedCompanyIds.length) {
      return res.status(200).json({
        success: true,
        count: 0,
        data: [],
      });
    }

    // Fetch products from assigned companies only.
    const products = await Product.find({
      company_id: { $in: selectedCompanyIds },
    })
      .sort({ createdAt: -1 })
      .lean();

    const productIds = products.map((product) => product._id);

    // Read existing stock records. Do not create missing records.
    const stocks = productIds.length
      ? await StockManagement.find({
          company_id: { $in: selectedCompanyIds },
          product_id: { $in: productIds },
        }).lean()
      : [];

    const stockMap = new Map(
      stocks.map((stock) => [
        `${String(stock.company_id)}_${String(stock.product_id)}`,
        stock,
      ])
    );

    const data = products.map((product) => {
      const companyId = String(product.company_id);

      const stock = stockMap.get(
        `${companyId}_${String(product._id)}`
      ) || {};

      const stockIn = Number(stock.in || 0);
      const stockOut = Number(stock.out || 0);

      const totalStock = Number(
        stock.total_stock ?? stockIn - stockOut
      );

return {
  ...product,

  id: product._id,
  name: product.product || "",
  product: product.product || "",

  unit: normalizeUOM(product.unit),

  opening_stock: Number(product.opening_stock ?? 0),
        purchasePrice: Number(product.purchase_price || 0),
        salePrice: Number(product.mrp || 0),

        stock_in: stockIn,
        stock_out: stockOut,
        total_stock: totalStock,
        stock: totalStock,

        barcodeQty: Number(product.barcode_qty || 1),
        is_active: product.is_active !== false,

        company_id: {
          _id: product.company_id,
          name: companyMap.get(companyId) || "Unknown company",
        },

        company_name:
          companyMap.get(companyId) || "Unknown company",
      };
    });

    return res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    console.error("Group admin inventory error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch inventory",
      error: error.message,
    });
  }
};


// ================= GROUP ADMIN PAYMENTS =================

export const getGroupAdminPayments = async (req, res) => {
  try {
    const { company_id } = req.query;

    // Get active assigned companies
    const assignments = await GroupAdminCompany.find({
      group_admin_id: req.user._id,
      is_active: true,
    })
      .select("company_id")
      .lean();

    const assignedCompanyIds = assignments.map((item) =>
      String(item.company_id)
    );

    if (!assignedCompanyIds.length) {
      return res.status(200).json({
        success: true,
        data: [],
      });
    }

    // Validate company filter
    if (
      company_id &&
      !assignedCompanyIds.includes(String(company_id))
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not assigned to this company",
      });
    }

    const companyIds = company_id
      ? [company_id]
      : assignedCompanyIds;

    // Get company names
    const companies = await Company.find({
      _id: { $in: companyIds },
    })
      .select("name company_name")
      .lean();

    const companyMap = new Map(
      companies.map((company) => [
        String(company._id),
        company.name || company.company_name || "Unknown Company",
      ])
    );

    // Get payments
    const payments = await Payment.find({
      company_id: { $in: companyIds },
    })
      .populate(
        "customer_id",
        "first_name last_name name company_name"
      )
      .sort({
        payment_date: -1,
        createdAt: -1,
      })
      .lean();

    const paymentIds = payments.map((payment) => payment._id);

    // Get payment allocations
    const allocations = paymentIds.length
      ? await PaymentAllocation.find({
          company_id: { $in: companyIds },
          payment_id: { $in: paymentIds },
        }).lean()
      : [];

    // Get related sales
    const saleIds = allocations
      .map((allocation) => allocation.sale_id)
      .filter(Boolean);

    const sales = saleIds.length
      ? await Sale.find({
          company_id: { $in: companyIds },
          _id: { $in: saleIds },
        })
          .select("_id invoice_no")
          .lean()
      : [];

    const saleMap = new Map(
      sales.map((sale) => [
        String(sale._id),
        sale,
      ])
    );

    // Group allocations by payment
    const allocationMap = new Map();

    for (const allocation of allocations) {
      const paymentId = String(allocation.payment_id);
      const sale = saleMap.get(String(allocation.sale_id));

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

    // Final response
    const result = payments.map((payment) => {
      const paymentAllocations =
        allocationMap.get(String(payment._id)) || [];

      const paymentCompanyId = String(payment.company_id);

      return {
        ...payment,

        company_id: paymentCompanyId,
        company_name:
          companyMap.get(paymentCompanyId) || "Unknown Company",

        allocations: paymentAllocations,

        invoice_ids: paymentAllocations.map((allocation) =>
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
    console.error("Group Admin payments error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch group payments",
      error: error.message,
    });
  }
};