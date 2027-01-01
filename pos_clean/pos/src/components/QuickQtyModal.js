// components/QuickQtyModal.js
// "Bags × Units × Price = Amount" entry screen shown when a product is tapped.
// Styled to match CustomerSearchScreen / Transportation Details:
// navy header (close · title · action) + white centered body.
// - Keyboard opens on Bags immediately.
// - Price is prefilled with the product's list price and can be edited.
// - Enter moves Bags → Units → Price, and Enter on Price adds the item.
// - Total quantity / amount sit under the product name so the keyboard never hides them.
// - Bags, Units and Price are all on one row.
import React, { useEffect, useRef, useState } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  ToastAndroid,
  Platform,
  StyleSheet,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { getListPrice } from "../utils/unitOptions";
import {
  QUANTITY_MODE,
  getQuantityMode,
  getProductUOM,
  getMeasurementOptions,
  getBaseQuantity,
  convertQuantity,
} from "../utils/quantityUtils";
import { COLORS, SPACING } from "./Colors";

const MAX_CONTENT_WIDTH = 720;

// Keep digits and a single decimal point.
const cleanNumber = (text) => {
  const t = String(text).replace(/[^0-9.]/g, "");
  const firstDot = t.indexOf(".");
  if (firstDot === -1) return t;
  return t.slice(0, firstDot + 1) + t.slice(firstDot + 1).replace(/\./g, "");
};

const toNumber = (text) => {
  const n = parseFloat(text);
  return Number.isFinite(n) ? n : 0;
};

const round3 = (n) => Math.round(n * 1000) / 1000;


export default function QuickQtyModal({
  visible,
  product,
  onClose,
  onAdd,
  initialUnits,
  showBU = true,
}) {
  const [bags, setBags] = useState("1");
  const baseUOM = getProductUOM(product);

const quantityMode = getQuantityMode(product, showBU);

const isBagsMode =
  quantityMode === QUANTITY_MODE.BAGS_UNITS;

const isMeasurementMode =
  quantityMode === QUANTITY_MODE.MEASUREMENT;

const measurementOptions = getMeasurementOptions(baseUOM);

const [quantity, setQuantity] = useState("1");
const [selectedUnit, setSelectedUnit] = useState(baseUOM);

const quantityRef = useRef(null);
  const [units, setUnits] = useState("");
  const [price, setPrice] = useState("");
  const [focused, setFocused] = useState("bags");
  const bagsRef = useRef(null);
  const unitsRef = useRef(null);
  const priceRef = useRef(null);

  // Reset every time the screen opens for a product.
useEffect(() => {
  if (!visible) return;

  const u = initialUnits ? String(initialUnits) : "";
  const p = String(getListPrice(product) || "");

  setBags("1");
  setUnits(u);
  setPrice(p);

  setQuantity("1");
  setSelectedUnit(baseUOM);

  const first = isBagsMode
    ? !u
      ? "units"
      : !p
      ? "price"
      : "bags"
    : "quantity";

  setFocused(first);

  const t = setTimeout(() => {
    const refs = {
      bags: bagsRef,
      units: unitsRef,
      price: priceRef,
      quantity: quantityRef,
    };

    refs[first]?.current?.focus();
  }, 300);

  return () => clearTimeout(t);
}, [
  visible,
  product,
  initialUnits,
  baseUOM,
  isBagsMode,
]);

const bagsNum = toNumber(bags);
const unitsNum = toNumber(units);
const priceNum = toNumber(price);
const quantityNum = toNumber(quantity);

const baseQuantity = isMeasurementMode
  ? getBaseQuantity(
      product,
      quantityNum,
      measurementOptions.includes(selectedUnit)
        ? selectedUnit
        : baseUOM
    )
  : quantityNum;

const total = isBagsMode
  ? round3(bagsNum * unitsNum)
  : Number(baseQuantity.toFixed(6));

const amount = round3(total * priceNum);

const canAdd =
  Number.isFinite(total) &&
  total > 0 &&
  priceNum > 0 &&
  (
    isBagsMode
      ? bagsNum > 0 && unitsNum > 0
      : isMeasurementMode
      ? quantityNum > 0
      : Number.isInteger(quantityNum) && quantityNum > 0
  );

const submit = () => {
  if (!canAdd) return;

  // Existing footwear flow — unchanged
  if (isBagsMode) {
    onAdd({
      bags: bagsNum,
      units: unitsNum,
      price: priceNum,
    });

    return;
  }

  // Measurement and direct quantity
  onAdd({
    bags: 1,
    units: total,
    qty: total,
    price: priceNum,
    unit: baseUOM,
    quantityMode,
  });
};


const handleUnitChange = (nextUnit) => {
  if (nextUnit === selectedUnit) return;

  const converted = convertQuantity(
    toNumber(quantity),
    selectedUnit,
    nextUnit
  );

  setQuantity(
    quantity
      ? String(Number(converted.toFixed(6)))
      : ""
  );

  setSelectedUnit(nextUnit);
};

const getPresets = () => {
  if (measurementOptions.includes("KG")) {
    return [
      { label: "100g", qty: 100, unit: "G" },
      { label: "250g", qty: 250, unit: "G" },
      { label: "500g", qty: 500, unit: "G" },
      { label: "750g", qty: 750, unit: "G" },
      { label: "1kg", qty: 1, unit: "KG" },
      { label: "2kg", qty: 2, unit: "KG" },
      { label: "5kg", qty: 5, unit: "KG" },
      { label: "10kg", qty: 10, unit: "KG" },
    ];
  }

  if (measurementOptions.includes("L")) {
    return [
      { label: "100ml", qty: 100, unit: "ML" },
      { label: "250ml", qty: 250, unit: "ML" },
      { label: "500ml", qty: 500, unit: "ML" },
      { label: "750ml", qty: 750, unit: "ML" },
      { label: "1L", qty: 1, unit: "L" },
      { label: "2L", qty: 2, unit: "L" },
      { label: "5L", qty: 5, unit: "L" },
    ];
  }

  if (measurementOptions.includes("M")) {
    return [
      { label: "25cm", qty: 25, unit: "CM" },
      { label: "50cm", qty: 50, unit: "CM" },
      { label: "1m", qty: 1, unit: "M" },
      { label: "2m", qty: 2, unit: "M" },
      { label: "5m", qty: 5, unit: "M" },
    ];
  }

  return [];
};

const presets = isMeasurementMode ? getPresets() : [];

  const onBagsSubmit = () => unitsRef.current?.focus();
  const onUnitsSubmit = () => priceRef.current?.focus();

  const productName = product?.product || product?.name || "Item";

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={onClose}
            hitSlop={8}
            style={styles.headerIconBtn}
            testID="quick-qty-close-button"
          >
            <Ionicons name="close" size={26} color={COLORS.textOnDark} />
          </Pressable>

          <Text style={styles.headerTitle} numberOfLines={1}>
            Add Quantity
          </Text>

          <Pressable
            onPress={submit}
            disabled={!canAdd}
            hitSlop={8}
            style={[styles.headerAction, !canAdd && styles.headerActionOff]}
            testID="quick-qty-add-button"
          >
            <Text style={styles.headerActionText}>Add</Text>
          </Pressable>
        </View>

        {/* Body */}
        <View style={styles.body}>
          <ScrollView
            keyboardShouldPersistTaps="always"
            contentContainerStyle={styles.scrollContent}
          >
            <View style={styles.centerCol}>
              <Text style={styles.productName} numberOfLines={2}>
                {productName}
              </Text>

              {/* Totals (replaces the old "List price" line) */}
              <View style={styles.totalsRow}>
                <View style={styles.totalCol}>
                  <Text style={styles.totalLabel}>Total quantity</Text>
                <Text style={styles.totalValueSm}>
  {total || 0}
  {!isBagsMode ? ` ${baseUOM}` : ""}
</Text>
                </View>

                <View style={[styles.totalCol, styles.totalColRight]}>
                  <Text style={styles.totalLabel}>Total amount</Text>
                  <Text
                    style={styles.totalValue}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    ₹
                    {amount.toLocaleString("en-IN", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </Text>
                </View>
              </View>

           {/* Quantity entry based on product UOM */}
{isBagsMode ? (
  <View style={styles.row}>
                <View style={styles.field}>
                  <Text style={styles.label} numberOfLines={1}>
                    Bags
                  </Text>
                  <TextInput
                    ref={bagsRef}
                    value={bags}
                    onChangeText={(t) => setBags(cleanNumber(t))}
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor={COLORS.textMuted}
                    selectTextOnFocus
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onSubmitEditing={onBagsSubmit}
                    onFocus={() => setFocused("bags")}
                    style={[
                      styles.input,
                      focused === "bags" && styles.inputFocused,
                    ]}
                    testID="quick-qty-bags-input"
                  />
                </View>

                <Text style={styles.operator}>×</Text>

                <View style={styles.field}>
                  <Text style={styles.label} numberOfLines={1}>
                    Units/bag
                  </Text>
                  <TextInput
                    ref={unitsRef}
                    value={units}
                    onChangeText={(t) => setUnits(cleanNumber(t))}
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor={COLORS.textMuted}
                    selectTextOnFocus
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onSubmitEditing={onUnitsSubmit}
                    onFocus={() => setFocused("units")}
                    style={[
                      styles.input,
                      focused === "units" && styles.inputFocused,
                    ]}
                    testID="quick-qty-units-input"
                  />
                </View>

                <Text style={styles.operator}>×</Text>

                <View style={styles.field}>
                  <Text style={styles.label} numberOfLines={1}>
                    Price (₹)
                  </Text>
                  <TextInput
                    ref={priceRef}
                    value={price}
                    onChangeText={(t) => setPrice(cleanNumber(t))}
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor={COLORS.textMuted}
                    selectTextOnFocus
                    returnKeyType="done"
                    onSubmitEditing={submit}
                    onFocus={() => setFocused("price")}
                    style={[
                      styles.input,
                      focused === "price" && styles.inputFocused,
                    ]}
                    testID="quick-qty-price-input"
                  />
                             </View>
              </View>
) : (
  <View>
    {/* Measurement / Direct Quantity */}
    <View style={styles.row}>
      <View style={styles.field}>
        <Text style={styles.label}>
          Quantity ({isMeasurementMode ? selectedUnit : baseUOM})
        </Text>

        <TextInput
          ref={quantityRef}
          value={quantity}
          onChangeText={(t) =>
            setQuantity(
              isMeasurementMode
                ? cleanNumber(t)
                : t.replace(/[^0-9]/g, "")
            )
          }
          keyboardType={
            isMeasurementMode
              ? "decimal-pad"
              : "number-pad"
          }
          placeholder="0"
          placeholderTextColor={COLORS.textMuted}
          selectTextOnFocus
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() =>
            priceRef.current?.focus()
          }
          onFocus={() => setFocused("quantity")}
          style={[
            styles.input,
            focused === "quantity" &&
              styles.inputFocused,
          ]}
          testID="quick-qty-quantity-input"
        />
      </View>

      {/* Measurement unit selector */}
      {isMeasurementMode && (
        <View style={styles.measurementSelector}>
          {measurementOptions.map((item) => {
            const selected = selectedUnit === item;

            return (
              <Pressable
                key={item}
                onPress={() => handleUnitChange(item)}
                style={[
                  styles.measurementOption,
                  selected &&
                    styles.measurementOptionSelected,
                ]}
              >
                <Text
                  style={[
                    styles.measurementOptionText,
                    selected &&
                      styles.measurementOptionTextSelected,
                  ]}
                >
                  {item}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      <Text style={styles.operator}>×</Text>

      {/* Price always per base unit */}
      <View style={styles.field}>
        <Text style={styles.label}>
          Price (₹/{baseUOM})
        </Text>

        <TextInput
          ref={priceRef}
          value={price}
          onChangeText={(t) =>
            setPrice(cleanNumber(t))
          }
          keyboardType="decimal-pad"
          placeholder="0"
          placeholderTextColor={COLORS.textMuted}
          selectTextOnFocus
          returnKeyType="done"
          onSubmitEditing={submit}
          onFocus={() => setFocused("price")}
          style={[
            styles.input,
            focused === "price" &&
              styles.inputFocused,
          ]}
          testID="quick-qty-price-input"
        />
      </View>
    </View>

    {/* Quick measurement presets */}
    {isMeasurementMode && presets.length > 0 && (
      <View style={styles.presetsContainer}>
        <Text style={styles.label}>
          Quick Quantity
        </Text>

        <View style={styles.presetsRow}>
          {presets.map((preset) => {
            const selected =
              selectedUnit === preset.unit &&
              quantityNum === preset.qty;

            return (
              <Pressable
                key={preset.label}
                onPress={() => {
                  setSelectedUnit(preset.unit);
                  setQuantity(String(preset.qty));
                }}
                style={[
                  styles.presetButton,
                  selected &&
                    styles.presetButtonSelected,
                ]}
              >
                <Text
                  style={[
                    styles.presetButtonText,
                    selected &&
                      styles.presetButtonTextSelected,
                  ]}
                >
                  {preset.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    )}
  </View>
)}
            </View>
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.navyDeep,
  },

  // ── Header (same as Customer Search / Transportation) ──
  header: {
    height: 64,
    backgroundColor: COLORS.navy,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.lg,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    marginRight: SPACING.md,
  },
  headerTitle: {
    flex: 1,
    color: COLORS.textOnDark,
    fontSize: 19,
    fontWeight: "700",
  },
  headerAction: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  headerActionOff: { opacity: 0.4 },
  headerActionText: {
    color: COLORS.textOnDark,
    fontSize: 16,
    fontWeight: "700",
  },

  // ── Body ──
  body: {
    flex: 1,
    backgroundColor: COLORS.card,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.xxl,
  },
  centerCol: {
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
  },

  productName: {
    fontSize: 21,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },

  // ── Totals (top, where list price used to be) ──
  totalsRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginTop: SPACING.sm,
    marginBottom: SPACING.xl,
    paddingVertical: SPACING.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.divider,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.divider,
  },
  totalCol: {
    flex: 1,
  },
  totalColRight: {
    alignItems: "flex-end",
  },
  totalLabel: {
    fontSize: 14,
    color: COLORS.textMuted,
    marginBottom: 2,
  },
  totalValueSm: {
    fontSize: 22,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },
  totalValue: {
    fontSize: 26,
    fontWeight: "800",
    color: COLORS.blue,
  },

  // ── Inputs (all three on one row) ──
  row: {
    flexDirection: "row",
    alignItems: "flex-end",
  },
  field: { flex: 1 },
  label: {
    fontSize: 14,
    color: COLORS.textMuted,
    marginBottom: 2,
  },
  input: {
    fontSize: 22,
    fontWeight: "700",
    color: COLORS.textPrimary,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1.5,
    borderBottomColor: COLORS.divider,
  },
  inputFocused: { borderBottomColor: COLORS.blue },
  operator: {
    fontSize: 22,
    color: COLORS.textMuted,
    marginHorizontal: SPACING.sm,
    paddingBottom: SPACING.sm + 4,
  },
  // ── Measurement unit selector ──

measurementSelector: {
  flexDirection: "row",
  borderWidth: 1,
  borderColor: COLORS.divider,
  borderRadius: 8,
  overflow: "hidden",
  marginLeft: SPACING.sm,
  marginBottom: 4,
},

measurementOption: {
  paddingHorizontal: 14,
  paddingVertical: 12,
  backgroundColor: COLORS.card,
  alignItems: "center",
  justifyContent: "center",
},

measurementOptionSelected: {
  backgroundColor: COLORS.navy,
},

measurementOptionText: {
  fontSize: 15,
  fontWeight: "600",
  color: COLORS.textPrimary,
},

measurementOptionTextSelected: {
  color: COLORS.textOnDark,
},

// ── Quick measurement presets ──

presetsContainer: {
  marginTop: SPACING.xl,
},

presetsRow: {
  flexDirection: "row",
  flexWrap: "wrap",
  gap: 8,
  marginTop: SPACING.sm,
},

presetButton: {
  paddingHorizontal: 18,
  paddingVertical: 12,
  borderWidth: 1,
  borderColor: COLORS.divider,
  borderRadius: 8,
  backgroundColor: COLORS.card,
  minWidth: 65,
  alignItems: "center",
},

presetButtonSelected: {
  borderColor: COLORS.navy,
  backgroundColor: COLORS.navy,
},

presetButtonText: {
  fontSize: 16,
  fontWeight: "600",
  color: COLORS.textPrimary,
},

presetButtonTextSelected: {
  color: COLORS.textOnDark,
},
});