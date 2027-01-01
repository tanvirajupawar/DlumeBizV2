import {
  QUANTITY_MODE,
  getProductUOM,
  getQuantityMode,
} from "../utils/quantityUtils";
export const buildReceipt = ({
  company,
  user,
  customer,
  sale,
  saleDate,
  cartItems,
  paymentMode, // "Cash" | "UPI" | "Card" | "Credit"
  transportationDetails,
  subtotal,
  discountValue,
  tax,
  invoiceAmount,
  previousOutstanding,
  totalPayable,
  amountPaid,
}) => {
  const receipt = {
    companyName: company?.name || "D'LumeBiz",
    companyAddress: [
      company?.address,
      company?.area,
      company?.city,
      company?.state,
      company?.country,
      company?.pincode,
    ]
      .filter(Boolean)
      .join(", "),
    companyPhone: company?.mobile || "",
    companyEmail: company?.email || user?.email || "",

    // Company-specific UPI configuration
    upiEnabled: company?.upi?.enabled === true,
    upiId: company?.upi?.upi_id?.trim() || "",
    upiPayeeName: company?.upi?.payee_name?.trim() || "",

    invoiceNo: sale?.invoice_no || sale?.invoiceNo || "",
    invoiceDate: new Date().toISOString(),

    customerName:
      customer?.company_name ||
      customer?.name ||
      customer?.customer_name || // vendors use this
      [customer?.first_name, customer?.last_name].filter(Boolean).join(" ") ||
      "Walk-in",
    customerNumber:
      customer?.contact_no_1 ||
      customer?.mobile ||
      customer?.phone ||
      customer?.mobile_number ||
      "",

    paymentMode,
    transportationDetails: transportationDetails || "",

    subtotal: Number(subtotal) || 0,

    // Discount fields for native receipt printer
    discountValue: Number(discountValue) || 0,
    discount: Number(discountValue) || 0,
    totalDiscount: Number(discountValue) || 0,

    totalTax: Number(tax) || 0,
    finalPaymentAmount: Number(invoiceAmount) || 0,
    amountReceived: Number(amountPaid) || 0,

    // account values
    invoiceAmount,
    previousOutstanding,
    totalAmount: totalPayable,
    totalPaid: amountPaid,
    remainingOutstanding: Math.max(0, totalPayable - amountPaid),
    receipt_size: company?.receipt_size || "58mm",

    // Company receipt column settings
    show_size: company?.showSize !== false && company?.show_size !== false,
    show_bags_units:
      company?.showBagsUnits !== false &&
      company?.show_bags_units !== false,

    isGSTUser: false,
    isIntraState: true,

    items: cartItems.map((item) => {
const baseUOM = getProductUOM(item);

const isCalculatorItem =
  !!item.isCalculatorItem ||
  company?.pos_mode === "CALCULATOR";

const showBU =
  company?.showBagsUnits !== false &&
  company?.show_bags_units !== false;

const quantityMode = getQuantityMode(item, showBU);

const useBagsUnits =
  !isCalculatorItem &&
  quantityMode === QUANTITY_MODE.BAGS_UNITS;

const isMeasuredProduct =
  !isCalculatorItem &&
  quantityMode === QUANTITY_MODE.MEASUREMENT;

      const productName = item.isCalculatorItem
        ? item.product || item.name || ""
        : item.product ||
          item.product_name ||
          item.item_name ||
          item.productName ||
          item.title ||
          item.name ||
          "";

      const productType =
        item.type || item.product_type || item.productType || "";

      const size =
        item.size ??
        item.product_size ??
        item.size_name ??
        item.variant_size ??
        "";

      return {
        // Product name and type
        name: productType ? `${productName} ${productType}` : productName,
        product_name: productName,
        type: productType,
        product_type: productType,

isCalculatorItem,

// Unit of measurement
unit: baseUOM,
isMeasuredProduct,
quantityMode: isCalculatorItem
  ? "CALCULATOR"
  : quantityMode,

// Quantity and pricing
qty: Number(item.qty) || 0,
price: Number(item.price) || 0,
rate: Number(item.price) || 0,

// Before discount: the printer subtracts discount_amount
amount: Number(
  (
    (Number(item.qty) || 0) *
    (Number(item.price) || 0)
  ).toFixed(2)
),

        // Item-wise discount (in ₹ for the whole line)
        discount_amount: Number(item.discount_amount) || 0,

        size,
        product_size: size,
// B*U: bags and units per bag
bags: useBagsUnits
  ? Number(item.bags ?? item.bag_qty ?? 0) || 0
  : 0,

units_per_bag: useBagsUnits
  ? Number(item.units_per_bag ?? item.unitsPerBag ?? 0) || 0
  : 0,

        description: item.description || "",
        desc: item.description || "",
        discount: 0,
        gstRate: 0,
        hsn: item.hsn || "",
      };
    }),
  };

  return receipt;
};