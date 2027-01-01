// src/components/CartPanel.js
import React from "react";
import { View, Text, Pressable, StyleSheet, ScrollView, Alert } from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import { COLORS, SPACING, RADIUS } from "./Colors";
import CartFooter from "./CartFooter";
import Loader from "./Loader";
import { getLineDiscount, getLineNet } from "../utils/itemDiscount";
import {
  QUANTITY_MODE,
  getQuantityMode,
  getProductUOM,
  convertQuantity,
} from "../utils/quantityUtils";

const formatPrice = (n) =>
  `₹${Number(n).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatCalculatorPrice = (n) =>
  `₹${Number(n).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;


  const formatQty = (value) =>
  Number(Number(value).toFixed(6)).toString();

const formatMeasurementQty = (qty, unit) => {
  const quantity = Number(qty) || 0;

  const smallerUnits = {
    KG: "G",
    L: "ML",
    M: "CM",
  };

  const smallerUnit = smallerUnits[unit];

  if (quantity > 0 && quantity < 1 && smallerUnit) {
    const converted = convertQuantity(
      quantity,
      unit,
      smallerUnit
    );

    return `${formatQty(converted)} ${smallerUnit}`;
  }

  return `${formatQty(quantity)} ${unit}`;
};

/* -------------------------- Customer bar -------------------------- */

function CustomerBar({ customer, onRemove, party }) {
  if (!customer) return null;

  const customerName =
    customer.name ||
    `${customer.first_name || ""} ${customer.last_name || ""}`.trim() ||
    customer.company_name ||
    customer.customer_name ||
    party;

  const customerPhone =
    customer.phone ||
    customer.mobile ||
    customer.mobile_no ||
    customer.contact ||
    "";

  return (
    <View style={styles.customerBar} testID="cart-customer-bar">
      <View style={{ flex: 1 }}>
        <Text style={styles.customerName} numberOfLines={1}>
          {customerName}
        </Text>

        {customerPhone ? (
          <Text style={styles.customerPhone}>
            {customerPhone}
          </Text>
        ) : null}
      </View>

      <Pressable
        onPress={onRemove}
        hitSlop={8}
        testID="cart-customer-remove"
      >
        <Text style={styles.customerRemove}>Remove</Text>
      </Pressable>
    </View>
  );
}

/* -------------------------- Empty state -------------------------- */
function CartEmpty() {
  return (
    <View style={styles.emptyWrap} testID="cart-empty">
      <View style={styles.emptyIcon}>
        <Feather name="shopping-cart" size={64} color="#B7C0CC" />
        <View style={styles.sparkleWrap}>
          <Ionicons name="sparkles" size={16} color="#B7C0CC" />
        </View>
      </View>
      <Text style={styles.emptyTitle}>Yet to add items to the cart!</Text>
      <Text style={styles.emptySubtitle}>
        Search or scan items to add them to your cart.
      </Text>
    </View>
  );
}


function CartRow({
  item,
  onPress,
  onLongPress,
  showDiscount,
  showBU = true,
}) {
  const lineDiscount = showDiscount
    ? getLineDiscount(item)
    : 0;

  const isCalculatorItem =
    item.isCalculatorItem === true;

  const baseUOM = getProductUOM(item);

  const quantityMode = getQuantityMode(
    item,
    showBU
  );

  const isMeasurementMode =
    !isCalculatorItem &&
    quantityMode === QUANTITY_MODE.MEASUREMENT;

  const isDirectMode =
    !isCalculatorItem &&
    quantityMode === QUANTITY_MODE.DIRECT;

  const hasBreakdown =
    !isCalculatorItem &&
    quantityMode === QUANTITY_MODE.BAGS_UNITS &&
    item.bags != null &&
    Number(item.units_per_bag) > 0;

  const quantityLabel = isMeasurementMode
    ? formatMeasurementQty(item.qty, baseUOM)
    : isDirectMode
      ? `${formatQty(item.qty)} ${baseUOM}`
      : formatQty(item.qty);

  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        pressed && styles.rowPressed,
      ]}
      onPress={() => onPress?.(item)}
      onLongPress={() => onLongPress?.(item)}
      testID={`cart-row-${item.id}`}
    >
      <View style={{ flex: 1 }}>

              {/* ITEM NAME */}
        {isCalculatorItem ? (
          <Text numberOfLines={1} style={styles.rowName}>
            {item.qty} × {formatCalculatorPrice(item.price)}
          </Text>
        ) : (
          <Text numberOfLines={1} style={styles.rowName}>
            {item.name}
         {!hasBreakdown ? (
  <Text style={styles.rowQty}>
    {" x "}{quantityLabel}
  </Text>
) : null}
          </Text>
        )}

        {/* BAGS × UNITS BREAKDOWN - only for items added via quick popup */}
        {hasBreakdown ? (
          <Text style={styles.rowBreakdown}>
            {item.bags} {Number(item.bags) === 1 ? "bag" : "bags"} × {item.units_per_bag} units = {item.qty}
          </Text>
        ) : null}

        {/* RATE - NORMAL ITEMS ONLY */}
    {!isCalculatorItem ? (
  <Text style={styles.rowRate}>
    RATE: {formatPrice(item.price)}
    {isMeasurementMode ? ` / ${baseUOM}` : ""}
  </Text>
) : null}

        {/* DESCRIPTION - ALL ITEMS */}
        {item.description ? (
          <Text
            style={styles.rowDescription}
            numberOfLines={2}
          >
            {item.description}
          </Text>
        ) : null}

      </View>

   {/* TOTAL PRICE */}
<View style={{ alignItems: "flex-end", marginLeft: SPACING.md }}>
  <Text style={styles.rowPrice}>
    {formatPrice(lineDiscount > 0 ? getLineNet(item) : item.price * item.qty)}
  </Text>

  {lineDiscount > 0 ? (
    <>
      <Text style={styles.rowOriginal}>
        {formatPrice(item.price * item.qty)}
      </Text>
      <Text style={styles.rowDiscount}>
        {item.discount_type === "percent" ? `${item.discount_value}% off · ` : ""}
        −{formatPrice(lineDiscount)}
      </Text>
    </>
  ) : null}
</View>
    </Pressable>
  );
}

/* -------------------------- Panel -------------------------- */
/**
 * Right (~40%) cart pane. Composes:
 *   - customer bar (name/phone + Remove), shown once selectedCustomer is set
 *   - empty state OR itemised rows
 *   - CartFooter (expandable Sub Total/Round Off + clear + hold + checkout)
 *   - ManageCartItemModal (opened by tapping a row)
 *
 * Props (matches POSScreen wiring):
 *   cartItems:        cart line items [{ id, name, sku?, price, qty, note? }]
 *   onClearCart:      clears every item from the cart
 *   onIncrement / onDecrement: kept for API compatibility, unused by row UI now
 *   onRemove:         fired after the user confirms the remove alert
 *   onOpenManageItem: (item) => void — opens the Manage Cart Item modal
 *   onHoldCart:       hold-cart handler
 *   customers:        full customer list (available for a future in-panel
 *                      picker; not rendered directly by this component today —
 *                      selection currently happens via the header's customer
 *                      button)
 *   selectedCustomer: { name, phone } | null — attached to this cart
 *   onSelectCustomer: (customer | null) => void — also used to clear
 *   grandTotal:       final total computed upstream (tax/discount already applied)
 *   checkoutDisabled: whether the Checkout button should be disabled
 *   onCheckout:       fired on Checkout press
 */
export default function CartPanel({
  cartItems = [],
  onClearCart,
  onIncrement,
  onDecrement,
  onRemove,
  onOpenManageItem,
  onHoldCart,
  customers = [],
  selectedCustomer = null,
  onSelectCustomer,
    saleDateLabel = null,
  onDatePress,
grandTotal = 0,
transportationDetails = "",
checkoutDisabled = false,
  checkoutLabel = "Checkout",
   isReturnMode = false, 
   showDiscount = false,
   showBU = true,
  checkoutLoading = false,
  party = "Customer",      // add this
  onCheckout,
}) {

const totalQty = Number(
  cartItems
    .reduce((sum, item) => sum + (Number(item.qty) || 0), 0)
    .toFixed(6)
);

const quantitySummary = (() => {
  const productItems = cartItems.filter(
    (item) => !item.isCalculatorItem
  );

  if (!productItems.length) return null;

  const hasMeasurement = productItems.some(
    (item) =>
      getQuantityMode(item, showBU) ===
      QUANTITY_MODE.MEASUREMENT
  );

  const distinctUnits = new Set(
    productItems.map((item) => getProductUOM(item))
  );

  // Preserve existing footwear and same-unit retail flow
  if (!hasMeasurement && (showBU || distinctUnits.size <= 1)) {
    return null;
  }

  const totals = {};

  const baseUnits = {
    G: "KG",
    ML: "L",
    CM: "M",
  };

  productItems.forEach((item) => {
    const unit = getProductUOM(item);
    const qty = Number(item.qty) || 0;

    const summaryUnit = baseUnits[unit] || unit;

    const summaryQty =
      unit === summaryUnit
        ? qty
        : convertQuantity(qty, unit, summaryUnit);

    totals[summaryUnit] =
      (totals[summaryUnit] || 0) + summaryQty;
  });

  return Object.entries(totals)
    .map(([unit, qty]) =>
      formatMeasurementQty(
        Number(qty.toFixed(6)),
        unit
      )
    )
    .join(" · ");
})();

 const subtotal = cartItems.reduce(
  (a, b) => a + (showDiscount ? getLineNet(b) : b.price * b.qty),
  0
);


  const roundOff = grandTotal - subtotal;
  const isEmpty = cartItems.length === 0;

  const handleRowPress = (item) => {
    onOpenManageItem?.(item);
  };

const handleRowLongPress = (item) => {
const itemLabel = item.isCalculatorItem
  ? `${item.qty} × ${formatCalculatorPrice(item.price)}`
  : item.name;

  Alert.alert(
    "Remove item?",
    `Remove "${itemLabel}" from the cart?`,
    [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => onRemove?.(item),
      },
    ]
  );
};

  const handleRemoveCustomer = () => {
    onSelectCustomer?.(null);
  };

  return (
    <View style={styles.container} testID="cart-panel">
          <View style={styles.body}>
        {isReturnMode ? (
          <View style={styles.returnBanner}>
            <Ionicons name="return-up-back" size={18} color="#B91C1C" />
            <Text style={styles.returnBannerText}>
              RETURN MODE · items will be returned to the customer
            </Text>
          </View>
        ) : null}


                {onDatePress && !isReturnMode ? (
          <Pressable
            onPress={onDatePress}
            hitSlop={6}
            style={[styles.dateChip, saleDateLabel && styles.dateChipActive]}
            testID="cart-date-chip"
          >
            <Ionicons
              name="calendar-outline"
              size={16}
              color={saleDateLabel ? "#92400E" : COLORS.blue}
            />
            <Text
              style={[
                styles.dateChipText,
                saleDateLabel && styles.dateChipTextActive,
              ]}
            >
              {saleDateLabel || "Today"}
            </Text>
            <Ionicons
              name="chevron-down"
              size={14}
              color={saleDateLabel ? "#92400E" : COLORS.blue}
            />
          </Pressable>
        ) : null}

      <CustomerBar customer={selectedCustomer} onRemove={handleRemoveCustomer} party={party} />

        {isEmpty ? (
          <CartEmpty />
        ) : (
          <ScrollView
            contentContainerStyle={{ paddingVertical: SPACING.md }}
            showsVerticalScrollIndicator={false}
          >
  
{cartItems.map((it) => (
  <CartRow
    key={String(it._id || it.id)}
    item={it}
    showDiscount={showDiscount}
    showBU={showBU}
    onPress={handleRowPress}
    onLongPress={handleRowLongPress}
  />
))}
          </ScrollView>
        )}
      </View>

<CartFooter
  itemCount={cartItems.length}
  totalQty={totalQty}
  quantitySummary={quantitySummary}
  subtotal={subtotal}
  roundOff={roundOff}
  total={grandTotal}
  transportationDetails={transportationDetails}
  isEmpty={isEmpty}
        checkoutDisabled={checkoutDisabled}
        onClear={onClearCart}
        onHold={onHoldCart}
      checkoutLabel={checkoutLabel}
isReturnMode={isReturnMode}
checkoutLoading={checkoutLoading}
onCheckout={onCheckout}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: COLORS.divider,
  },
  body: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
  },

  /* customer bar */
  customerBar: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingVertical: SPACING.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.divider,
  },
  customerName: {
    fontSize: 21,
    fontWeight: "700",
    color: COLORS.blue,
  },
  customerPhone: {
    fontSize: 14,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  customerRemove: {
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.blue,
    marginLeft: SPACING.md,
  },

  /* empty state */
  emptyWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACING.xl,
  },
  emptyIcon: {
    width: 140,
    height: 120,
    alignItems: "center",
    justifyContent: "center",
  },
  sparkleWrap: {
    position: "absolute",
    top: 6,
    right: 22,
  },
  emptyTitle: {
    marginTop: SPACING.lg,
    fontSize: 18,
    fontWeight: "700",
    color: COLORS.textPrimary,
    textAlign: "center",
  },
  emptySubtitle: {
    marginTop: 6,
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: "center",
  },

  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingVertical: SPACING.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.divider,
  },
  rowPressed: {
    backgroundColor: COLORS.chipBg,
  },
  rowName: {
    fontSize: 18,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },
  rowQty: {
    fontSize: 18,
    fontWeight: "700",
    color: COLORS.primary,
  },
  rowRate: {
    fontSize: 16,
    color: COLORS.textMuted,
    marginTop: 4,
  },
  rowPrice: {
    fontSize: 19,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },
  rowOriginal: {
    fontSize: 14,
    color: COLORS.textMuted,
    textDecorationLine: "line-through",
  },
  rowDiscount: { fontSize: 13, fontWeight: "700", color: "#16A34A" },

  rowDescription: {
  fontSize: 14,
  color: COLORS.textSecondary,
  marginTop: 4,
  lineHeight: 19,
},

  returnBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: SPACING.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: "#FEE2E2",
    borderWidth: 1,
    borderColor: "#FCA5A5",
  },
  returnBannerText: { flex: 1, fontSize: 12, fontWeight: "800", color: "#B91C1C" },
  rowBreakdown: {
    fontSize: 16,
    fontWeight: "700",
    color: COLORS.blue,
    marginTop: 4,
  },
  dateChip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: SPACING.md,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.blue,
  },
  dateChipActive: {
    backgroundColor: "#FEF3C7",
    borderColor: "#F59E0B",
  },
  dateChipText: { fontSize: 14, fontWeight: "700", color: COLORS.blue },
  dateChipTextActive: { color: "#92400E" },
});




