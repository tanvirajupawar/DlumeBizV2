// src/components/ManageCartItemModal.js
import React, { useEffect, useState } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
  Alert,
} from "react-native";
import { COLORS, SPACING, RADIUS } from "./Colors";
import { useAuth } from "../context/AuthContext";
import { getLineDiscount } from "../utils/itemDiscount";
import {
  QUANTITY_MODE,
  getProductUOM,
  getQuantityMode,
  getMeasurementOptions,
  getBaseQuantity,
  convertQuantity,
} from "../utils/quantityUtils";
import { SafeAreaView } from "react-native-safe-area-context";

/**
 * Full-screen modal matching Zoho's "Manage Cart Item":
 *   dark header: Manage Cart Item (title only)
 *   item row: avatar + name
 *   Quantity: [ - ] [ input ] [ + ]
 *   Price (₹): underline input
 *   Description: underline input
 *   [ Cancel ] [ Apply ]  <- side by side, right below Description
 *
 * Content is capped at MAX_CONTENT_WIDTH and centered horizontally so it
 * doesn't stretch edge-to-edge on wide/tablet screens. The whole screen
 * sits inside a SafeAreaView, and the form body is a ScrollView inside a
 * KeyboardAvoidingView so the Description field (and the buttons right
 * after it) scroll into view above the keyboard instead of being hidden
 * behind it.
 *
 * Props:
 *   visible  — bool
 *   item     — { id, name, qty, price, description? } or null (modal renders nothing if null)
 *   onClose  — called on Cancel / hardware back
 *   onApply  — called with { qty, price, description } (numbers for qty/price) on Apply
 */
const MAX_CONTENT_WIDTH = 720;

export default function ManageCartItemModal({
  visible,
  item,
  onClose,
  onApply,
  isCalculatorMode = false,
  isReturnMode = false,
}) {
const { company } = useAuth();

const baseUOM = getProductUOM(item);

const quantityMode = getQuantityMode(
  item,
  company?.show_bags_units !== false
);

const showBags =
  !isCalculatorMode &&
  quantityMode === QUANTITY_MODE.BAGS_UNITS;

const isMeasurementMode =
  !isCalculatorMode &&
  quantityMode === QUANTITY_MODE.MEASUREMENT;

const isDirectMode =
  !isCalculatorMode &&
  quantityMode === QUANTITY_MODE.DIRECT;

const measurementOptions =
  getMeasurementOptions(baseUOM);
const allowDiscount =
  company?.allow_item_wise_discount === true && !isReturnMode;
const [discountType, setDiscountType] = useState("amount");
const [discountValue, setDiscountValue] = useState("");
const [bags, setBags] = useState("0");
const [units, setUnits] = useState("0");
const [qty, setQty] = useState("1");
const [measurementQty, setMeasurementQty] = useState("1");

const [selectedUnit, setSelectedUnit] = useState(baseUOM);
const [price, setPrice] = useState("0");
const [description, setDescription] = useState("");
useEffect(() => {
  if (!visible || !item) return;

  const existingQty = Number(item.qty) || 0;
  const existingUnits = Number(item.units_per_bag) || 0;

  const hasBagBreakdown =
    Number(item.bags) > 0 && existingUnits > 0;

  setBags(
    String(
      showBags
        ? hasBagBreakdown
          ? item.bags
          : 1
        : 0
    )
  );

  setUnits(
    String(
      showBags && hasBagBreakdown
        ? existingUnits
        : existingQty
    )
  );

  setQty(String(item.qty ?? 1));

  // Initialize measurement quantity
  const smallerUnits = {
    KG: "G",
    L: "ML",
    M: "CM",
  };

  const initialUnit =
    existingQty > 0 &&
    existingQty < 1 &&
    smallerUnits[baseUOM]
      ? smallerUnits[baseUOM]
      : baseUOM;

  setSelectedUnit(initialUnit);

  setMeasurementQty(
    String(
      Number(
        convertQuantity(
          existingQty,
          baseUOM,
          initialUnit
        ).toFixed(6)
      )
    )
  );

  setDiscountType(item.discount_type || "amount");

  setDiscountValue(
    item.discount_value
      ? String(item.discount_value)
      : ""
  );

  setPrice(String(item.price ?? 0));

  setDescription(
    item.description ?? item.note ?? ""
  );

}, [visible, item, showBags, baseUOM]);

  if (!item) return null;
  const itemName = item.name || item.product || item.product_name || "Item";

const stepValue = (setter, delta) => {
  setter((value) => {
    const next = Math.max(0, (parseFloat(value) || 0) + delta);
    return String(Math.round(next * 100) / 100);
  });
};

const cleanDecimal = (value) => {
  const cleaned = value.replace(/[^0-9.]/g, "");
  const parts = cleaned.split(".");

  return parts.length > 1
    ? `${parts[0]}.${parts.slice(1).join("")}`
    : cleaned;
};

const handleUnitChange = (nextUnit) => {
  if (nextUnit === selectedUnit) return;

  if (measurementQty.trim() === "") {
    setSelectedUnit(nextUnit);
    return;
  }

  const converted = convertQuantity(
    Number(measurementQty) || 0,
    selectedUnit,
    nextUnit
  );

  setMeasurementQty(
    String(Number(converted.toFixed(6)))
  );

  setSelectedUnit(nextUnit);
};

const handleMeasurementPreset = (value, unit) => {
  setMeasurementQty(String(value));
  setSelectedUnit(unit);
};

const measurementPresets =
  measurementOptions.includes("KG")
    ? [
        { value: 100, unit: "G" },
        { value: 250, unit: "G" },
        { value: 500, unit: "G" },
        { value: 750, unit: "G" },
        { value: 1, unit: "KG" },
        { value: 2, unit: "KG" },
        { value: 5, unit: "KG" },
        { value: 10, unit: "KG" },
      ]
    : measurementOptions.includes("L")
      ? [
          { value: 100, unit: "ML" },
          { value: 250, unit: "ML" },
          { value: 500, unit: "ML" },
          { value: 750, unit: "ML" },
          { value: 1, unit: "L" },
          { value: 2, unit: "L" },
          { value: 5, unit: "L" },
        ]
      : measurementOptions.includes("M")
        ? [
            { value: 25, unit: "CM" },
            { value: 50, unit: "CM" },
            { value: 1, unit: "M" },
            { value: 2, unit: "M" },
            { value: 5, unit: "M" },
          ]
        : [];

// Live preview, using the values currently typed in the modal
const previewQty = isCalculatorMode
  ? parseFloat(qty) || 0
  : isMeasurementMode
    ? Number(
        getBaseQuantity(
          item,
          Number(measurementQty) || 0,
          measurementOptions.includes(selectedUnit)
            ? selectedUnit
            : baseUOM
        ).toFixed(6)
      )
    : showBags
      ? (parseFloat(bags) || 0) *
        (parseFloat(units) || 0)
      : Number(units) || 0;

const preview = {
  qty: previewQty,
  price: parseFloat(price) || 0,
  discount_type: discountType,
  discount_value: parseFloat(discountValue) || 0,
};
const previewGross = preview.qty * preview.price;
const previewDiscount = getLineDiscount(preview);

const handleApply = () => {
  if (
    !Number.isFinite(previewQty) ||
    previewQty <= 0
  ) {
    Alert.alert(
      "Invalid Quantity",
      "Please enter a valid quantity."
    );
    return;
  }

  if (
    price.trim() === "" ||
    !Number.isFinite(Number(price)) ||
    Number(price) < 0
  ) {
    Alert.alert(
      "Invalid Price",
      "Please enter a valid price."
    );
    return;
  }

  if (
    isDirectMode &&
    !Number.isInteger(previewQty)
  ) {
    Alert.alert(
      "Invalid Quantity",
      "Please enter a whole number."
    );
    return;
  }

  const discountFields = allowDiscount
    ? {
        discount_type: discountType,
        discount_value: preview.discount_value,
      }
    : {};

  onApply?.({
    bags: isCalculatorMode
      ? null
      : showBags
        ? parseFloat(bags) || 0
        : 0,

    units: isCalculatorMode
      ? null
      : showBags
        ? parseFloat(units) || 0
        : previewQty,

    qty: previewQty,
    price: preview.price,
    description,

    ...discountFields,
  });
};


const initial = itemName.trim().charAt(0).toUpperCase() || "?";
  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      testID="manage-cart-item-modal"
    >
    <SafeAreaView
  style={styles.safe}
  edges={["top", "bottom"]}
  testID="manage-cart-safe-area"
>
        <View style={styles.header}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Manage Cart Item
          </Text>
            </View>

     <KeyboardAvoidingView
  style={{ flex: 1, backgroundColor: COLORS.card }}
  behavior="padding"
  keyboardVerticalOffset={0}
>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.itemRow}>
              <View style={styles.centerCol}>
                <View style={styles.itemRowInner}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>{initial}</Text>
                  </View>
                 <Text style={styles.itemName}>{itemName}</Text>
                </View>
              </View>
            </View>

            <View style={styles.bodyWrap}>
              <View style={styles.centerCol}>
           
{isCalculatorMode ? (
  <View style={styles.bagUnitColumn}>
    <Text style={styles.label}>Quantity</Text>

    <View style={styles.counterRow}>
      <Pressable
        style={styles.counterBtn}
        onPress={() => stepValue(setQty, -1)}
      >
        <Text style={styles.counterBtnText}>−</Text>
      </Pressable>

      <TextInput
        style={styles.counterInput}
        value={qty}
        onChangeText={(text) =>
          setQty(text.replace(/[^0-9.]/g, ""))
        }
        keyboardType="numeric"
      />

      <Pressable
        style={styles.counterBtn}
        onPress={() => stepValue(setQty, 1)}
      >
        <Text style={styles.counterBtnText}>+</Text>
      </Pressable>
    </View>
  </View>
) : isMeasurementMode ? (
  <View>
    <Text style={styles.label}>
      Quantity
    </Text>

    <TextInput
      style={styles.measurementInput}
      value={measurementQty}
      onChangeText={(text) =>
        setMeasurementQty(cleanDecimal(text))
      }
      keyboardType="decimal-pad"
      placeholder="0"
    />

    {/* MEASUREMENT UNIT SELECTOR */}
    <View style={styles.measurementSelector}>
      {measurementOptions.map((unit) => {
        const selected = selectedUnit === unit;

        return (
          <Pressable
            key={unit}
            onPress={() => handleUnitChange(unit)}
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
              {unit}
            </Text>
          </Pressable>
        );
      })}
    </View>

    {/* QUICK QUANTITY PRESETS */}
    <View style={styles.presetsRow}>
      {measurementPresets.map((preset) => {
        const selected =
          selectedUnit === preset.unit &&
          Number(measurementQty) === preset.value;

        return (
          <Pressable
            key={`${preset.value}-${preset.unit}`}
            onPress={() =>
              handleMeasurementPreset(
                preset.value,
                preset.unit
              )
            }
            style={[
              styles.presetButton,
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
              {preset.value} {preset.unit}
            </Text>
          </Pressable>
        );
      })}
    </View>

    <Text style={styles.measurementSummary}>
      Total Quantity: {previewQty} {baseUOM}
    </Text>
  </View>
) : (
  <View style={styles.bagsUnitsRow}>

  
    {/* BAGS */}
      {showBags && (
    <View style={styles.bagUnitColumn}>
      <Text style={styles.label}>Bags</Text>
      <View style={styles.counterRow}>
        <Pressable
          style={styles.counterBtn}
          onPress={() => stepValue(setBags, -1)}
        >
          <Text style={styles.counterBtnText}>−</Text>
        </Pressable>

        <TextInput
          style={styles.counterInput}
          value={bags}
          onChangeText={(text) =>
            setBags(text.replace(/[^0-9.]/g, ""))
          }
          keyboardType="numeric"
        />

        <Pressable
          style={styles.counterBtn}
          onPress={() => stepValue(setBags, 1)}
        >
          <Text style={styles.counterBtnText}>+</Text>
        </Pressable>
      </View>
    </View>
    )}

    {/* UNITS */}
    <View style={styles.bagUnitColumn}>
   <Text style={styles.label}>
  {isDirectMode
    ? `Quantity (${baseUOM})`
    : "Units"}
</Text>
      <View style={styles.counterRow}>
        <Pressable
          style={styles.counterBtn}
          onPress={() => stepValue(setUnits, -1)}
        >
          <Text style={styles.counterBtnText}>−</Text>
        </Pressable>

        <TextInput
          style={styles.counterInput}
          value={units}
         onChangeText={(text) =>
  setUnits(
    isDirectMode
      ? text.replace(/[^0-9]/g, "")
      : text.replace(/[^0-9.]/g, "")
  )
}
keyboardType={
  isDirectMode ? "number-pad" : "numeric"
}
        />

        <Pressable
          style={styles.counterBtn}
          onPress={() => stepValue(setUnits, 1)}
        >
          <Text style={styles.counterBtnText}>+</Text>
        </Pressable>
      </View>
    </View>
  </View>
)}

                             {/* PRICE */}
                <Text style={[styles.label, { marginTop: SPACING.xl }]}>
                {isCalculatorMode
  ? "Rate (₹)"
  : isMeasurementMode
    ? `Price / ${baseUOM} (₹)`
    : "Price (₹)"}
                </Text>
                <TextInput
                  style={styles.underlineInput}
                  value={price}
                onChangeText={(text) => setPrice(cleanDecimal(text))}
                  keyboardType="numeric"
                />


                {isMeasurementMode && (
  <View style={styles.amountPreview}>
    <Text style={styles.amountPreviewLabel}>
      Total Amount
    </Text>

    <Text style={styles.amountPreviewValue}>
      ₹{previewGross.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}
    </Text>
  </View>
)}

                {/* DISCOUNT */}
                {allowDiscount && (
                  <View style={{ marginTop: SPACING.xl }}>
                    <Text style={styles.label}>Discount</Text>
                    <View style={styles.discountRow}>
                      {[["amount", "₹"], ["percent", "%"]].map(([type, symbol]) => (
                        <Pressable
                          key={type}
                          onPress={() => {
                            setDiscountType(type);
                            setDiscountValue("");
                          }}
                          style={[styles.typeBtn, discountType === type && styles.typeBtnActive]}
                        >
                          <Text style={[styles.typeText, discountType === type && styles.typeTextActive]}>
                            {symbol}
                          </Text>
                        </Pressable>
                      ))}
                      <TextInput
                        style={[styles.underlineInput, { flex: 1 }]}
                        value={discountValue}
                        onChangeText={(text) => {
                          const cleaned = text.replace(/[^0-9.]/g, "");
                          const tooHigh = discountType === "percent" && Number(cleaned) > 100;
                          setDiscountValue(tooHigh ? "100" : cleaned);
                        }}
                        keyboardType="numeric"
                        placeholder="0"
                        placeholderTextColor={COLORS.textMuted}
                      />
                    </View>

                    <Text style={styles.discountSummary}>
                      ₹{previewGross.toFixed(2)} − ₹{previewDiscount.toFixed(2)} = ₹
                      {(previewGross - previewDiscount).toFixed(2)}
                    </Text>
                  </View>
                )}

                <Text style={[styles.label, { marginTop: SPACING.xl }]}>
                  Description
                </Text>
                <TextInput
                  style={[styles.underlineInput, styles.descriptionInput]}
                  value={description}
                  onChangeText={setDescription}
                  placeholder="Add Description"
                  placeholderTextColor={COLORS.textMuted ?? "#9AA3AF"}
                  multiline
                  testID="manage-cart-description-input"
                />

                <View style={styles.buttonsRow}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.cancelBtn,
                      pressed && styles.cancelBtnPressed,
                    ]}
                    onPress={onClose}
                    testID="manage-cart-cancel"
                  >
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.applyBtn,
                      pressed && styles.applyBtnPressed,
                    ]}
                    onPress={handleApply}
                    testID="manage-cart-apply"
                  >
                    <Text style={styles.applyBtnText}>Apply</Text>
                  </Pressable>
                </View>

                {/* breathing room so buttons clear the keyboard when scrolled */}
                <View style={{ height: 40 }} />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: "#242E43",
  },
  header: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#242E43",
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  headerTitle: {
    color: "#FFFFFF",
    fontSize: 21,
    fontWeight: "700",
  },

  scrollContent: {
    flexGrow: 1,
  },

  /* centers content in a max-width column, like the reference screenshot */
  centerCol: {
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
  },

  itemRow: {
    backgroundColor: COLORS.chipBg,
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.lg,
  },
  itemRowInner: {
    flexDirection: "row",
    alignItems: "center",
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.sm,
    backgroundColor: "#E3E7EF",
    alignItems: "center",
    justifyContent: "center",
    marginRight: SPACING.md,
  },
  avatarText: {
    fontSize: 21,
    color: COLORS.textMuted,
    fontWeight: "600",
  },
  itemName: {
    fontSize: 21,
    fontWeight: "600",
    color: COLORS.textPrimary,
  },

  bodyWrap: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.xl,
  },
  label: {
    fontSize: 18,
    fontWeight: "700",
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
  qtyRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  stepBtn: {
    width: 60,
    height: 52,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  stepBtnText: {
    fontSize: 22,
    fontWeight: "600",
    color: COLORS.primary,
  },
  qtyInput: {
    flex: 1,
    height: 52,
    marginHorizontal: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.divider,
    fontSize: 21,
    color: COLORS.textPrimary,
  },
  underlineInput: {
    fontSize: 21,
    color: COLORS.textPrimary,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.divider ?? "#E2E5EA",
    paddingVertical: SPACING.md,
  },
  descriptionInput: {
    minHeight: 48,
    textAlignVertical: "top",
  },

  buttonsRow: {
    flexDirection: "row",
    marginTop: SPACING.xl,
  },
  cancelBtn: {
    flex: 1,
    height: 52,
    borderRadius: RADIUS.md ?? 8,
    borderWidth: 1,
    borderColor: COLORS.divider ?? "#E2E5EA",
    alignItems: "center",
    justifyContent: "center",
  },
  cancelBtnPressed: {
    backgroundColor: COLORS.chipBg ?? "#F0F2F5",
  },
  cancelBtnText: {
    color: COLORS.textPrimary,
    fontSize: 20,
    fontWeight: "700",
  },
  applyBtn: {
    flex: 1,
    height: 52,
    marginLeft: SPACING.md ?? 12,
    borderRadius: RADIUS.md ?? 8,
    backgroundColor: COLORS.primary ?? "#3D6BF0",
    alignItems: "center",
    justifyContent: "center",
  },
  applyBtnPressed: {
    opacity: 0.9,
  },
  applyBtnText: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "700",
  },
  bagsUnitsRow: {
  flexDirection: "row",
  gap: SPACING.lg,
},

bagUnitColumn: {
  flex: 1,
},

counterRow: {
  flexDirection: "row",
  alignItems: "center",
},

counterBtn: {
  width: 42,
  height: 48,
  borderRadius: RADIUS.md,
  borderWidth: 1,
  borderColor: COLORS.primary,
  alignItems: "center",
  justifyContent: "center",
},

counterBtnText: {
  fontSize: 23,
  fontWeight: "600",
  color: COLORS.primary,
},

counterInput: {
  flex: 1,
  minWidth: 0,
  height: 48,
  marginHorizontal: 5,
  borderRadius: RADIUS.md,
  borderWidth: 1,
  borderColor: COLORS.divider,
  fontSize: 18,
  color: COLORS.textPrimary,
  textAlign: "center",
  paddingHorizontal: 2,
},
discountRow: { flexDirection: "row", alignItems: "center", gap: SPACING.sm },
typeBtn: {
  width: 52,
  height: 44,
  borderRadius: RADIUS.md,
  borderWidth: 1,
  borderColor: COLORS.primary,
  alignItems: "center",
  justifyContent: "center",
},
typeBtnActive: { backgroundColor: COLORS.primary },
typeText: { fontSize: 19, fontWeight: "700", color: COLORS.primary },
typeTextActive: { color: "#FFFFFF" },
discountSummary: {
  marginTop: SPACING.sm,
  fontSize: 16,
  color: COLORS.textMuted,
  textAlign: "right",
},
measurementInput: {
  height: 52,
  borderWidth: 1,
  borderColor: COLORS.divider,
  borderRadius: RADIUS.md,
  fontSize: 24,
  fontWeight: "600",
  color: COLORS.textPrimary,
  textAlign: "center",
  paddingHorizontal: SPACING.md,
},

measurementSelector: {
  flexDirection: "row",
  gap: SPACING.sm,
  marginTop: SPACING.md,
},

measurementOption: {
  flex: 1,
  height: 44,
  borderWidth: 1,
  borderColor: COLORS.primary,
  borderRadius: RADIUS.md,
  justifyContent: "center",
  alignItems: "center",
},

measurementOptionSelected: {
  backgroundColor: COLORS.primary,
  borderColor: COLORS.primary,
},

measurementOptionText: {
  fontSize: 16,
  fontWeight: "600",
  color: COLORS.primary,
},

measurementOptionTextSelected: {
  color: "#FFFFFF",
},

presetsRow: {
  flexDirection: "row",
  flexWrap: "wrap",
  gap: SPACING.sm,
  marginTop: SPACING.md,
},

presetButton: {
  minWidth: 80,
  paddingHorizontal: SPACING.md,
  paddingVertical: SPACING.sm,
  borderWidth: 1,
  borderColor: COLORS.divider,
  borderRadius: RADIUS.md,
  alignItems: "center",
  justifyContent: "center",
},

measurementSummary: {
  fontSize: 16,
  fontWeight: "600",
  color: COLORS.textSecondary,
  marginTop: SPACING.md,
},

amountPreview: {
  flexDirection: "row",
  justifyContent: "space-between",
  alignItems: "center",
  backgroundColor: COLORS.chipBg,
  borderRadius: RADIUS.md,
  padding: SPACING.md,
  marginTop: SPACING.md,
},

amountPreviewLabel: {
  fontSize: 16,
  fontWeight: "600",
  color: COLORS.textSecondary,
},

amountPreviewValue: {
  fontSize: 22,
  fontWeight: "700",
  color: COLORS.textPrimary,
},
});