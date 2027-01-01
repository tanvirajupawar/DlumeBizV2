import React, { useState, useRef, useMemo, useEffect, useCallback } from "react";
import { useAuth } from "../../context/AuthContext";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
    Pressable,
  SectionList,
  StyleSheet,
  ActivityIndicator,
  Modal,
  Alert,
  TextInput,
  Share,
  Animated,
} from "react-native";

import { SafeAreaView } from "react-native-safe-area-context";
import API from "../../api/axios";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import CustomerPaymentModal from "../../components/CustomerPaymentModal";
import { buildReceiptHtml } from "../../services/receiptPdf";
import { getLineDiscount } from "../../utils/itemDiscount";
import {
  normalizeUOM,
  isMeasurementUnit,
  convertQuantity,
  getMeasurementOptions,
} from "../../utils/quantityUtils";
import * as Clipboard from "expo-clipboard";

import {
  COLORS as colors,
  RADIUS as radii,
  SPACING as spacing,
} from "../../components/Colors";
import Header from "../../components/Header";
import { NativeModules } from "react-native";
import {
  printReceipt,
  printDailySalesSummary,
  getReceiptPrinterType,
} from "../../services/printer";

import { getCached, setCached, getCachedSync } from "../../utils/cache";

let AsyncStorage = null;
try {
  AsyncStorage = require("@react-native-async-storage/async-storage").default;
} catch (e) {
  AsyncStorage = null;
}

const getToken = async () => {
  if (!AsyncStorage) return null;
  try {
    return await AsyncStorage.getItem("access_token");
  } catch (e) {
    return null;
  }
};

const STATUS_COLORS = {
  Paid: "#16A34A",
  Partial: "#D97706",
  Unpaid: "#DC2626",
  Confirmed: "#D97706",
  Closed: "#16A34A",
  Cancelled: "#DC2626",
};

const { SunmiPrinter } = NativeModules;

// ── Date helpers ───────────────────────────────────────────────────────

// Local YYYY-MM-DD key — deliberately NOT toISOString(), so a sale logged
// late at night in the user's local timezone doesn't get bucketed into
// the wrong day.
const dateKey = (d) => {
  if (!d) return "";
  const dt = d instanceof Date ? d : new Date(d);
  if (isNaN(dt)) return "";
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

const formatDateLong = (d) => {
  if (!d) return "-";
  const dt = d instanceof Date ? d : new Date(d);
  if (isNaN(dt)) return "-";
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${dt.getDate()} ${months[dt.getMonth()]} ${dt.getFullYear()}`;
};

// Builds a Sun-first month grid (nulls = leading blank cells) for the
// lightweight date picker below — no new date-picker dependency needed.
const getCalendarCells = (monthDate) => {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < startWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  return cells;
};

const money = (n) => Number(n || 0).toFixed(2);

const formatQty = (value) =>
  Number((Number(value) || 0).toFixed(6)).toString();

const formatItemQty = (item, showBU = true) => {
  const qty = Number(item.qty) || 0;
  const unit = normalizeUOM(item.unit);

  if (item.isCalculatorItem) {
    return formatQty(qty);
  }

  if (isMeasurementUnit(unit)) {
    const smallerUnits = {
      KG: "G",
      L: "ML",
      M: "CM",
    };

    const smallerUnit = smallerUnits[unit];

    if (qty > 0 && qty < 1 && smallerUnit) {
      return `${formatQty(
        convertQuantity(qty, unit, smallerUnit)
      )} ${smallerUnit}`;
    }

    return `${formatQty(qty)} ${unit}`;
  }

  return showBU
    ? formatQty(qty)
    : `${formatQty(qty)} ${unit}`;
};

const formatItemRate = (item, showBU = true) => {
  const unit = normalizeUOM(item.unit);

  if (item.isCalculatorItem) {
    return `₹${moneyCompact(item.rate)}`;
  }

  return isMeasurementUnit(unit) || !showBU
    ? `₹${moneyCompact(item.rate)} / ${unit}`
    : `₹${moneyCompact(item.rate)}`;
};

const moneyCompact = (n) => {
  const value = Number(n || 0);
  return Number.isFinite(value)
    ? value.toLocaleString("en-IN", {
        maximumFractionDigits: 2,
      })
    : "0";
};

const formatDate = (isoDate) => {
  if (!isoDate) return "-";
  const d = new Date(isoDate);
  if (isNaN(d)) return "-";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

// Section header for the orders list shows the order's actual date
// (DD/MM/YYYY, same as formatDate). Falls back to "No Date" when the order
// has no usable date.
const dateGroupFor = (isoDate) => {
  const formatted = formatDate(isoDate);
  return formatted === "-" ? "No Date" : formatted;
};

const mapInvoice = (inv, returnsBySalesId) => {
  const customer = inv.customer_id || inv.client_id || {};
  const invId = inv._id;

  const totalReturn = returnsBySalesId[invId] || 0;
  const totalAmount = Number(inv.total_amount || 0);
  const paidAmount = Number(inv.paid_amount || 0);
  const pendingAmount = Math.max(totalAmount - paidAmount - totalReturn, 0);

  let status;
  if (pendingAmount <= 0 && totalAmount > 0) {
    status = "Paid";
  } else if (paidAmount > 0 || totalReturn > 0) {
    status = "Partial";
  } else {
    status = "Unpaid";
  }
  if (totalReturn > 0 && status === "Unpaid") {
    status = "Partial";
  }

  const invoiceDate = inv.invoice_date || inv.order_date || "";

  const customerName =
    customer.first_name || customer.last_name
      ? `${customer.first_name || ""} ${customer.last_name || ""}`.trim()
      : inv.customer_name || "Walk-in";

  const companyName = customer.company_name || "Walk-in";

 const items = (inv.items || []).map((d, idx) => {
    const prod = d.product_id || {};
    const rate = Number(d.price || d.rate || 0);
const unit = normalizeUOM(
  String(d.unit ?? "").trim() || prod.unit
);

const isMeasuredProduct = isMeasurementUnit(unit);

const bags = isMeasuredProduct
  ? 0
  : Number(d.bags || 0);

const units = isMeasuredProduct
  ? 0
  : Number(d.units_per_bag ?? d.units ?? 0);

let qty;

if (isMeasuredProduct) {
  qty = Number(d.qty || 0);
} else if (bags > 0 && units > 0) {
  qty = bags * units;
} else if (units > 0) {
  qty = units;
} else if (bags > 0) {
  qty = bags;
} else {
  qty = Number(d.qty || 0);
}

    const amount =
      Number(d.amount || d.total) > 0 ? Number(d.amount || d.total) : qty * rate;

    const discountType = d.discount_type || "amount";
    const discountValue = Number(d.discount_value ?? d.discount_amount ?? 0);
    // Use the saved discount; if missing, calculate it the same way POS does
    const discountAmount =
      Number(d.discount_amount) > 0
        ? Number(d.discount_amount)
        : getLineDiscount({
            ...d,
            qty,
            price: rate,
            discount_type: discountType,
            discount_value: discountValue,
          }) || 0;

const isCalculatorItem =
  !d.product_id &&
  !prod._id &&
  (
    String(inv.sale_mode || "").toUpperCase() === "CALCULATOR" ||
    (
      typeof d.product_name === "string" &&
      d.product_name.startsWith("Item (")
    )
  );

    return {
      id: d._id || prod._id || `${invId}-${Math.random()}`,
      product_id: prod._id || d.product_id || "",

      isCalculatorItem,

name: isCalculatorItem
  ? `Item ${idx + 1}`
  : prod.product ||
    prod.name ||
    d.product_name ||
    d.item_name ||
    "—",

      product_name: isCalculatorItem
        ? ""
        : prod.product ||
          prod.name ||
          d.product_name ||
          d.item_name ||
          "",


type: isCalculatorItem
  ? ""
  : (
      prod.type ||
      prod.product_type ||
      prod.productType ||
      prod.item_type ||
      d.type ||
      d.product_type ||
      d.productType ||
      d.item_type ||
      ""
    ),

size: isCalculatorItem
  ? ""
  : (
      prod.size ||
      prod.product_size ||
      prod.productSize ||
      prod.size_name ||
      prod.variant_size ||
      d.size ||
      d.Size ||
      d.product_size ||
      d.productSize ||
      d.size_name ||
      d.variant_size ||
      ""
    ),

      hsn: d.hsn || prod.hsn || "",

      description:
        d.description ||
        d.desc ||
        prod.description ||
        prod.desc ||
        "",

 
unit,
bags,
units,
qty,
rate,
amount,
      discount_type: discountType,
      discount_value: discountValue,
      discount_amount: discountAmount,
    };
  });

  

  const subTotal = items.reduce((s, it) => s + it.amount, 0);
  const grandTotal = totalAmount > 0 ? totalAmount : subTotal;
const discount = Number(inv.discount_amount ?? inv.discount ?? 0);
  const tax = Number(inv.tax_amount || inv.tax || 0);
  const previousOutstanding = Number(
  inv.previous_outstanding ?? inv.previousOutstanding ?? 0
);

  return {
    id: invId,
    invoiceNo: inv.invoice_no || "—",
        branchId: String(inv.company_id?._id || inv.company_id || ""),
    branchName: inv.branchName || "",
    orderCompany: inv.orderCompany,
    customer_id:
      customer._id ||
      inv.customer_id?._id ||
      inv.customer_id ||
      inv.client_id ||
      "",
customer: customerName,

customerNumber:
  (typeof customer === "object" && customer
    ? (
        customer.contact_no_1 ||
        customer.mobile ||
        customer.phone ||
        customer.mobile_number ||
        customer.customer_number ||
        customer.customerNumber
      )
    : "") ||
  inv.customer_mobile ||
  inv.customer_number ||
  inv.customer?.contact_no_1 ||
  inv.customer?.mobile ||
  inv.customer?.phone ||
  "",


companyName,
total: grandTotal,
    status,
    paymentStatus: status === "Paid" ? "Paid" : "Unpaid",
    paymentMode: inv.payment_method || inv.paymentMode || "",
    fulfillmentStatus: "Fulfilled",
date: invoiceDate,
sortDate: inv.createdAt || inv.created_at || invoiceDate,
dateGroup: dateGroupFor(invoiceDate),

transportationDetails:
  inv.transportation_details ||
  inv.transportationDetails ||
  "",

items,
subTotal,
discount,
tax,
grandTotal,
    previousOutstanding,
    paidAmount,
    pendingAmount,
    returnAmount: totalReturn,



customerInfo: {
  _id: customer._id || "",
  company_name: companyName,
  gstin: customer.gstin || "",
phone:
  (typeof customer === "object" && customer
    ? (
        customer.contact_no_1 ||
        customer.mobile ||
        customer.phone ||
        customer.mobile_number ||
        customer.customer_number ||
        customer.customerNumber
      )
    : "") ||
  inv.customer_mobile ||
  inv.customer_number ||
  inv.customer?.contact_no_1 ||
  inv.customer?.mobile ||
  inv.customer?.phone ||
  "",
  email: customer.email || "",
  address_line1: customer.address_line1 || customer.address || "",
  city: customer.city || "",
  state: customer.state || "",
  pincode: customer.pincode || "",
},

  };
};

const mapPayment = (col) => ({
  id: col._id,
  receiptNo: col.receipt_no || "-",
  invoiceNo: col.invoice_no || (col.invoice_ids && col.invoice_ids[0]) || "-",
  invoiceIds: col.invoice_ids || [],
  allocations: col.allocations || [],
  date: col.date || col.payment_date || col.createdOn || "",
  method: col.payment_method || "-",
  remarks:
    col.remarks ||
    col.remark ||
    col.note ||
    col.payment_remarks ||
    "",
  amount: Number(col.amount || 0),
});


const mapReturnRecord = (ret) => {
  const customer =
    ret.customer_id && typeof ret.customer_id === "object"
      ? ret.customer_id
      : {};

  const returnDate =
    ret.return_date || ret.createdAt || ret.date || "";

  const details = (ret.items || []).map((item, idx) => ({
    id: item._id || `${ret._id}-${idx}`,
    product_id:
      (item.product_id && item.product_id._id) ||
      item.product_id ||
      "",
name: item.product_name || item.description || "Item",
unit: normalizeUOM(item.unit),
isCalculatorItem: !item.product_id,
qty: Number(item.qty || 0),
rate: Number(item.price || 0),
amount: Number(item.amount || 0),
  }));

return {
  id: `return-${ret._id}`,
    branchId: String(ret.company_id?._id || ret.company_id || ""),
  branchName: ret.branchName || "",
  orderCompany: ret.orderCompany,
  type: "return",

  customer_id:
    (ret.customer_id && typeof ret.customer_id === "object"
      ? ret.customer_id._id
      : ret.customer_id) ||
    (ret.client_id && typeof ret.client_id === "object"
      ? ret.client_id._id
      : ret.client_id) ||
    "",

  customerNumber:
    customer.contact_no_1 ||
    customer.mobile ||
    customer.phone ||
    ret.customer_mobile ||
    ret.customer_number ||
    "",

  returnNo: ret.return_no || "-",
    invoiceNo: ret.return_no || "-",
    salesId:
      (ret.sales_id && ret.sales_id._id) ||
      ret.sales_id ||
      "",
    date: returnDate,
    total: Number(ret.total_amount || 0),
    customer:
      customer.name ||
      customer.customer_name ||
      ret.customer_name ||
      "Customer",
    companyName: "",
    status: "RETURN",
    reason: ret.description || ret.reason || "",
    details,
  };
};


const returnBelongsToOrder = (ret, order) => {
  if (!order) return false;
  return ret.salesId === order.id;
};

const paymentBelongsToOrder = (payment, order) => {
  if (!order) return false;
  if (payment.invoiceIds && payment.invoiceIds.includes(order.id)) return true;
  if (payment.invoiceNo && order.invoiceNo && payment.invoiceNo === order.invoiceNo)
    return true;
  return false;
};

// Builds the same `receipt` shape CheckoutScreen/POSPaymentSuccessScreen
// hand to `printReceipt`, but sourced from an already-placed order instead
// of a fresh cart — so reprinting an old invoice uses the exact same
// printer service and layout as the original receipt.
const buildReceiptFromOrder = (order, company, user) => ({

customerName:
  order.companyName && order.companyName !== "Walk-in"
    ? order.companyName
    : order.customer,

customerNumber:
  order.customerNumber ||
  order.customerInfo?.phone ||
  order.customerInfo?.mobile ||
  "",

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

    companyName:
  company?.name ||
  company?.company_name ||
  company?.business_name ||
  "",

transportationDetails: order.transportationDetails || "",

  companyPhone: company?.mobile || "",
  companyEmail: company?.email || user?.email || "",

  invoiceNo: order.invoiceNo,
  invoiceOnly: true,
  invoiceDate: order.date || new Date().toISOString(),

  customerName:
    order.companyName && order.companyName !== "Walk-in"
      ? order.companyName
      : order.customer,

  paymentMode: order.paymentMode || order.paymentStatus || "",
subtotal: Number(order.subTotal) || 0,

discountValue: Number(order.discount) || 0,
discount: Number(order.discount) || 0,
totalDiscount: Number(order.discount) || 0,

totalTax: Number(order.tax) || 0,
grandTotal: Number(order.grandTotal) || 0,

amountReceived: order.paidAmount,

receipt_size: company?.receipt_size || "58mm",

show_size:
  company?.showSize ??
  company?.show_size ??
  true,

show_bags_units:
  company?.showBagsUnits ??
  company?.show_bags_units ??
  true,

isGSTUser: false,
isIntraState: true,

  items: order.items.map((it) => ({
    // Keep calculator/normal distinction for Sunmi + Bluetooth
    isCalculatorItem: !!it.isCalculatorItem,

    // Calculator item keeps its existing display.
    // Normal product uses the actual product name.
    name: it.isCalculatorItem
      ? it.name
      : (
          it.product_name ||
          it.name ||
          it.product ||
          "Item"
        ),

    // Preserve actual product name separately
    product_name:
      it.product_name ||
      it.name ||
      it.product ||
      "",

// Item details needed by ReceiptFormatter.java
type: it.type || it.product_type || it.productType || it.item_type || "",
size: it.size || it.product_size || it.productSize || it.size_name || it.variant_size || "",
bags: Number(it.bags || it.bag_qty || 0),
units_per_bag: Number(it.units_per_bag || it.unitsPerBag || it.units || 0),

unit: normalizeUOM(it.unit),
qty: it.qty,
price: it.rate,
rate: it.rate,
amount: it.amount,

    description: it.description || "",
    desc: it.description || "",

    discount: 0,
    discount_amount: Number(it.discount_amount) || 0,
    gstRate: 0,
    hsn: it.hsn || "",
  })),
});

const OrderListRow = React.memo(function OrderListRow({ order, isActive, onPress, numberLabel = "Invoice No" }) {
  const statusColor = STATUS_COLORS[order.status] || colors.textMuted;
  return (
    <TouchableOpacity
      style={[styles.listRow, isActive && styles.listRowActive]}
      activeOpacity={0.7}
      onPress={onPress}
    >
    <View style={styles.listRowTopLine}>
  <View style={{ flex: 1, paddingRight: 10 }}>
    <Text style={styles.listRowId} numberOfLines={1}>
      {order.customer || "Walk-in"}
    </Text>

    {order.companyName && order.companyName !== "Walk-in" && (
      <Text style={styles.listRowCompany} numberOfLines={1}>
        {order.companyName}
      </Text>
    )}
  </View>

  <Text style={styles.listRowAmount}>
    {"\u20B9"}{money(order.total)}
  </Text>
</View>
      <View style={styles.listRowBottomLine}>
       <Text style={styles.listRowCustomer} numberOfLines={1}>
  {order.type === "return"
    ? `Return No: ${order.returnNo || order.invoiceNo}`
     : `${numberLabel}: ${order.invoiceNo}`}
</Text>
      </View>
      <View
        style={[
          styles.statusChip,
          { backgroundColor: `${statusColor}1A`, borderColor: `${statusColor}40` },
        ]}
      >
        <View style={[styles.statusChipDot, { backgroundColor: statusColor }]} />
        <Text style={[styles.statusChipText, { color: statusColor }]}>{order.type === "return" ? "RETURN" : order.status}</Text>
      </View>
    </TouchableOpacity>
  );
});

// ─── More-menu modal ──────────────────────────────────────────────────────


function MoreMenuModal({
  visible,
    noun = "Invoice",
  onClose,
  onRefund,
  onDelete,
    onEdit,
  onPay,
  onAccount,
payDisabled = false,
deleteDisabled = false,
hideRefund = false,
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {/* Tapping the dark area closes the modal */}
      <TouchableOpacity
        style={styles.moreMenuOverlay}
        activeOpacity={1}
        onPress={onClose}
      >
        {/* Tapping inside the menu must NOT close it */}
        <TouchableOpacity
          style={styles.moreMenuSheet}
          activeOpacity={1}
          onPress={() => {}}
        >
          <View style={styles.moreMenuHandle} />

          {/* {!hideRefund && (
            <TouchableOpacity
              style={styles.moreMenuItem}
              onPress={() => {
                onClose();
                onRefund?.();
              }}
            >
              <View style={styles.moreMenuIconWrap}>
                <MaterialCommunityIcons
                  name="cash-refund"
                  size={22}
                  color={colors.textPrimary}
                />
              </View>
              <Text style={styles.moreMenuItemText}>Refund</Text>
            </TouchableOpacity>
          )} */}


          <TouchableOpacity
  style={styles.moreMenuItem}
  onPress={() => {
    onClose();
    onEdit?.();
  }}
>
  <View
    style={[
      styles.moreMenuIconWrap,
      { backgroundColor: "#FEF3C7" },
    ]}
  >
    <MaterialCommunityIcons
      name="pencil-outline"
      size={22}
      color="#D97706"
    />
  </View>

  <Text style={styles.moreMenuItemText}>
Edit {noun}
  </Text>
</TouchableOpacity>

       
        <TouchableOpacity
  style={[
    styles.moreMenuItem,
    deleteDisabled && { opacity: 0.4 },
  ]}
  disabled={deleteDisabled}
  onPress={() => {
    onClose();
    onDelete?.();
  }}
>
            <View
              style={[
                styles.moreMenuIconWrap,
                { backgroundColor: "#FEF2F2" },
              ]}
            >
              <MaterialCommunityIcons
                name="trash-can-outline"
                size={22}
                color="#DC2626"
              />
            </View>
            <Text
              style={[styles.moreMenuItemText, { color: "#DC2626" }]}
            >
            Delete {noun}
            </Text>
          </TouchableOpacity>

       

          <TouchableOpacity
            style={styles.moreMenuItem}
            onPress={() => {
              onClose();
              onAccount?.();
            }}
          >
            <View
              style={[
                styles.moreMenuIconWrap,
                { backgroundColor: "#DBEAFE" },
              ]}
            >
              <MaterialCommunityIcons
                name="account-circle-outline"
                size={22}
                color="#2563EB"
              />
            </View>
            <Text style={styles.moreMenuItemText}>Account</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}


// ─── Item table (mirrors web InvoiceDetailPanel) ──────────────────────────

function ItemTable({ items, isCalculatorOrder = false, showSize = true, showBU = true, showDiscount = false }) {

  const copyText = async (text) => {
  if (!text) return;
  await Clipboard.setStringAsync(String(text));
  Alert.alert("Copied", String(text));
};
  const showBagsUnits =
  !isCalculatorOrder &&
  showBU &&
  (items || []).some(
    (item) => !isMeasurementUnit(item.unit)
  );

const totalQty = (items || []).reduce(
  (total, item) => total + Number(item.qty || 0),
  0
);

const distinctUnits = new Set(
  (items || []).map((item) =>
    normalizeUOM(item.unit)
  )
);

const hasMeasurement = (items || []).some(
  (item) => isMeasurementUnit(item.unit)
);

const totalQtyLabel = isCalculatorOrder
  ? formatQty(totalQty)
  : distinctUnits.size > 1
    ? "—"
    : hasMeasurement || !showBU
      ? formatItemQty(
          {
            qty: totalQty,
            unit: items?.[0]?.unit,
          },
          showBU
        )
      : formatQty(totalQty);

  const hasDiscount =
    showDiscount || (items || []).some((item) => item.discount_amount > 0);

  // Line total after the item discount
  const lineTotal = (item) =>
    item.discount_amount > 0
      ? Math.max(item.qty * item.rate - item.discount_amount, 0)
      : Number(item.amount || 0);

  const totalDiscount = (items || []).reduce(
    (total, item) => total + Number(item.discount_amount || 0),
    0
  );

  const totalAmt = (items || []).reduce(
    (total, item) => total + lineTotal(item),
    0
  );



  return (
    <View>
      {/* Header */}
<View style={styles.itHeader}>
  <View style={styles.itColItem}>
    <Text style={styles.itHeaderCell}>Item</Text>
  </View>

<View style={styles.itColType}>
  <Text style={styles.itHeaderCell}>Type</Text>
</View>

<View style={styles.itColDesc}>
  <Text style={styles.itHeaderCell}>Desc</Text>
</View>

{showSize && (
  <View style={styles.itColSize}>
    <Text style={styles.itHeaderCell}>Size</Text>
  </View>
)}

  {showBagsUnits && (
    <View style={styles.itColBagsUnits}>
      <Text style={[styles.itHeaderCell, styles.itCenter]}>
        B × U
      </Text>
    </View>
  )}

  <View style={styles.itColNum}>
    <Text style={[styles.itHeaderCell, styles.itCenter]}>
      Qty
    </Text>
  </View>

  <View style={styles.itColPrice}>
    <Text style={[styles.itHeaderCell, styles.itRight]}>
      Price
    </Text>
  </View>

  {hasDiscount && (
    <View style={styles.itColDisc}>
      <Text style={[styles.itHeaderCell, styles.itRight]}>
        Disc
      </Text>
    </View>
  )}

  <View style={styles.itColTotal}>
    <Text style={[styles.itHeaderCell, styles.itRight]}>
      Total
    </Text>
  </View>
</View>

      {items.length === 0 ? (
        <View style={styles.itEmptyRow}>
          <Text style={styles.itEmptyText}>No items found.</Text>
        </View>
      ) : (
        items.map((item, idx) => (
          <View
            key={item.id}
            style={[
              styles.itRow,
              idx % 2 === 1 && styles.itRowAlt,
              idx === items.length - 1 && styles.itRowLast,
            ]}
          >
        <View style={styles.itColItem}>
  <Text style={styles.itItemName}>
    {item.name}
  </Text>
</View>

<View style={styles.itColType}>
  <Text
    style={styles.itCell}
    onLongPress={() => copyText(item.type)}
    suppressHighlighting={false}
  >
    {item.type || "—"}
  </Text>
</View>

<View style={styles.itColDesc}>
  <Text
    style={styles.itCell}
    onLongPress={() => copyText(item.description)}
    suppressHighlighting={false}
  >
    {item.description || "—"}
  </Text>
</View>

{showSize && (
  <View style={styles.itColSize}>
    <Text style={styles.itCell}>{item.size || "—"}</Text>
  </View>
)}

      {showBagsUnits && (
  <View style={styles.itColBagsUnits}>
    <Text
      style={[styles.itCell, styles.itCenter]}
      numberOfLines={1}
    >
 {!isMeasurementUnit(item.unit) &&
item.bags > 0 &&
item.units > 0
  ? `${item.bags} × ${item.units}`
  : "—"}
    </Text>
  </View>
)}

<View style={styles.itColNum}>
  <Text
    style={[styles.itCell, styles.itCenter, styles.itBold]}
    numberOfLines={1}
    adjustsFontSizeToFit
    minimumFontScale={0.65}
  >
    {formatItemQty(
      {
        ...item,
        isCalculatorItem:
          isCalculatorOrder || item.isCalculatorItem,
      },
      showBU
    )}
  </Text>
</View>

<View style={styles.itColPrice}>
  <Text
    style={[styles.itCell, styles.itRight]}
    numberOfLines={1}
    adjustsFontSizeToFit
    minimumFontScale={0.65}
  >
    {formatItemRate(
      {
        ...item,
        isCalculatorItem:
          isCalculatorOrder || item.isCalculatorItem,
      },
      showBU
    )}
  </Text>
</View>

{hasDiscount && (
  <View style={styles.itColDisc}>
    <Text
      style={[
        styles.itCell,
        styles.itRight,
        item.discount_amount > 0 && styles.discountValue,
      ]}
    >
      {item.discount_amount > 0
        ? `₹${moneyCompact(item.discount_amount)}`
        : "—"}
    </Text>
    {item.discount_amount > 0 && item.discount_type !== "amount" && (
      <Text style={[styles.itItemType, styles.itRight]}>
        ({item.discount_value}%)
      </Text>
    )}
  </View>
)}

<View style={styles.itColTotal}>
  <Text style={[styles.itAmountText, styles.itRight]}>
    ₹{moneyCompact(lineTotal(item))}
  </Text>
</View>
          </View>
        ))
      )}
         
<View style={styles.itTotalQtyRow}>

<View style={styles.itColItem}>
  <Text style={styles.itTotalQtyLabel}>Total</Text>
</View>

<View style={styles.itColType} />
<View style={styles.itColDesc} />
{showSize && <View style={styles.itColSize} />}

{showBagsUnits && <View style={styles.itColBagsUnits} />}

  <Text
    style={[
      styles.itCell,
      styles.itColNum,
      styles.itCenter,
      styles.itTotalQtyValue,
    ]}
  >
{totalQtyLabel}
  </Text>

  <View style={styles.itColPrice} />

  {hasDiscount && (
    <Text style={[styles.itColDisc, styles.itRight, styles.itTotalQtyValue, styles.discountValue]}>
      ₹{moneyCompact(totalDiscount)}
    </Text>
  )}

  <Text style={[styles.itColTotal, styles.itRight, styles.itTotalQtyValue]}>
₹{moneyCompact(totalAmt)}
  </Text>
</View>

    </View>
  );
}

const REFUND_MAX_WIDTH = 720;

/**
 * RefundItemsModal
 *
 * `returns` — the list of refund records that already belong to this order
 * (mapped via mapReturnRecord). We use it to work out, per item, how much
 * quantity has already been refunded in earlier refund transactions, so:
 *   - the stepper max caps at (qty bought - qty already refunded)
 *   - once an item's full quantity has been refunded, its stepper is
 *     disabled and it's flagged "Fully refunded" so the same item/qty
 *     can't be refunded a second time.
 */
function RefundItemsModal({ visible, order, returns, onClose, onConfirm, submitting }) {
const [qtyMap, setQtyMap] = useState({});
const [reason, setReason] = useState("");

const [measurementInputs, setMeasurementInputs] = useState({});
const [selectedUnits, setSelectedUnits] = useState({});

const roundQty = (value) =>
  Number(Number(value).toFixed(6));

const roundMoney = (value) =>
  Number(Number(value).toFixed(2));

const isMeasuredItem = (item) =>
  !item.isCalculatorItem &&
  isMeasurementUnit(normalizeUOM(item.unit));
  // Sum up qty already refunded per item, keyed by product_id (falling back
  // to product name if product_id isn't available on either side).
  const refundedQtyByKey = useMemo(() => {
    const map = {};
    (returns || []).forEach((ret) => {
      (ret.details || []).forEach((d) => {
        const key = d.product_id || d.name;
        if (!key) return;
     map[key] = roundQty(
  (map[key] || 0) + (Number(d.qty) || 0)
);
      });
    });
    return map;
  }, [returns]);

  const itemsWithAvailability = useMemo(() => {
    if (!order) return [];
    return order.items.map((it) => {
      const key = it.product_id || it.name;
      const alreadyRefunded = refundedQtyByKey[key] || 0;
   const availableQty = Math.max(
  0,
  roundQty(Number(it.qty) - alreadyRefunded)
);
      return { ...it, alreadyRefunded, availableQty };
    });
  }, [order, refundedQtyByKey]);

useEffect(() => {
  if (visible && order) {
    const initial = {};
    const initialInputs = {};
    const initialUnits = {};

    order.items.forEach((it) => {
      initial[it.id] = 0;
      initialInputs[it.id] = "";
      initialUnits[it.id] = normalizeUOM(it.unit);
    });

    setQtyMap(initial);
    setMeasurementInputs(initialInputs);
    setSelectedUnits(initialUnits);
    setReason("");
  }
}, [visible, order]);

  if (!order) return null;

  const adjustQty = (itemId, maxQty, delta) => {
    setQtyMap((prev) => {
      const current = prev[itemId] || 0;
      const next = Math.min(maxQty, Math.max(0, current + delta));
      return { ...prev, [itemId]: next };
    });
  };



  const handleMeasurementChange = (item, value) => {
  const cleaned = value.replace(/[^0-9.]/g, "");

  if (!/^\d*\.?\d*$/.test(cleaned)) return;

  const baseUnit = normalizeUOM(item.unit);
  const selectedUnit = selectedUnits[item.id] || baseUnit;

  const quantity = Number(cleaned);

  if (
    cleaned === "" ||
    cleaned === "." ||
    !Number.isFinite(quantity)
  ) {
    setMeasurementInputs((prev) => ({
      ...prev,
      [item.id]: cleaned,
    }));

    setQtyMap((prev) => ({
      ...prev,
      [item.id]: 0,
    }));

    return;
  }

  const baseQty = roundQty(
    convertQuantity(quantity, selectedUnit, baseUnit)
  );

  if (baseQty > item.availableQty) {
    const maxQty = convertQuantity(
      item.availableQty,
      baseUnit,
      selectedUnit
    );

    setMeasurementInputs((prev) => ({
      ...prev,
      [item.id]: formatQty(maxQty),
    }));

    setQtyMap((prev) => ({
      ...prev,
      [item.id]: item.availableQty,
    }));

    return;
  }

  setMeasurementInputs((prev) => ({
    ...prev,
    [item.id]: cleaned,
  }));

  setQtyMap((prev) => ({
    ...prev,
    [item.id]: baseQty,
  }));
};

const handleMeasurementUnitChange = (item, nextUnit) => {
  const baseUnit = normalizeUOM(item.unit);
  const baseQty = Number(qtyMap[item.id]) || 0;

  const converted = convertQuantity(
    baseQty,
    baseUnit,
    nextUnit
  );

  setSelectedUnits((prev) => ({
    ...prev,
    [item.id]: nextUnit,
  }));

  setMeasurementInputs((prev) => ({
    ...prev,
    [item.id]: baseQty > 0 ? formatQty(converted) : "",
  }));
};

  

  const selectableItems = itemsWithAvailability.filter((it) => it.availableQty > 0);
  const allSelectedAtMax =
    selectableItems.length > 0 &&
    selectableItems.every((it) => (qtyMap[it.id] || 0) >= it.availableQty);

const toggleSelectAll = () => {
  const nextQtyMap = { ...qtyMap };
  const nextInputs = { ...measurementInputs };

  selectableItems.forEach((it) => {
    const qty = allSelectedAtMax ? 0 : it.availableQty;

    nextQtyMap[it.id] = qty;

    if (isMeasuredItem(it)) {
      const baseUnit = normalizeUOM(it.unit);
      const selectedUnit =
        selectedUnits[it.id] || baseUnit;

      nextInputs[it.id] = qty > 0
        ? formatQty(
            convertQuantity(qty, baseUnit, selectedUnit)
          )
        : "";
    }
  });

  setQtyMap(nextQtyMap);
  setMeasurementInputs(nextInputs);
};

  const selectedItems = itemsWithAvailability
    .map((it) => ({ ...it, selectedQty: Math.min(qtyMap[it.id] || 0, it.availableQty) }))
    .filter((it) => it.selectedQty > 0);

const totalRefund = roundMoney(
  selectedItems.reduce(
    (sum, it) =>
      sum + roundMoney(it.selectedQty * it.rate),
    0
  )
);

  const handleConfirm = () => {
    if (selectedItems.length === 0) {
      Alert.alert("Select items", "Choose at least one item and quantity to refund.");
      return;
    }

    Alert.alert(
      "Confirm Refund",
      `Refund ${selectedItems.length} item${selectedItems.length > 1 ? "s" : ""} for a total of \u20B9${money(totalRefund)}?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Confirm",
          style: "destructive",
          onPress: () => {
            onConfirm({
           details: selectedItems.map((it) => ({
  product_id: it.product_id || undefined,
  product_name: it.name,
  qty: roundQty(it.selectedQty),
  unit: normalizeUOM(it.unit),
  price: it.rate,
  amount: roundMoney(it.selectedQty * it.rate),
})),
              total_amount: totalRefund,
              reason,
            });
          },
        },
      ]
    );
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      {/* Root fills the whole modal screen. Header gets its own top-safe-area
          wrapper and the footer gets its own bottom-safe-area wrapper, so the
          scrollable middle section is free to size itself to whatever space
          is left and the Confirm button never sits under a home-indicator /
          gesture-bar. */}
      <View style={styles.refundScreenRoot}>
        <SafeAreaView edges={["top", "left", "right"]} style={styles.refundHeaderSafe}>
          <View style={styles.refundHeader}>
            <TouchableOpacity onPress={onClose} hitSlop={8} style={styles.refundHeaderIconBtn}>
              <MaterialCommunityIcons name="close" size={26} color={colors.white} />
            </TouchableOpacity>
            <View style={styles.refundHeaderTitleWrap}>
              <Text style={styles.refundHeaderTitle}>Refund Items</Text>
              <Text style={styles.refundHeaderSubtitle}>{order.invoiceNo}</Text>
            </View>
          </View>
        </SafeAreaView>

        {/* Centered body: everything between header and footer. flex:1 here
            (with no maxHeight ceiling above it) is what gives the ScrollView
            below a real, bounded height to scroll within. */}
        <View style={styles.refundCenterCol}>
          {selectableItems.length > 0 && (
            <TouchableOpacity
              style={styles.refundSelectAllRow}
              onPress={toggleSelectAll}
              activeOpacity={0.7}
            >
              <View style={[styles.refundCheckbox, allSelectedAtMax && styles.refundCheckboxChecked]}>
                {allSelectedAtMax && (
                  <MaterialCommunityIcons name="check" size={14} color={colors.white} />
                )}
              </View>
              <Text style={styles.refundSelectAllText}>Select all items (full quantity)</Text>
            </TouchableOpacity>
          )}

          <ScrollView
            style={styles.refundItemsScroll}
            contentContainerStyle={styles.refundItemsScrollContent}
            showsVerticalScrollIndicator={false}
            showsHorizontalScrollIndicator={false}
            bounces
          >
            {itemsWithAvailability.map((item) => {
              const selectedQty = Math.min(qtyMap[item.id] || 0, item.availableQty);
              const isFullyRefunded = item.availableQty <= 0;
              const atMax = selectedQty >= item.availableQty;
              const isMeasured = isMeasuredItem(item);
const baseUnit = normalizeUOM(item.unit);

const selectedUnit =
  selectedUnits[item.id] || baseUnit;

const measurementOptions =
  getMeasurementOptions(baseUnit);

              return (
                <View
                  key={item.id}
                  style={[styles.refundItemRow, isFullyRefunded && styles.refundItemRowDisabled]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.refundItemName} numberOfLines={1}>{item.name}</Text>
                <Text style={styles.refundItemMeta}>
  Qty bought: {isMeasured
    ? formatItemQty(item)
    : formatQty(item.qty)}

  {item.alreadyRefunded > 0
    ? ` · Refunded: ${
        isMeasured
          ? formatItemQty({
              ...item,
              qty: item.alreadyRefunded,
            })
          : formatQty(item.alreadyRefunded)
      }`
    : ""}

  {" · "}{"\u20B9"}{money(item.rate)}
  {isMeasured ? ` / ${baseUnit}` : " each"}
</Text>

{isMeasured && !isFullyRefunded && (
  <Text style={styles.refundItemMeta}>
    Available: {formatItemQty({
      ...item,
      qty: item.availableQty,
    })}
  </Text>
)}
                    {isFullyRefunded && (
                      <View style={styles.refundFullyBadge}>
                        <Text style={styles.refundFullyBadgeText}>Fully refunded</Text>
                      </View>
                    )}
                  </View>

                  {/* Qty stepper — styled to match the Manage Cart Item
                      modal's Quantity control: bordered square buttons on
                      either side of a bordered number box. */}
          {isMeasured ? (
  <View style={styles.refundMeasurementControl}>
    <TextInput
      style={styles.refundMeasurementInput}
      value={measurementInputs[item.id] ?? ""}
      onChangeText={(value) =>
        handleMeasurementChange(item, value)
      }
      keyboardType="decimal-pad"
      placeholder="0"
      placeholderTextColor={colors.textMuted}
      editable={!isFullyRefunded && !submitting}
      selectTextOnFocus
    />

    <View style={styles.refundMeasurementUnits}>
      {measurementOptions.map((unit) => {
        const active = selectedUnit === unit;

        return (
          <TouchableOpacity
            key={unit}
            disabled={isFullyRefunded || submitting}
            onPress={() =>
              handleMeasurementUnitChange(item, unit)
            }
            style={[
              styles.refundMeasurementUnit,
              active && styles.refundMeasurementUnitActive,
            ]}
          >
            <Text
              style={[
                styles.refundMeasurementUnitText,
                active &&
                  styles.refundMeasurementUnitTextActive,
              ]}
            >
              {unit}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  </View>
) : (
  <View style={styles.refundStepper}>
                    <TouchableOpacity
                      style={[
                        styles.refundStepBtn,
                        (selectedQty <= 0 || isFullyRefunded) && styles.refundStepBtnDisabled,
                      ]}
                      onPress={() => adjustQty(item.id, item.availableQty, -1)}
                      disabled={selectedQty <= 0 || isFullyRefunded}
                    >
                      <Text
                        style={[
                          styles.refundStepBtnText,
                          (selectedQty <= 0 || isFullyRefunded) && styles.refundStepBtnTextDisabled,
                        ]}
                      >
                        −
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.refundQtyBox}>
                      <Text style={styles.refundQtyBoxText}>{selectedQty}</Text>
                    </View>

                    <TouchableOpacity
                      style={[
                        styles.refundStepBtn,
                        (atMax || isFullyRefunded) && styles.refundStepBtnDisabled,
                      ]}
                      onPress={() => adjustQty(item.id, item.availableQty, 1)}
                      disabled={atMax || isFullyRefunded}
                    >
                      <Text
                        style={[
                          styles.refundStepBtnText,
                          (atMax || isFullyRefunded) && styles.refundStepBtnTextDisabled,
                        ]}
                      >
                        +
                      </Text>
                                  </TouchableOpacity>
                  </View>
                )}

                  <Text style={styles.refundItemAmount}>
                    {"\u20B9"}{money(selectedQty * item.rate)}
                  </Text>
                </View>
              );
            })}
          </ScrollView>
        </View>

        {/* Footer sits in its own bottom-safe-area wrapper so the Confirm
            button clears the home indicator / nav gesture bar on devices
            that need it, instead of relying on the top-only SafeAreaView
            that used to wrap the whole screen. */}
        <SafeAreaView edges={["bottom", "left", "right"]} style={styles.refundFooterSafe}>
          <View style={styles.refundFooterBar}>
            <View>
              <Text style={styles.refundTotalLabel}>Refund Total</Text>
              <Text style={styles.refundTotalValue}>{"\u20B9"}{money(totalRefund)}</Text>
            </View>
            <TouchableOpacity
              style={[
                styles.refundConfirmBtn,
                (selectedItems.length === 0 || submitting) && styles.refundConfirmBtnDisabled,
              ]}
              onPress={handleConfirm}
              disabled={selectedItems.length === 0 || submitting}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Text style={styles.refundConfirmBtnText}>Confirm Refund</Text>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}




// ─── Order detail panel ───────────────────────────────────────────────────

function OrderDetail({
  order,
  payments,
  paymentsLoading,
  paymentsError,
  onRetryPayments,
  returns,
  onRefundSuccess,
  onAccount,
  onEditInvoice, // ADD THIS
}) {  const [tab, setTab] = useState("overview");
  const isReturnOrder = order?.type === "return";

useEffect(() => {
  setTab("overview");
}, [order?.id, order?.type]);

  const [moreMenuVisible, setMoreMenuVisible] = useState(false);
  const [refundModalVisible, setRefundModalVisible] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [paymentModalVisible, setPaymentModalVisible] = useState(false);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const { company: ownCompany, user } = useAuth();

const company = order?.orderCompany || ownCompany;

const isGroupAdmin = user?.role === "GROUP_ADMIN";

const canEdit =
  !isGroupAdmin &&
  (
    !order?.branchName ||
    order.branchId === String(ownCompany?._id || ownCompany?.id)
  );

  if (!order) {
    return (
      <View style={styles.emptyDetail}>
        <MaterialCommunityIcons name="clipboard-text-outline" size={56} color={colors.textMuted} />
        <Text style={styles.emptyDetailText}>Select an order to view details</Text>
      </View>
    );
  }

  // order.discount = item-wise discounts + overall discount.
  // The summary shows only the overall part; item discounts are in the table.
  const itemDiscountTotal = (order.items || []).reduce(
    (sum, it) => sum + Number(it.discount_amount || 0),
    0
  );
  const overallDiscount =
    Math.round((Number(order.discount || 0) - itemDiscountTotal) * 100) / 100;

  const orderPayments = (payments || [])
    .filter((p) => {
      if (!order) return false;

      return (p.allocations || []).some(
        (allocation) =>
          String(allocation.sale_order_id || "") === String(order.id) ||
          (
            allocation.invoice_no &&
            order.invoiceNo &&
            allocation.invoice_no === order.invoiceNo
          )
      );
    })
    .sort(
      (a, b) =>
        new Date(b.date || 0) - new Date(a.date || 0)
    );

  const getReceipt = () => {
    const modes = [
      ...new Set(orderPayments.map((p) => p.method).filter((m) => m && m !== "-")),
    ].join(", ");

    return {
      ...buildReceiptFromOrder(order, company, user),
      paymentMode:
        modes || order.paymentMode || (order.paidAmount > 0 ? "-" : "Credit"),
    };
  };

  const orderReturns = (returns || [])
    .filter((r) => returnBelongsToOrder(r, order))
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  const isCalculatorOrder =
    order.items?.length > 0 &&
    order.items.every((item) => item.isCalculatorItem);

  // Has every item on this order already been fully refunded? If so there's
  // nothing left to refund at all, regardless of paid amount.
  const fullyRefunded =
    order.items.length > 0 &&
    order.items.every((it) => {
      const key = it.product_id || it.name;
      const refundedQty = orderReturns.reduce((sum, ret) => {
        return (
          sum +
          (ret.details || [])
            .filter((d) => (d.product_id || d.name) === key)
            .reduce((s, d) => s + (Number(d.qty) || 0), 0)
        );
      }, 0);
      return refundedQty >= it.qty;
    });

const handlePrint = async () => {
  if (printing) return;

  setPrinting(true);

  try {
    const receipt = getReceipt();

    // must come AFTER receipt is created
    console.log("SAVED SIZE:", company?.receipt_size, "SENT:", receipt.receipt_size);

const outcome = await printReceipt({
  ...receipt,
  show_size: company?.showSize ?? company?.show_size ?? true,
  show_bags_units: company?.showBagsUnits ?? company?.show_bags_units ?? true,
  isReprint: true,
});

    if (!outcome?.success) {
      Alert.alert(
        "Print Failed",
        outcome?.error?.message || "Unable to print this invoice."
      );
    }
  } catch (err) {
    console.error("Print error:", err?.message || err);
    Alert.alert("Print Failed", err?.message || "Unable to print this invoice.");
  } finally {
    setPrinting(false);
  }
};

const handlePrint80 = async () => {
  if (printing) return;
  setPrinting(true);

  try {
    const receipt = getReceipt();

await NativeModules.BluetoothPrinter.printReceipt80(
  JSON.stringify({
    ...receipt,
    show_size: company?.showSize ?? company?.show_size ?? true,
    show_bags_units: company?.showBagsUnits ?? company?.show_bags_units ?? true,
    isReprint: true,
  })
);
  } catch (err) {
    Alert.alert("Print Failed", err?.message || "Unable to print this invoice.");
  } finally {
    setPrinting(false);
  }
};

const handleShare = async () => {
  try {
    const receipt = getReceipt();

    console.log("RECEIPT COLUMN SETTINGS:", {
  companyShowSize: company?.showSize,
  companyShowBagsUnits: company?.showBagsUnits,
  companyShowSizeSnake: company?.show_size,
  companyShowBagsSnake: company?.show_bags_units,
});

    // Detect the currently connected printer type
    const printerType = await getReceiptPrinterType();

    // Generate PDF using the shared receiptPdf.js design
    const html = buildReceiptHtml(receipt, printerType);

    const { uri } = await Print.printToFileAsync({
      html,
      base64: false,
    });

    if (!uri) {
      throw new Error("Unable to generate invoice PDF.");
    }

    await Sharing.shareAsync(uri, {
      mimeType: "application/pdf",
      dialogTitle: `Share Invoice ${order.invoiceNo}`,
      UTI: "com.adobe.pdf",
    });

  } catch (err) {
    console.log("ORDER SHARE ERROR:", err);
    Alert.alert(
      "Share Failed",
      err?.message || "Unable to share invoice."
    );
  }
};

  const handleGenerateInvoice = () =>
    Alert.alert("Generate Invoice", `Generate invoice for ${order.invoiceNo} (coming soon).`);

  const handleOpenRefundModal = () => {
    if (order.paidAmount <= 0) {
      Alert.alert("Not allowed", "Nothing has been collected on this invoice yet — there's nothing to refund.");
      return;
    }
    if (fullyRefunded) {
      Alert.alert("Already refunded", "Every item on this invoice has already been fully refunded.");
      return;
    }
    setRefundModalVisible(true);
  };

  const handleConfirmRefund = async ({ details, total_amount, reason }) => {
    try {
      setRefunding(true);
      const token = await getToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const payload = {
        sales_id: order.id,
        total_amount,
        details,
        reason,
      };
      if (order.customer_id) {
        payload.client_id = order.customer_id;
      }
      await API.post("/sales-return", payload, { headers });
      setRefundModalVisible(false);
      Alert.alert("Refund Recorded", `Refund for ${order.invoiceNo} has been recorded.`);
      onRefundSuccess && onRefundSuccess();
    } catch (err) {
      Alert.alert(
        "Refund Failed",
        err?.response?.data?.message || "Something went wrong. Please try again."
      );
    } finally {
      setRefunding(false);
    }
  };

const handleDelete = () => {
 
  Alert.alert(
      "Delete Invoice",
      `Are you sure you want to delete ${order.invoiceNo}?`,
      [
        {
          text: "Cancel",
          style: "cancel",
        },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              const token = await getToken();
              const headers = token
                ? { Authorization: `Bearer ${token}` }
                : {};

              await API.delete(`/sales/${order.id}`, {
                headers,
              });

              Alert.alert("Success", "Invoice deleted successfully.");

              onRefundSuccess?.(); // Refresh orders list
          } catch (err) {
  console.log("DELETE INVOICE ERROR:", {
    status: err?.response?.status,
    data: err?.response?.data,
    message: err?.message,
    invoiceId: order?.id,
    invoiceNo: order?.invoiceNo,
  });

  Alert.alert(
    "Delete Failed",
    err?.response?.data?.message ||
      err?.message ||
      "Unable to delete invoice."
  );
}
          },
        },
      ]
    );
  };

  return (
    <View style={styles.detailWrap}>
      {/* Tabs */}
     <View style={styles.tabRow}>
  <TouchableOpacity
    style={[
      styles.tabBtn,
      tab === "overview" && styles.tabBtnActive,
    ]}
    onPress={() => setTab("overview")}
  >
    <Text style={[styles.tabText, tab === "overview" && styles.tabTextActive]}>
      Overview
    </Text>
  </TouchableOpacity>

 {/* {!isReturnOrder && !isCalculatorOrder && (
    <TouchableOpacity
      style={[
        styles.tabBtn,
        tab === "refunds" && styles.tabBtnActive,
      ]}
      onPress={() => setTab("refunds")}
    >
      <Text
        style={[
          styles.tabText,
          tab === "refunds" && styles.tabTextActive,
        ]}
      >
        Refunds{orderReturns.length > 0 ? ` (${orderReturns.length})` : ""}
      </Text>
    </TouchableOpacity>
  )} */}
</View>

      <ScrollView
        style={styles.detailScroll}
        contentContainerStyle={styles.detailContent}
        showsVerticalScrollIndicator={false}
      >
        {tab === "overview" ? (
          <>
            {/* Header */}
            <View style={styles.detailHeaderRow}>
            
<View style={{ flex: 1, paddingRight: spacing.md }}>
  <Text style={styles.detailCustomerName} numberOfLines={2}>
    {order.customer}
  </Text>
  <Text style={styles.detailOrderId}>{order.invoiceNo}</Text>


{order.companyName && order.companyName !== "Walk-in" && (
  <Text style={styles.detailCompany}>{order.companyName}</Text>
)}


{!!order.branchName && (
  <Text style={styles.detailCompany}>{order.branchName}</Text>
)}

{order.transportationDetails ? (
  <View style={styles.transportationCard}>
    <View style={styles.transportationIconWrap}>
      <MaterialCommunityIcons
        name="truck-delivery-outline"
        size={22}
        color={colors.primary}
      />
    </View>

    <View style={styles.transportationTextWrap}>
      <Text style={styles.transportationLabel}>
        TRANSPORTATION DETAILS
      </Text>
      <Text style={styles.transportationValue}>
        {order.transportationDetails}
      </Text>
    </View>
  </View>
) : null}

              </View>
              <View style={styles.detailHeaderRight}>
                <Text style={styles.detailAmount}>
                  {"\u20B9"}{money(order.total)}
                </Text>
                <Text style={styles.detailDate}>{formatDate(order.date)}</Text>
              </View>
            </View>

         
            {/* ── Item Summary (new table) ── */}
            <Text style={styles.sectionHeading}>Item Summary</Text>
            <View style={styles.itemTableCard}>
<ItemTable
  items={order.items}
  isCalculatorOrder={isCalculatorOrder}
  showSize={
    company?.showSize ??
    company?.show_size ??
    true
  }
  showBU={
    company?.showBagsUnits ??
    company?.show_bags_units ??
    true
  }
  showDiscount={
    !isReturnOrder &&
    company?.allow_item_wise_discount === true
  }
/>
            </View>

            {/* Sales Summary */}
            <Text style={styles.sectionHeading}>Sales Summary</Text>
            <View style={styles.card}>
            
              {overallDiscount > 0 && (
                <View style={styles.salesSummaryRow}>
                  <Text style={styles.salesSummaryLabel}>Discount</Text>
                  <Text style={[styles.salesSummaryValue, styles.discountValue]}>
                    {"\u2212\u20B9"}{money(overallDiscount)}
                  </Text>
                </View>
              )}
              {order.tax > 0 && (
                <View style={styles.salesSummaryRow}>
                  <Text style={styles.salesSummaryLabel}>Tax</Text>
                  <Text style={styles.salesSummaryValue}>
                    {"\u20B9"}{money(order.tax)}
                  </Text>
                </View>
              )}
              <View style={[styles.salesSummaryRow, styles.salesSummaryTotalRow]}>
                <Text style={styles.salesSummaryTotalLabel}>Grand Total</Text>
                <Text style={styles.salesSummaryTotalValue}>
                  {"\u20B9"}{money(order.grandTotal)}
                </Text>
              </View>
            {!isReturnOrder && (
  <View style={styles.salesSummaryRow}>
    <Text style={styles.salesSummaryLabel}>Paid Amount</Text>
    <Text style={[styles.salesSummaryValue, { color: "#16A34A" }]}>
      {"\u20B9"}{money(order.paidAmount)}
    </Text>
  </View>
)}
            {!isReturnOrder && (
  <View style={[styles.salesSummaryRow, { paddingBottom: 0 }]}>
    <Text style={styles.salesSummaryLabel}>Pending Amount</Text>
    <Text style={[styles.salesSummaryValue, { color: "#DC2626" }]}>
      {"\u20B9"}{money(order.pendingAmount)}
    </Text>
  </View>
)}
            </View>
          </>
        ) : tab === "payment-recieved" ? (
          <View style={styles.paymentsWrap}>
            {paymentsLoading ? (
              <View style={styles.paymentsLoading}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={styles.paymentsLoadingText}>Loading payments…</Text>
              </View>
            ) : paymentsError ? (
              <View style={styles.paymentsLoading}>
                <Text style={styles.paymentsErrorText}>{paymentsError}</Text>
                <TouchableOpacity style={styles.retryBtnSmall} onPress={onRetryPayments}>
                  <Text style={styles.retryBtnSmallText}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : orderPayments.length === 0 ? (
              <View style={styles.invoicePlaceholder}>
                <MaterialCommunityIcons name="cash-remove" size={48} color={colors.textMuted} />
                <Text style={styles.invoicePlaceholderText}>No payments recorded.</Text>
              </View>
            ) : (
              <View>
                {orderPayments.map((p, idx) => (
                  <View
                    key={p.id}
                    style={[
                      styles.entryRow,
                      idx === orderPayments.length - 1 && styles.entryRowLast,
                    ]}
                  >
                    <View style={styles.entryTopLine}>
                      <Text style={styles.entryDate}>{formatDate(p.date)}</Text>
                      <Text style={styles.entryAmount}>
                        {"\u20B9"}
                        {money(
                          (p.allocations || [])
                            .filter(
                              (allocation) =>
                                String(allocation.sale_order_id || "") === String(order.id) ||
                                (
                                  allocation.invoice_no &&
                                  order.invoiceNo &&
                                  allocation.invoice_no === order.invoiceNo
                                )
                            )
                            .reduce(
                              (sum, allocation) =>
                                sum + Number(allocation.amount || 0),
                              0
                            )
                        )}
                      </Text>
                    </View>
                 <View style={styles.entryBottomLine}>
  <Text style={styles.entrySubRight}>{p.method}</Text>
</View>
                    {p.remarks && p.remarks !== "-" ? (
                      <Text style={styles.itemDescription}>{p.remarks}</Text>
                    ) : null}
                  </View>
                ))}
              </View>
            )}
          </View>
        ) : (
          <View style={styles.paymentsWrap}>
            {orderReturns.length === 0 ? (
              <View style={styles.invoicePlaceholder}>
                <MaterialCommunityIcons name="cash-refund" size={48} color={colors.textMuted} />
                <Text style={styles.invoicePlaceholderText}>No refunds recorded.</Text>
              </View>
            ) : (
              orderReturns.map((ret, idx) => (
                <View
                  key={ret.id}
                  style={[
                    styles.entryRow,
                    idx === orderReturns.length - 1 && styles.entryRowLast,
                  ]}
                >
                  <View style={styles.entryTopLine}>
                    <Text style={styles.entryDate}>{formatDate(ret.date)}</Text>
                    <Text style={[styles.entryAmount, { color: "#DC2626" }]}>
                      {"\u2212\u20B9"}{money(ret.total)}
                    </Text>
                  </View>
                  <View style={styles.entryBottomLine}>
                    <Text style={styles.entrySubLeft} numberOfLines={1}>
                      Return No: {ret.returnNo}
                    </Text>
                  </View>
                  {ret.reason ? (
                    <Text style={styles.itemDescription}>{ret.reason}</Text>
                  ) : null}

                  {ret.details.map((d) => (
                    <View key={d.id} style={styles.refundHistoryLine}>
                      <Text style={styles.refundHistoryLineName} numberOfLines={1}>
                    {d.name} × {formatItemQty(
  d,
  company?.showBagsUnits ??
  company?.show_bags_units ??
  true
)}
                      </Text>
                      <Text style={styles.refundHistoryLineAmount}>
                        {"\u20B9"}{money(d.amount)}
                      </Text>
                    </View>
                  ))}
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

    
  {/* Footer */}
<View style={styles.footerRow}>
      {canEdit && (
  <TouchableOpacity
    style={styles.footerMoreBtn}

    onPress={() => setMoreMenuVisible(true)}
  >

    <MaterialCommunityIcons
      name="dots-horizontal"
      size={22}
      color={colors.textSecondary}
    />
    <Text style={styles.footerMoreText}>More</Text>
  </TouchableOpacity>
    )}

  {canEdit && !isReturnOrder && (
    <TouchableOpacity
      style={[
        styles.footerTextBtn,
        (paymentSubmitting ||
          String(order.status || "").toLowerCase() === "paid") && {
          opacity: 0.45,
        },
      ]}
      onPress={() => setPaymentModalVisible(true)}
      disabled={
        paymentSubmitting ||
        String(order.status || "").toLowerCase() === "paid"
      }
    >
      <Text style={styles.footerTextBtnLabel}>Pay</Text>
    </TouchableOpacity>
  )}

<TouchableOpacity
  style={[styles.footerTextBtn, printing && { opacity: 0.6 }]}
  onPress={handlePrint}
  disabled={printing}
>
  <Text style={styles.footerTextBtnLabel}>Print</Text>
</TouchableOpacity>

 

  <TouchableOpacity
    style={styles.footerTextBtn}
    onPress={handleShare}
  >
    <Text style={styles.footerTextBtnLabel}>Share</Text>
  </TouchableOpacity>
</View>

<MoreMenuModal
  visible={canEdit && moreMenuVisible}
  onClose={() => setMoreMenuVisible(false)}
  onRefund={handleOpenRefundModal}
  onDelete={handleDelete}
onEdit={() => {
  if (order.type === "return") {
    Alert.alert(
      "Cannot Edit",
      "Return transactions cannot be edited as invoices."
    );
    return;
  }



  if (!order.id) {
    Alert.alert("Error", "Invoice ID not found.");
    return;
  }

  onEditInvoice?.(order);
}}
  onPay={() => setPaymentModalVisible(true)}
 onAccount={() => {
  if (!order.customer_id) {
    Alert.alert(
      "Customer unavailable",
      "This return has no linked customer account."
    );
    return;
  }

  onAccount?.(order.customer_id, {
    _id: order.customer_id,
    customer_name: order.customer,
    company_name: order.companyName,
    contact_no_1: order.customerNumber,
  });
}}
payDisabled={String(order.status || "").toLowerCase() === "paid"}
deleteDisabled={Number(order.paidAmount || 0) > 0}
hideRefund={true}
/>

      <RefundItemsModal
        visible={refundModalVisible}
        order={order}
        returns={orderReturns}
        onClose={() => setRefundModalVisible(false)}
        onConfirm={handleConfirmRefund}
        submitting={refunding}
      />

      <CustomerPaymentModal
  visible={paymentModalVisible}
  customer={{
    _id: order.customer_id,
    customer_name: order.customer,
    company_name: order.companyName,
    outstanding: order.pendingAmount,
  }}
  onClose={() => setPaymentModalVisible(false)}
loading={paymentSubmitting}
onSubmit={async ({ amount, method, date, remarks }) => {
  try {
    setPaymentSubmitting(true);

    const token = await getToken();
    const headers = token
      ? { Authorization: `Bearer ${token}` }
      : {};

    await API.post(
      "/payments",
      {
        sale_id: order.id,
        amount: Number(amount),
        payment_method: method,
        payment_date: date,
        reference_no: "",
        remarks: typeof remarks === "string" ? remarks.trim() : "",
      },
      { headers }
    );

    setPaymentModalVisible(false);

    Alert.alert(
      "Payment Received",
      `₹${Number(amount).toFixed(2)} received successfully.`
    );

await Promise.all([
  onRefundSuccess?.({ silent: true }),
  onRetryPayments?.({ silent: true }),
]);
  } catch (error) {
    Alert.alert(
      "Payment Failed",
      error?.response?.data?.message || "Unable to receive payment."
    );
  } finally {
    setPaymentSubmitting(false);
  }
}}
/>
    </View>
  );
}

// ─── OrdersScreen ──────────────────────────────────────────────────────────

const OWN_CACHE_KEYS = { orders: "orders:list:v1", payments: "payments:list:v1" };
const GROUP_CACHE_KEYS = { orders: "group-orders:list:v1", payments: "group-payments:list:v1" };


const PAGE_SIZE = 40;

export default function OrdersScreen({
  onBack = () => {},
  onMenuPress = () => {},
  onAccount,
  onEditInvoice,
  source, topBar, recordFilter,
}) {  // ── Order list date filter (null = show all dates) ─────────────────
  // Completely independent from the Daily Sales Summary date below.
    const CACHE_KEYS = source ? GROUP_CACHE_KEYS : OWN_CACHE_KEYS;
const [listDate, setListDate] = useState(null);
  const { company } = useAuth(); // add this

  // ── Daily Sales Summary date (independent of the order list) ───────
  const [summaryDate, setSummaryDate] = useState(() => new Date());
  const [dailySummaryVisible, setDailySummaryVisible] = useState(false);

  // ── Shared calendar popup ──────────────────────────────────────────
  // pickerTarget decides which filter the popup edits: "list" | "summary"
  const [pickerTarget, setPickerTarget] = useState("list");
  const [summaryPickerVisible, setSummaryPickerVisible] = useState(false);
  const [summaryPickerMonth, setSummaryPickerMonth] = useState(() => new Date());

  // ── Side panel animation ───────────────────────────────────────────
  const SUMMARY_PANEL_WIDTH = 380;
  const summaryPanelAnim = useRef(new Animated.Value(0)).current; // 0 = hidden, 1 = shown

  useEffect(() => {
    Animated.timing(summaryPanelAnim, {
      toValue: dailySummaryVisible ? 1 : 0,
      duration: 250,
      useNativeDriver: true,
    }).start();
  }, [dailySummaryVisible]);

  const summaryPanelTranslateX = summaryPanelAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [SUMMARY_PANEL_WIDTH, 0],
  });

  const [orders, setOrders] = useState(
    () => getCachedSync(CACHE_KEYS.orders)?.data?.orders || []
  );
  const [ordersLoading, setOrdersLoading] = useState(
    () => !getCachedSync(CACHE_KEYS.orders)?.data
  );
  // Drives ONLY the native pull-to-refresh spinner. Deliberately separate
  // from the automatic background sync below — that one should stay
  // invisible since cached data is already on screen. This only flips on
  // when the user physically pulls the list down themselves.
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [ordersError, setOrdersError] = useState(null);

  const [payments, setPayments] = useState(
    () => getCachedSync(CACHE_KEYS.payments)?.data || []
  );
  const [paymentsLoading, setPaymentsLoading] = useState(
    () => !getCachedSync(CACHE_KEYS.payments)?.data
  );
  const [paymentsError, setPaymentsError] = useState(null);

  const [returns, setReturns] = useState(
    () => getCachedSync(CACHE_KEYS.orders)?.data?.returns || []
  );

  const [search, setSearch] = useState("");
  const [activeOrderId, setActiveOrderId] = useState(
    () => getCachedSync(CACHE_KEYS.orders)?.data?.orders?.[0]?.id || null
  );

  // How many (already-fetched) orders are currently allowed to render.
  // Grows as the user scrolls to the end of the list (see handleLoadMore).
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const searchInputRef = useRef(null);

  // `silent` = true means "I already have something on screen (from cache
  // or a previous fetch) — refresh quietly without flashing the big
  // full-pane spinner." The list stays interactive the whole time.
  const fetchOrders = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setOrdersLoading(true);
    }

    setOrdersError(null);

    try {
      const token = await getToken();
      const headers = token
        ? { Authorization: `Bearer ${token}` }
        : {};

 const [salesRes, returnsRes] = source
  ? await source()
  : await Promise.all([
      API.get("/sales", { headers }),
      API.get("/customer-returns", { headers }),
    ]);

      const salesData = Array.isArray(salesRes.data?.data)
        ? salesRes.data.data
        : Array.isArray(salesRes.data)
          ? salesRes.data
          : [];

          console.log(
  "DISCOUNT DEBUG:",
  JSON.stringify(salesData.find((s) => s.invoice_no === "YOUR_INVOICE_NO"), null, 2)
);
      const returnsData = Array.isArray(returnsRes.data?.data)
        ? returnsRes.data.data
        : Array.isArray(returnsRes.data)
          ? returnsRes.data
          : [];

// TEMP DEBUG: inspect actual product fields returned by /sales
const debugSale = salesData.find(
  (sale) => Array.isArray(sale.items) && sale.items.length > 0
);

console.log(
  "ORDERS API ITEM DEBUG:",
  JSON.stringify(debugSale?.items?.[0] ?? null, null, 2)
);

console.log(
  "ORDERS API PRODUCT DEBUG:",
  JSON.stringify(debugSale?.items?.[0]?.product_id ?? null, null, 2)
);

      const mappedReturns = returnsData.map(mapReturnRecord);

      const returnsBySalesId = {};

      returnsData.forEach((ret) => {
        const salesId =
          (ret.sales_id && ret.sales_id._id) ||
          ret.sales_id ||
          "";

        if (!salesId) return;

        returnsBySalesId[salesId] =
          (returnsBySalesId[salesId] || 0) +
          (Number(ret.total_amount) || 0);
      });

const mappedOrders = salesData
  .map((inv) => mapInvoice(inv, returnsBySalesId))
  .sort(
    (a, b) =>
      new Date(b.sortDate || b.date || 0).getTime() -
      new Date(a.sortDate || a.date || 0).getTime()
  );

      setOrders(mappedOrders);
      setReturns(mappedReturns);

  
 setActiveOrderId((prev) => {
  if (
    prev &&
    (mappedOrders.some((order) => order.id === prev) ||
      mappedReturns.some((ret) => ret.id === prev))
  ) {
    return prev;
  }

  return mappedOrders[0]?.id || mappedReturns[0]?.id || null;
});
      setCached(CACHE_KEYS.orders, {
        orders: mappedOrders,
        returns: mappedReturns,
      });
    } catch (err) {
      console.error("Failed to fetch orders and customer returns:", err);

      setOrdersError(
        err?.response?.data?.message ||
          "Failed to load orders. Please try again."
      );
    } finally {
      setOrdersLoading(false);
    }
  }, []);


     // Wrapper used ONLY by the SectionList's pull-to-refresh gesture. This is
  // the one place `pullRefreshing` gets set — the automatic background sync
  // on mount calls fetchOrders directly and never touches this, so it never
  // pops the spinner on its own.
  const handlePullRefresh = useCallback(async () => {
    setPullRefreshing(true);
    try {
      await fetchOrders({ silent: true });
    } finally {
      setPullRefreshing(false);
    }
  }, [fetchOrders]);

  const fetchPayments = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setPaymentsLoading(true);
    setPaymentsError(null);
    try {
      const token = await getToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await API.get("/payments", { headers });
      const data = res.data.data || res.data || [];
      const mapped = data.map(mapPayment);
      setPayments(mapped);
      setCached(CACHE_KEYS.payments, mapped);
    } catch (err) {
      setPaymentsError(
        err?.response?.data?.message || "Failed to load payments. Please try again."
      );
    } finally {
      setPaymentsLoading(false);
    }
  }, []);

  // Mount effect — runs once per mount.
  //
  // If the lazy initializers above already found data in the in-memory
  // cache (screen was visited earlier this session), `orders`/`payments`
  // are non-empty on this very first render, so we skip the async disk
  // read entirely and go straight to a SILENT background refresh — the
  // user sees their data immediately with zero loading state.
  //
  // Only on a genuinely cold start (in-memory cache empty) do we fall back
  // to the async, disk-backed getCached() the way the original version
  // always did, and only then decide whether the subsequent fetch should
  // be silent or show the full-pane spinner.
  useEffect(() => {
    let active = true;

    (async () => {
      if (orders.length > 0) {
        fetchOrders({ silent: true });
      } else {
        const cachedOrders = await getCached(CACHE_KEYS.orders);
        if (active && cachedOrders?.data) {
          setOrders(cachedOrders.data.orders || []);
          setReturns(cachedOrders.data.returns || []);
          setActiveOrderId(
            (prev) => prev || (cachedOrders.data.orders?.[0]?.id ?? null)
          );
          setOrdersLoading(false);
        }
        fetchOrders({ silent: !!cachedOrders?.data });
      }

      if (payments.length > 0) {
        fetchPayments({ silent: true });
      } else {
        const cachedPayments = await getCached(CACHE_KEYS.payments);
        if (active && cachedPayments?.data) {
          setPayments(cachedPayments.data);
          setPaymentsLoading(false);
        }
        fetchPayments({ silent: !!cachedPayments?.data });
      }
    })();

    return () => {
      active = false;
    };
    // Intentionally only on mount: `orders`/`payments` are read here only
    // to decide the very first fetch's silent/loud behavior, not to
    // re-trigger this effect as they change afterward.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Order list filter — uses `listDate` (NOT summaryDate). When listDate is
  // null, all dates are shown.

  // Combine invoices and customer returns into one list.
  // Returns remain separate rows and are sorted by their own dates.
  const combinedRecords = useMemo(() => {
    const orderRecords = orders.map((order) => ({
      ...order,
      type: "order",
      dateGroup: dateGroupFor(order.date),
    }));

    const returnRecords = returns.map((ret) => ({
      ...ret,
      type: "return",
      dateGroup: dateGroupFor(ret.date),
    }));

return [...orderRecords, ...returnRecords].sort(
  (a, b) =>
    new Date(b.sortDate || b.date || 0).getTime() -
    new Date(a.sortDate || a.date || 0).getTime()
);
  }, [orders, returns]);

  // Apply the same date and search filters to invoices AND returns.
  const filteredRecords = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const selectedDateKey = listDate ? dateKey(listDate) : "";

    // Returns don't carry type/desc, so borrow them from sold items
    const infoByProduct = {};
    orders.forEach((order) => {
      (order.items || []).forEach((it) => {
        if (!it.product_id) return;
        const key = String(it.product_id);
        infoByProduct[key] = `${infoByProduct[key] || ""} ${it.type || ""} ${it.description || ""}`;
      });
    });

    return combinedRecords.filter((record) => {
      if (selectedDateKey && dateKey(record.date) !== selectedDateKey) {
        return false;
        
      }

      if (recordFilter && !recordFilter(record)) return false;
      if (!words.length) return true;

      const lines = record.type === "return" ? record.details : record.items;

      const itemText = (lines || []).map((it) =>
        [
          it.name,
          it.product_name,
          it.type,
          it.description,
          record.type === "return" ? infoByProduct[String(it.product_id)] : "",
        ].join(" ")
      );

      const text = [
        record.invoiceNo,
        record.returnNo,
        record.customer,
        record.companyName,
        ...itemText,
      ]
        .join(" ")
        .toLowerCase();

      return words.every((word) => text.includes(word));
    });
}, [combinedRecords, orders, search, listDate, recordFilter]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
}, [search, listDate, recordFilter]);

  useEffect(() => {
    if (
      activeOrderId &&
      !filteredRecords.some((record) => record.id === activeOrderId)
    ) {
      setActiveOrderId(null);
    }
  }, [filteredRecords, activeOrderId]);

  const pagedRecords = useMemo(
    () => filteredRecords.slice(0, visibleCount),
    [filteredRecords, visibleCount]
  );

  const hasMoreOrders = visibleCount < filteredRecords.length;

  const handleLoadMoreOrders = useCallback(() => {
    setVisibleCount((count) =>
      Math.min(count + PAGE_SIZE, filteredRecords.length)
    );
  }, [filteredRecords.length]);

  const groupedOrders = useMemo(() => {
    const groups = {};

    pagedRecords.forEach((record) => {
      const group = record.dateGroup || dateGroupFor(record.date);
      if (!groups[group]) groups[group] = [];
      groups[group].push(record);
    });

    return groups;
  }, [pagedRecords]);

  const groupLabels = useMemo(
    () => Object.keys(groupedOrders),
    [groupedOrders]
  );

  const orderSections = useMemo(
    () =>
      groupLabels.map((label) => ({
        title: label,
        data: groupedOrders[label],
      })),
    [groupLabels, groupedOrders]
  );


const activeOrder = useMemo(() => {
  const order = orders.find((o) => o.id === activeOrderId);
  if (order) return order;

  const ret = returns.find((r) => r.id === activeOrderId);
  if (!ret) return null;

  return {
    ...ret,
    type: "return",
    items: (ret.details || []).map((item) => ({
      ...item,
      description: item.description || "",
      size: item.size || "",
    })),
    subTotal: ret.total,
    grandTotal: ret.total,
    discount: 0,
    tax: 0,
    paidAmount: 0,
    pendingAmount: 0,
  };
}, [orders, returns, activeOrderId]);

  // ── Stable SectionList render callbacks ────────────────────────────────
  // These are memoized so their identity only changes when something they
  // actually depend on changes. Combined with OrderListRow being
  // React.memo'd, this stops every mounted row from re-rendering on
  // unrelated state changes (typing in search, payments finishing a
  // background fetch, etc.) — that's what was behind the
  // "VirtualizedList: You have a large list that is slow to update"
  // warning.
  const handleSelectOrder = useCallback((id) => {
    setActiveOrderId(id);
  }, []);

  const keyExtractor = useCallback((item) => item.id, []);

  const renderOrderItem = useCallback(
    ({ item }) => (
      <OrderListRow
        order={item}
        isActive={item.id === activeOrderId}
        onPress={() => handleSelectOrder(item.id)}
                numberLabel={item.branchName ? `${item.branchName} · Invoice No` : "Invoice No"}
      />
    ),
    [activeOrderId, handleSelectOrder]
  );

  const renderSectionHeader = useCallback(
    ({ section: { title } }) => <Text style={styles.groupLabel}>{title}</Text>,
    []
  );

  // Item-wise (not invoice-wise) rows for the selected SUMMARY date, built
  // purely from the already-loaded `orders` array — no second data source.
  // Uses `summaryDate`, so it is unaffected by the order list's filter.
  const dailySummaryItems = useMemo(() => {
    const key = dateKey(summaryDate);
    const rows = [];

    orders.forEach((order) => {
      if (dateKey(order.date) !== key) return;
      if (recordFilter && !recordFilter(order)) return;

      (order.items || []).forEach((it) => {
        const qty = Number(it.qty || 0);
        const rate = Number(it.rate || 0);
        const amount = Number(it.amount) || qty * rate;

    rows.push({
  id: `${order.branchId || "own"}-${order.id}-${it.id}`,

  branchId: order.branchId,
  branchName: order.branchName,

  showBagsUnits:
    order.orderCompany?.showBagsUnits ??
    order.orderCompany?.show_bags_units ??
    company?.showBagsUnits ??
    company?.show_bags_units ??
    true,

          // IMPORTANT:
          // Send this to Sunmi so it knows whether this is
          // a calculator item or a normal product.
          isCalculatorItem: !!it.isCalculatorItem,

          // Keep the display name
          name: it.name,

          // Keep the actual product name separately
          product_name:
            it.product_name ||
            it.name ||
            it.product ||
            "",

        unit: normalizeUOM(it.unit),
qty,
rate,
amount,
        });
      });
    });

return rows;
}, [orders, summaryDate, recordFilter, company]);

  const dailySummaryTotals = useMemo(
    () =>
      dailySummaryItems.reduce(
        (acc, it) => {
          acc.totalItems += it.qty;
          acc.totalSales += it.amount;
          return acc;
        },
        { totalItems: 0, totalSales: 0 }
      ),
    [dailySummaryItems]
  );


  const dailySummaryShowBU =
  company?.showBagsUnits ??
  company?.show_bags_units ??
  true;

const dailySummaryQuantity = useMemo(() => {
  const grouped = {};

  dailySummaryItems.forEach((item) => {
    let unit = item.isCalculatorItem
      ? "QTY"
      : normalizeUOM(item.unit);

    let qty = Number(item.qty) || 0;

    if (unit === "G") {
      qty = convertQuantity(qty, "G", "KG");
      unit = "KG";
    } else if (unit === "ML") {
      qty = convertQuantity(qty, "ML", "L");
      unit = "L";
    } else if (unit === "CM") {
      qty = convertQuantity(qty, "CM", "M");
      unit = "M";
    }

    grouped[unit] = (grouped[unit] || 0) + qty;
  });

  const entries = Object.entries(grouped);

const showGrouped =
  entries.length > 1 ||
  dailySummaryItems.some(
    (item) =>
      !item.isCalculatorItem &&
      (
        isMeasurementUnit(normalizeUOM(item.unit)) ||
        !item.showBagsUnits
      )
  );

  return {
    label: showGrouped ? "TOTAL QUANTITY" : "TOTAL ITEMS",

    value: showGrouped
      ? entries
          .map(([unit, qty]) =>
            unit === "QTY"
              ? formatQty(qty)
              : formatItemQty({ qty, unit }, false)
          )
          .join(" · ")
      : formatQty(dailySummaryTotals.totalItems),
  };
}, [
  dailySummaryItems,
  dailySummaryShowBU,
  dailySummaryTotals.totalItems,
]);

  const handlePrintDailySummary = () => {
    if (dailySummaryItems.length === 0) {
      Alert.alert(
        "No Sales",
        "There are no sales to print for this date."
      );
      return;
    }

    Alert.alert(
      "Confirm Print",
      `Print Daily Sales Summary for ${formatDateLong(summaryDate)}?`,
      [
        {
          text: "Cancel",
          style: "cancel",
        },
        {
          text: "Print",
          onPress: async () => {
            try {
              console.log(
                "========== PRINT DAILY SALES SUMMARY =========="
              );

              console.log("DATE:", dateKey(summaryDate));
              console.log("ITEMS:", dailySummaryItems);
              console.log("TOTALS:", dailySummaryTotals);

            const result = await printDailySalesSummary({
  date: dateKey(summaryDate),
  items: dailySummaryItems,
  totalItems: dailySummaryTotals.totalItems,
  totalSales: dailySummaryTotals.totalSales,
  receipt_size: company?.receipt_size || "58mm",
  show_bags_units:
    company?.showBagsUnits ??
    company?.show_bags_units ??
    true,
});

              console.log("DAILY SUMMARY PRINT RESULT:", result);

              if (!result?.success) {
                Alert.alert(
                  "Print Failed",
                  result?.error?.message ||
                    "Unable to print daily sales summary."
                );
              }
            } catch (error) {
              console.log("DAILY SUMMARY PRINT ERROR:", error);

              Alert.alert(
                "Print Failed",
                error?.message ||
                  "Unable to print daily sales summary."
              );
            }
          },
        },
      ]
    );
  };

  // Opens the shared calendar for either the order list or the summary.
  const openPicker = (target) => {
    setPickerTarget(target);
    setSummaryPickerMonth(
      (target === "list" ? listDate : summaryDate) || new Date()
    );
    setSummaryPickerVisible(true);
  };

  const handleSelectPickerDate = (d) => {
    if (pickerTarget === "list") setListDate(d);
    else setSummaryDate(d);
    setSummaryPickerVisible(false);
  };

  // Which date the calendar should highlight as "selected"
  const pickerActiveDate = pickerTarget === "list" ? listDate : summaryDate;

  return (
    <View style={styles.screen}>
      <Header
        title="Orders"
        leftWidth={380}
        onMenuPress={onMenuPress}
        searchInputRef={searchInputRef}
        searchValue={search}
        onSearchChange={setSearch}
        hideScanner
        hideCustomer
        hideHeldCarts
        hideViewHeldCarts
        hideMore
        rightExtra={
          <TouchableOpacity
            style={styles.dailySummaryTriggerBtn}
            onPress={() => setDailySummaryVisible((v) => !v)}
            hitSlop={8}
          >
            <MaterialCommunityIcons name="calendar-text-outline" size={18} color={colors.white} />
            <Text style={styles.dailySummaryTriggerText}>Daily Summary</Text>
            <MaterialCommunityIcons
              name={dailySummaryVisible ? "chevron-up" : "chevron-down"}
              size={16}
              color={colors.white}
            />
          </TouchableOpacity>
        }
      />

       {topBar}

      <View style={styles.body}>
        {/* Left pane */}
        <View style={styles.listPane}>
          {/* ── Order list date filter ── */}
          <View style={styles.listFilterBar}>
            <TouchableOpacity
              style={styles.listFilterChip}
              onPress={() => openPicker("list")}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons name="calendar" size={18} color={colors.primary} />
              <Text style={styles.listFilterText}>
                {listDate ? formatDateLong(listDate) : "All dates"}
              </Text>
              <MaterialCommunityIcons name="chevron-down" size={16} color={colors.textSecondary} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setListDate(listDate ? null : new Date())}
              hitSlop={8}
            >
              <Text style={styles.listFilterAction}>{listDate ? "Show all" : "Today"}</Text>
            </TouchableOpacity>
          </View>

          {ordersLoading && orders.length === 0 ? (
            // First ever load, nothing cached yet — full-pane spinner.
            <View style={styles.emptyList}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.emptyListText, { marginTop: 10 }]}>Loading orders…</Text>
            </View>
          ) : ordersError && orders.length === 0 ? (
            // Failed with nothing to fall back on — show the retry state.
            <View style={styles.emptyList}>
              <Text style={styles.errorText}>{ordersError}</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={() => fetchOrders()}>
                <Text style={styles.retryBtnText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* If a background refresh fails but we still have cached/
                  stale data on screen, don't blank the list — just show a
                  small inline notice above it. */}
              {ordersError ? (
                <View style={styles.inlineErrorBanner}>
                  <Text style={styles.inlineErrorBannerText} numberOfLines={2}>
                    {ordersError}
                  </Text>
                </View>
              ) : null}

              <SectionList
                sections={orderSections}
                keyExtractor={keyExtractor}
                renderItem={renderOrderItem}
                renderSectionHeader={renderSectionHeader}
                stickySectionHeadersEnabled={false}
                showsVerticalScrollIndicator={false}
                // Virtualization: only rows near the visible area are
                // actually mounted, regardless of how many are in `data`.
                initialNumToRender={15}
                maxToRenderPerBatch={15}
                windowSize={10}
                removeClippedSubviews
                // Pagination on top of virtualization: reveal more of the
                // already-fetched order history in chunks as the user
                // nears the bottom, instead of laying every row out at once.
                onEndReached={handleLoadMoreOrders}
                onEndReachedThreshold={0.4}
                ListFooterComponent={
                  hasMoreOrders ? (
                    <View style={styles.loadMoreFooter}>
                      <ActivityIndicator size="small" color={colors.primary} />
                    </View>
                  ) : null
                }
                ListEmptyComponent={
                  <View style={styles.emptyList}>
                  <Text style={styles.emptyListText}>No orders or returns found</Text>
                  </View>
                }
                // Pull-to-refresh manually re-hits the API and refreshes
                // the cache, in case the person wants the latest data
                // right now instead of waiting for the background fetch.
                refreshing={pullRefreshing}
                onRefresh={handlePullRefresh}
              />
            </>
          )}
        </View>

        {/* Right pane */}
        <View style={styles.detailPane}>
<OrderDetail
  order={activeOrder}
  payments={payments}
  paymentsLoading={paymentsLoading}
  paymentsError={paymentsError}
  onRetryPayments={fetchPayments}
  returns={returns}
  onRefundSuccess={fetchOrders}
  onAccount={onAccount}
  onEditInvoice={onEditInvoice} // ADD THIS
/>
        </View>
      </View>

      {/* ── Shared date picker (order list + daily summary) ── */}
      <Modal
        visible={summaryPickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setSummaryPickerVisible(false)}
      >
        <TouchableOpacity
          style={styles.summaryPickerOverlay}
          activeOpacity={1}
          onPress={() => setSummaryPickerVisible(false)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.summaryPickerCard}>
            <Text style={styles.summaryPickerTitle}>
              {pickerTarget === "list" ? "Filter orders by date" : "Daily summary date"}
            </Text>

            <View style={styles.summaryPickerHeader}>
              <TouchableOpacity
                hitSlop={8}
                onPress={() =>
                  setSummaryPickerMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
                }
              >
                <MaterialCommunityIcons name="chevron-left" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text style={styles.summaryPickerMonthLabel}>
                {summaryPickerMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
              </Text>
              <TouchableOpacity
                hitSlop={8}
                onPress={() =>
                  setSummaryPickerMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
                }
              >
                <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <View style={styles.summaryPickerWeekRow}>
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                <Text key={i} style={styles.summaryPickerWeekDay}>{d}</Text>
              ))}
            </View>

            <View style={styles.summaryPickerGrid}>
              {getCalendarCells(summaryPickerMonth).map((cell, idx) => {
                if (!cell) return <View key={idx} style={styles.summaryPickerCell} />;
                const isSelected =
                  !!pickerActiveDate && dateKey(cell) === dateKey(pickerActiveDate);
                const isToday = dateKey(cell) === dateKey(new Date());
                return (
                  <TouchableOpacity
                    key={idx}
                    style={[styles.summaryPickerCell, isSelected && styles.summaryPickerCellSelected]}
                    onPress={() => handleSelectPickerDate(cell)}
                  >
                    <Text
                      style={[
                        styles.summaryPickerCellText,
                        isToday && styles.summaryPickerCellTextToday,
                        isSelected && styles.summaryPickerCellTextSelected,
                      ]}
                    >
                      {cell.getDate()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={styles.summaryPickerTodayBtn}
              onPress={() => handleSelectPickerDate(new Date())}
            >
              <Text style={styles.summaryPickerTodayBtnText}>Today</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* ── Daily Sales Summary side panel ── */}
      {dailySummaryVisible && (
        <TouchableOpacity
          style={styles.dailySummaryBackdrop}
          activeOpacity={1}
          onPress={() => setDailySummaryVisible(false)}
        />
      )}

      <Animated.View
        pointerEvents={dailySummaryVisible ? "auto" : "none"}
        style={[
          styles.dailySummaryPanel,
          { width: SUMMARY_PANEL_WIDTH, transform: [{ translateX: summaryPanelTranslateX }] },
        ]}
      >
        <SafeAreaView edges={["top", "right", "bottom"]} style={{ flex: 1 }}>
          <View style={styles.dailySummaryHeaderRow}>
            <Text style={styles.dailySummaryTitle}>Daily Sales Summary</Text>
            <TouchableOpacity onPress={() => setDailySummaryVisible(false)} hitSlop={8}>
              <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.dailySummaryDateRow}>
            <View style={styles.dailySummaryDateLeft}>
              <MaterialCommunityIcons name="calendar" size={18} color={colors.primary} />
              <Text style={styles.dailySummaryDateText}>{formatDateLong(summaryDate)}</Text>
            </View>
            <TouchableOpacity
              style={styles.dailySummaryChangeBtn}
              onPress={() => openPicker("summary")}
            >
              <Text style={styles.dailySummaryChangeBtnText}>Change</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.dailySummaryActionRow}>
            <TouchableOpacity
              style={styles.dailySummaryPrintBtn}
              onPress={handlePrintDailySummary}
            >
              <MaterialCommunityIcons name="printer-outline" size={17} color={colors.primary} />
              <Text style={styles.dailySummaryPrintBtnText}>Print</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.dailySummaryBody, { flex: 1 }]}>
            {dailySummaryItems.length === 0 ? (
              <Text style={styles.dailySummaryEmptyText}>No sales found for this date.</Text>
            ) : (
              <>
                <ScrollView
                  style={[styles.dailySummaryList, { maxHeight: undefined, flex: 1 }]}
                  showsVerticalScrollIndicator={false}
                >
                  {dailySummaryItems.map((it) => (
                    <View key={it.id} style={styles.dailySummaryItemRow}>
                      <Text style={styles.dailySummaryItemName} numberOfLines={1}>
                        {it.name}
                      </Text>
                      <View style={styles.dailySummaryItemBottomLine}>
                   <Text style={styles.dailySummaryItemQtyRate}>
  {formatItemQty(it, it.showBagsUnits)}
  {" × "}
  {formatItemRate(it, it.showBagsUnits)}
</Text>
                        <Text style={styles.dailySummaryItemAmount}>
                          {"\u20B9"}{money(it.amount)}
                        </Text>
                      </View>
                    </View>
                  ))}
                </ScrollView>

                <View style={styles.dailySummaryTotalsBox}>
               <View style={styles.dailySummaryTotalsRow}>
  <Text style={styles.dailySummaryTotalsLabel}>
    {dailySummaryQuantity.label}
  </Text>

  <Text
    style={[
      styles.dailySummaryTotalsValue,
      {
        flex: 1,
        textAlign: "right",
        marginLeft: 12,
      },
    ]}
  >
    {dailySummaryQuantity.value}
  </Text>
</View>
                  <View style={styles.dailySummaryTotalsRow}>
                    <Text style={styles.dailySummaryTotalsLabel}>TOTAL SALES</Text>
                    <Text style={styles.dailySummaryTotalsValue}>
                      {"\u20B9"}{money(dailySummaryTotals.totalSales)}
                    </Text>
                  </View>
                </View>
              </>
            )}
          </View>
        </SafeAreaView>
      </Animated.View>
    </View>
  );
}

// ─── Column widths for item table ─────────────────────────────────────────
const COL = {
  item:  180,
  desc:  120,
  size:   70,
  num:    56,
  price:  90,
  total:  90,
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.white },

  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    backgroundColor: colors.primaryDark,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 10 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 4 },
  headerIconBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 16, fontWeight: "700", color: colors.white },

  body: { flex: 1, flexDirection: "row" },

  // ── Left pane ───────────────────────────────────────────────────────
  listPane: {
    width: 380,
    borderRightWidth: 1,
    borderRightColor: colors.divider,
    backgroundColor: "#F8FAFC",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    margin: spacing.md,
    paddingHorizontal: 14,
    height: 48,
    backgroundColor: colors.white,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.divider,
  },
  searchInput: { flex: 1, fontSize: 16, color: colors.textPrimary },

  // ── Order list date filter bar (new) ──
  listFilterBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  listFilterChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.divider,
    backgroundColor: "#F8FAFC",
  },
  listFilterText: { fontSize: 14.5, fontWeight: "700", color: colors.textPrimary },
  listFilterAction: { fontSize: 13.5, fontWeight: "700", color: colors.primary },

  groupLabel: {
    fontSize: 17,
    fontWeight: "800",
    color: colors.textPrimary, // dark, not muted gray
    letterSpacing: 0.3,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    backgroundColor: "#F1F5F9", // light gray band behind the date
  },
  listRow: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    gap: 8,
  },
  listRowActive: { backgroundColor: colors.primarySoft },
  listRowTopLine: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  listRowId: { fontSize: 17, fontWeight: "800", color: colors.textPrimary, flex: 1, paddingRight: 10 },
  listRowAmount: { fontSize: 17, fontWeight: "800", color: colors.textPrimary },
  listRowBottomLine: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  listRowCustomer: { fontSize: 14.5, color: colors.textSecondary, flex: 1 },
  statusChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.sm || 8,
    borderWidth: 1,
  },
  statusChipDot: { width: 7, height: 7, borderRadius: 3.5 },
  statusChipText: { fontSize: 12.5, fontWeight: "700" },
  emptyList: { padding: spacing.xl, alignItems: "center" },
  emptyListText: { fontSize: 15, color: colors.textMuted },
  errorText: { fontSize: 15, color: "#DC2626", textAlign: "center", marginBottom: 14 },
  retryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 11,
    paddingHorizontal: 24,
    borderRadius: radii.md,
  },
  retryBtnText: { color: colors.white, fontSize: 15, fontWeight: "700" },
  inlineErrorBanner: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    padding: 10,
    borderRadius: radii.md,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  inlineErrorBannerText: { fontSize: 12.5, color: "#DC2626", fontWeight: "600" },
  loadMoreFooter: { paddingVertical: 18, alignItems: "center" },

  // ── Right pane ──────────────────────────────────────────────────────
  detailPane: { flex: 1 },
  detailWrap: { flex: 1 },
  tabRow: {
    flexDirection: "row",
    paddingHorizontal: spacing.xl,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    gap: spacing.xl,
  },
  tabBtn: {
    paddingVertical: 18,
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
    marginBottom: -1,
  },
  tabBtnActive: {
    borderBottomColor: colors.primary,
  },
  tabText: { fontSize: 16, fontWeight: "600", color: colors.textMuted },
  tabTextActive: { color: colors.primary, fontWeight: "700" },
  detailScroll: { flex: 1 },
  detailContent: { padding: spacing.xl, paddingBottom: spacing.xl * 1.5 },
  detailHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: spacing.lg,
  },
  detailHeaderRight: { alignItems: "flex-end" },
detailOrderId: {
  fontSize: 16,
  fontWeight: "400",
  color: colors.textSecondary,
},
  
detailCustomerName: {
  fontSize: 28,
  fontWeight: "500",
  color: colors.textPrimary,
  marginBottom: 4,
},

  detailCustomer: { fontSize: 16, color: colors.textSecondary, marginTop: 5 },
detailCompany: {
  fontSize: 14.5,
  color: "#000000",
  fontWeight: "600",
  marginTop: 2,
},
  detailAmount: { fontSize: 22, fontWeight: "800", color: colors.textPrimary },
  detailDate: { fontSize: 14, color: colors.textMuted, marginTop: 5 },
  statusPillRow: { flexDirection: "row", gap: 20, marginBottom: spacing.lg },
  statusPill: { flexDirection: "row", alignItems: "center", gap: 7 },
  statusDot: { width: 9, height: 9, borderRadius: 4.5 },
  statusPillText: { fontSize: 15, fontWeight: "700" },
  calloutRow: { flexDirection: "row", gap: 14, marginBottom: spacing.lg },
  calloutBox: {
    flex: 1,
    borderRadius: radii.md,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderWidth: 1,
  },
  calloutBoxDanger: { backgroundColor: "#FEF2F2", borderColor: "#FECACA" },
  calloutBoxWarn: { backgroundColor: "#FFFBEB", borderColor: "#FDE68A" },
  calloutLabel: { fontSize: 13, color: colors.textMuted, fontWeight: "700" },
  calloutValue: { fontSize: 19, fontWeight: "800", marginTop: 5 },
  sectionHeading: {
    fontSize: 19,
    fontWeight: "800",
    color: colors.textPrimary,
    marginTop: spacing.xl,
    marginBottom: spacing.md,
  },

  // ── Item table card wrapper ─────────────────────────────────────────
  itemTableCard: {
    borderRadius: radii.lg || 16,
    borderWidth: 1,
    borderColor: colors.divider,
    overflow: "hidden",
  },

  // ── Item table internals ────────────────────────────────────────────


itHeader: {
  flexDirection: "row",
  alignItems: "center",
  backgroundColor: colors.primarySoft || "#EEF2FF",
  paddingVertical: 9,
  paddingHorizontal: 8,
  borderBottomWidth: 1,
  borderBottomColor: colors.divider,
},

itHeaderCell: {
  fontSize: 12,
  fontWeight: "600",
  color: colors.textMuted,
  textTransform: "uppercase",
  letterSpacing: 0.1,
},

itRow: {
  flexDirection: "row",
  alignItems: "stretch",
  paddingVertical: 10,
  paddingHorizontal: 8,
  borderBottomWidth: 1,
  borderBottomColor: colors.divider,
  backgroundColor: "#F8FAFC",
},

itRowAlt: { backgroundColor: "#FFFFFF" },
itRowLast: { borderBottomWidth: 0 },

itEmptyRow: {
  paddingVertical: 18,
  alignItems: "center",
},

itEmptyText: {
  fontSize: 13,
  color: colors.textMuted,
  fontStyle: "italic",
},

itCell: {
  fontSize: 12.5,
  fontWeight: "400",
  color: colors.textPrimary,
  lineHeight: 18,
},

itRight: { textAlign: "right" },
itCenter: { textAlign: "center" },
itBold: { fontWeight: "500" },
itMuted: { color: colors.textMuted },

itItemName: {
  fontSize: 13,
  fontWeight: "500",
  color: colors.primary,
  lineHeight: 18,
  flexShrink: 1,
},

itItemType: {
  fontSize: 12,
  fontWeight: "400",
  color: colors.textMuted,
  marginTop: 1,
  lineHeight: 16,
},

itAmountText: {
  fontSize: 12.5,
  fontWeight: "500",
  color: colors.textPrimary,
  lineHeight: 18,
},

itColItem: {
  flex: 2.0,
  minWidth: 0,
},
itColType: {
  flex: 1.15,
  minWidth: 0,
},
itColDesc: {
  flex: 1.5,
  minWidth: 0,
},
itColSize: {
  flex: 0.75,
  minWidth: 0,
},
itColBagsUnits: {
  flex: 1.0,
  minWidth: 0,
},
itColNum: {
  flex: 0.65,
  minWidth: 0,
  textAlign: "center",
},
itColPrice: {
  flex: 1.1,
  minWidth: 0,
  textAlign: "right",
},
itColDisc: {
  flex: 0.9,
  minWidth: 0,
  textAlign: "right",
},
itColTotal: {
  flex: 1.1,
  minWidth: 0,
  textAlign: "right",
},

itTotalQtyRow: {
  flexDirection: "row",
  alignItems: "center",
  paddingVertical: 10,
  paddingHorizontal: 8,
  backgroundColor: "#F0F4F8",
  borderTopWidth: 1,
  borderTopColor: colors.divider,
},

itTotalQtyLabel: {
  fontSize: 13,
  fontWeight: "600",
  color: colors.textPrimary,
},

itTotalQtyValue: {
  fontSize: 13,
  fontWeight: "600",
  color: colors.primary,
},



  // grand total strip
  itGrandTotal: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderTopWidth: 1.5,
    borderTopColor: colors.divider,
    backgroundColor: "#F0F4F8",
  },
  itGrandTotalLabel: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  itGrandTotalValue: {
    fontSize: 17,
    fontWeight: "800",
    color: colors.textPrimary,
  },

  // ── Shared card ─────────────────────────────────────────────────────
  card: {
    backgroundColor: "#F8FAFC",
    borderRadius: radii.lg || 16,
    borderWidth: 1,
    borderColor: colors.divider,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs || 4,
  },
  itemSummaryHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    marginBottom: 4,
  },
  itemSummaryHeaderLabel: {
    fontSize: 13.5,
    fontWeight: "700",
    color: colors.textMuted,
    letterSpacing: 0.3,
  },
  itemRow: { paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.divider, gap: 8 },
  itemRowLast: { borderBottomWidth: 0, paddingBottom: 14 },
  itemRowTopLine: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  itemName: { fontSize: 16, fontWeight: "700", color: colors.primary, flex: 1, paddingRight: 12, lineHeight: 22 },
  itemAmount: { fontSize: 19, fontWeight: "800", color: colors.textPrimary },
  itemDescription: { fontSize: 13.5, color: colors.textMuted, fontStyle: "italic", lineHeight: 19 },
  itemMetaRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  itemMetaPill: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: radii.sm || 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  itemMetaText: { fontSize: 13, color: colors.textSecondary, fontWeight: "600" },

  totalsLine: {
    fontSize: 14,
    color: colors.textSecondary,
    fontStyle: "italic",
    marginTop: 14,
    marginBottom: 4,
  },

  // ── Sales summary ───────────────────────────────────────────────────
  salesSummaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  salesSummaryLabel: { fontSize: 15, color: colors.textSecondary },
  salesSummaryValue: { fontSize: 15, fontWeight: "700", color: colors.textPrimary },
  discountValue: { color: "#DC2626" },
  salesSummaryTotalRow: { borderTopWidth: 0, marginTop: 2, paddingVertical: 14, borderBottomColor: colors.divider },
  salesSummaryTotalLabel: { fontSize: 16.5, fontWeight: "800", color: colors.textPrimary },
  salesSummaryTotalValue: { fontSize: 19, fontWeight: "800", color: colors.primary },

  invoicePlaceholder: { alignItems: "center", paddingVertical: 80, gap: 14 },
  invoicePlaceholderText: { fontSize: 15.5, color: colors.textMuted },
  paymentsWrap: { flex: 1 },
  paymentsLoading: { alignItems: "center", paddingVertical: 60, gap: 14 },
  paymentsLoadingText: { fontSize: 15, color: colors.textMuted },
  paymentsErrorText: { fontSize: 15, color: "#DC2626", textAlign: "center" },
  retryBtnSmall: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 22,
    borderRadius: radii.md,
  },
  retryBtnSmallText: { color: colors.white, fontSize: 14, fontWeight: "700" },
  paymentRow: { paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.divider, gap: 8 },

  emptyDetail: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16 },
  emptyDetailText: { fontSize: 16, color: colors.textMuted },

  // ── Footer ──────────────────────────────────────────────────────────
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    gap: spacing.lg,
  },
  footerMoreBtn: { flexDirection: "row", alignItems: "center", gap: 6, marginRight: "auto" },
  footerMoreText: { fontSize: 15.5, color: colors.textSecondary, fontWeight: "600" },
  footerTextBtn: { paddingVertical: 10, paddingHorizontal: 6 },
  footerTextBtnLabel: { fontSize: 16, color: colors.primary, fontWeight: "700" },
  generateInvoiceBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: radii.md,
  },
  generateInvoiceText: { fontSize: 15, fontWeight: "700", color: colors.white },

  // ── More menu ────────────────────────────────────────────────────────
  moreMenuOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.3)", justifyContent: "flex-end" },
  moreMenuSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radii.lg || 20,
    borderTopRightRadius: radii.lg || 20,
    paddingVertical: spacing.lg,
    paddingBottom: spacing.xl,
  },
  moreMenuHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.divider,
    alignSelf: "center",
    marginBottom: spacing.md,
  },
  moreMenuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: spacing.xl,
    paddingVertical: 16,
  },
  moreMenuIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  moreMenuItemText: { fontSize: 16.5, fontWeight: "600", color: colors.textPrimary },

  refundHistoryLine: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 6,
  },
  refundHistoryLineName: {
    fontSize: 18,
    fontWeight: "500",
    color: colors.textPrimary,
    flex: 1,
    paddingRight: 10,
  },
  refundHistoryLineAmount: { fontSize: 17, fontWeight: "500", color: colors.textPrimary },

  refundScreenRoot: {
    flex: 1,
    backgroundColor: colors.white,
  },

  refundHeaderSafe: {
    backgroundColor: colors.primaryDark,
  },
  refundHeader: {
    height: 72,
    paddingTop: 8,
    backgroundColor: colors.primaryDark,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
  },
  refundHeaderIconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    marginRight: spacing.md,
  },
  refundHeaderTitleWrap: { flex: 1 },
  refundHeaderTitle: { fontSize: 20, fontWeight: "700", color: colors.white },
  refundHeaderSubtitle: { fontSize: 13.5, color: colors.white, opacity: 0.75, marginTop: 2 },

  refundCenterCol: {
    flex: 1,
    // minHeight: 0 lets this flex:1 column actually shrink to the available
    // space instead of growing to fit its content — required for the
    // ScrollView inside it to receive a bounded height and scroll.
    minHeight: 0,
    width: "100%",
    maxWidth: REFUND_MAX_WIDTH,
    alignSelf: "center",
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
  },

  // The scrollable item list — takes remaining space, everything below it
  // (reason box, footer) stays fixed on screen.
  refundItemsScroll: {
    flex: 1,
    minHeight: 0,
  },
  refundItemsScrollContent: {
    paddingBottom: spacing.md,
    flexGrow: 1,
  },

  refundItemRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    gap: 12,
  },
  refundItemRowDisabled: {
    opacity: 0.55,
  },
  refundItemName: { fontSize: 21, fontWeight: "700", color: colors.textPrimary },
  refundItemMeta: { fontSize: 18, color: colors.textMuted, marginTop: 3 },
  refundFullyBadge: {
    alignSelf: "flex-start",
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radii.sm || 8,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  refundFullyBadgeText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#DC2626",
  },

  // Qty stepper — matches the Manage Cart Item modal's Quantity control:
  // bordered square step buttons flanking a bordered number box.
  refundStepper: {
    flexDirection: "row",
    alignItems: "center",
  },
  refundStepBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  refundStepBtnDisabled: {
    borderColor: colors.divider,
  },
  refundStepBtnText: {
    fontSize: 20,
    fontWeight: "600",
    color: colors.primary,
  },
  refundStepBtnTextDisabled: {
    color: colors.textMuted,
  },
  refundQtyBox: {
    minWidth: 48,
    height: 40,
    marginHorizontal: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.divider,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  refundQtyBoxText: {
    fontSize: 17,
    fontWeight: "700",
    color: colors.textPrimary,
  },

  refundItemAmount: {
    fontSize: 18,
    fontWeight: "800",
    color: colors.textPrimary,
    minWidth: 70,
    textAlign: "right",
  },

  // Fixed section below the scrollable list, still inside refundCenterCol
  refundReasonWrap: {
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  refundReasonLabel: { fontSize: 13.5, fontWeight: "700", color: colors.textMuted, marginBottom: 6 },
  refundReasonInput: {
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 18,
    color: colors.textPrimary,
  },

  // Footer's own safe-area wrapper — keeps the Confirm button clear of the
  // home indicator / gesture bar on iOS and Android.
  refundFooterSafe: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.white,
  },
  refundFooterBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    width: "100%",
    maxWidth: REFUND_MAX_WIDTH,
    alignSelf: "center",
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
  },
  refundTotalLabel: { fontSize: 19, color: colors.textMuted, fontWeight: "700" },
  refundTotalValue: { fontSize: 22, fontWeight: "800", color: "#DC2626", marginTop: 2 },
  refundConfirmBtn: {
    backgroundColor: "#DC2626",
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: radii.md,
    minWidth: 160,
    alignItems: "center",
  },
  refundConfirmBtnDisabled: { backgroundColor: colors.textMuted },
  refundConfirmBtnText: { color: colors.white, fontSize: 19, fontWeight: "700" },
  entryRow: {
    paddingHorizontal: spacing.xl,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    gap: 6,
  },
  entryRowLast: { borderBottomWidth: 0 },
  entryTopLine: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  entryDate: { fontSize: 17, fontWeight: "700", color: colors.textPrimary },
  entryAmount: { fontSize: 17, fontWeight: "800", color: colors.textPrimary },
  entryBottomLine: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  entrySubLeft: { fontSize: 14.5, color: colors.textMuted, flex: 1, paddingRight: 10 },
  entrySubRight: { fontSize: 14.5, color: colors.textMuted },
  refundSelectAllRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingBottom: spacing.md,
  },
  refundCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: colors.divider,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
  },
  refundCheckboxChecked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  refundSelectAllText: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.textPrimary,
  },

  // ── Daily Sales Summary ─────────────────────────────────────────────
  dailySummaryCard: {
    margin: spacing.md,
    marginBottom: 0,
    backgroundColor: colors.white,
    borderRadius: radii.lg || 16,
    borderWidth: 1,
    borderColor: colors.divider,
    padding: spacing.md,
  },
  dailySummaryHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  dailySummaryTitle: {
    fontSize: 15.5,
    fontWeight: "800",
    color: colors.textPrimary,
  },
  dailySummaryDateRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.divider,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  dailySummaryDateLeft: { flexDirection: "row", alignItems: "center", gap: 8 },
  dailySummaryDateText: { fontSize: 14.5, fontWeight: "700", color: colors.textPrimary },
  dailySummaryChangeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.sm || 8,
    backgroundColor: colors.primarySoft || "#EEF2FF",
  },
  dailySummaryChangeBtnText: { fontSize: 12.5, fontWeight: "700", color: colors.primary },
  dailySummaryActionRow: { flexDirection: "row", gap: 10 },
  dailySummaryViewBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  dailySummaryViewBtnText: { fontSize: 13.5, fontWeight: "700", color: colors.white },
  dailySummaryPrintBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  dailySummaryPrintBtnText: { fontSize: 13.5, fontWeight: "700", color: colors.primary },
  dailySummaryBody: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  dailySummaryEmptyText: {
    fontSize: 14,
    color: colors.textMuted,
    textAlign: "center",
    paddingVertical: 16,
  },
  dailySummaryList: { maxHeight: 260 },
  dailySummaryItemRow: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    gap: 3,
  },
  dailySummaryItemName: { fontSize: 13.5, fontWeight: "700", color: colors.textPrimary },
  dailySummaryItemBottomLine: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  dailySummaryItemQtyRate: { fontSize: 12.5, color: colors.textMuted },
  dailySummaryItemAmount: { fontSize: 13.5, fontWeight: "800", color: colors.textPrimary },
  dailySummaryTotalsBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1.5,
    borderTopColor: colors.divider,
    gap: 4,
  },
  dailySummaryTotalsRow: { flexDirection: "row", justifyContent: "space-between" },
  dailySummaryTotalsLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.textMuted,
    letterSpacing: 0.4,
  },
  dailySummaryTotalsValue: { fontSize: 14.5, fontWeight: "800", color: colors.primary },

  // ── Shared date picker modal ────────────────────────────────────────
  summaryPickerOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  summaryPickerCard: {
    width: 320,
    backgroundColor: colors.white,
    borderRadius: radii.lg || 16,
    padding: spacing.lg,
  },
  summaryPickerTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.textMuted,
    textAlign: "center",
    marginBottom: 10,
  },
  summaryPickerHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  summaryPickerMonthLabel: { fontSize: 15.5, fontWeight: "700", color: colors.textPrimary },
  summaryPickerWeekRow: { flexDirection: "row", marginBottom: 4 },
  summaryPickerWeekDay: {
    flex: 1,
    textAlign: "center",
    fontSize: 12,
    fontWeight: "700",
    color: colors.textMuted,
  },
  summaryPickerGrid: { flexDirection: "row", flexWrap: "wrap" },
  summaryPickerCell: {
    width: `${100 / 7}%`,
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  summaryPickerCellSelected: {
    backgroundColor: colors.primary,
    borderRadius: 999,
  },
  summaryPickerCellText: { fontSize: 14, color: colors.textPrimary },
  summaryPickerCellTextToday: { fontWeight: "800", color: colors.primary },
  summaryPickerCellTextSelected: { color: colors.white, fontWeight: "800" },
  summaryPickerTodayBtn: {
    marginTop: 12,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  summaryPickerTodayBtnText: { fontSize: 13.5, fontWeight: "700", color: colors.primary },

  // ── Header trigger button ──
  dailySummaryTriggerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.3)",
  },
  dailySummaryTriggerText: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.white,
  },

  // ── Side panel — replaces the old Modal popover ─────────────────────
  dailySummaryBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.25)",
    zIndex: 40,
  },
  dailySummaryPanel: {
    position: "absolute",
    top: 0,
    bottom: 0,
    right: 0,
    backgroundColor: colors.white,
    borderLeftWidth: 1,
    borderLeftColor: colors.divider,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    zIndex: 50,
    shadowColor: "#000",
    shadowOffset: { width: -2, height: 0 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 12,
  },
  
transportationCard: {
  flexDirection: "row",
  alignItems: "center",
  alignSelf: "flex-start",
  marginTop: 12,
  paddingVertical: 10,
  paddingHorizontal: 12,
  backgroundColor: "#F8FAFC",
  borderWidth: 1,
  borderColor: "#E2E8F0",
  borderRadius: 10,
  gap: 10,
  maxWidth: "100%",
},

transportationIconWrap: {
  width: 38,
  height: 38,
  borderRadius: 9,
  backgroundColor: "#EEF2FF",
  alignItems: "center",
  justifyContent: "center",
},

transportationTextWrap: {
  flexShrink: 1,
},

transportationLabel: {
  fontSize: 10,
  fontWeight: "700",
  letterSpacing: 0.7,
  color: colors.textMuted,
  marginBottom: 4,
},

transportationValue: {
  fontSize: 15,
  fontWeight: "600",
  color: colors.textPrimary,
},
listRowCompany: {
  fontSize: 13,
  color: "#000000",
  fontWeight: "600",
  marginTop: 3,
},
refundMeasurementControl: {
  width: 160,
  gap: 6,
},

refundMeasurementInput: {
  height: 44,
  borderWidth: 1,
  borderColor: colors.primary,
  borderRadius: radii.md,
  paddingHorizontal: 10,
  fontSize: 19,
  fontWeight: "700",
  color: colors.textPrimary,
  textAlign: "center",
},

refundMeasurementUnits: {
  flexDirection: "row",
  gap: 5,
},

refundMeasurementUnit: {
  flex: 1,
  paddingVertical: 7,
  borderWidth: 1,
  borderColor: colors.divider,
  borderRadius: radii.sm,
  alignItems: "center",
  justifyContent: "center",
},

refundMeasurementUnitActive: {
  backgroundColor: colors.primary,
  borderColor: colors.primary,
},

refundMeasurementUnitText: {
  fontSize: 14,
  fontWeight: "600",
  color: colors.textPrimary,
},

refundMeasurementUnitTextActive: {
  color: colors.white,
},

});


export {
  OrderListRow, ItemTable, MoreMenuModal, styles, buildReceiptFromOrder,
  mapInvoice, mapReturnRecord,
  getCalendarCells, dateKey, formatDate, formatDateLong, money,
};