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
} from "react-native";
import { COLORS, SPACING, RADIUS } from "./Colors";
import { useAuth } from "../context/AuthContext";
import { getLineDiscount } from "../utils/itemDiscount";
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
const showBags = company?.show_bags_units !== false;
const allowDiscount =
  company?.allow_item_wise_discount === true && !isReturnMode;
const [discountType, setDiscountType] = useState("amount");
const [discountValue, setDiscountValue] = useState("");
const [bags, setBags] = useState("0");
const [units, setUnits] = useState("0");
const [qty, setQty] = useState("1");
const [price, setPrice] = useState("0");
const [description, setDescription] = useState("");
useEffect(() => {
  if (!visible || !item) return;
  setBags(String(item.bags ?? 0));
  setUnits(
    String(
      showBags
        ? item.units_per_bag ?? 0
        : Number(item.qty) || Number(item.units_per_bag) || 1
    )
  );
  setDiscountType(item.discount_type || "amount");
setDiscountValue(item.discount_value ? String(item.discount_value) : "");
  setQty(String(item.qty ?? 1));
  setPrice(String(item.price ?? 0));
  setDescription(item.description ?? item.note ?? "");
}, [visible, item?.id, showBags]);

  if (!item) return null;
  const itemName = item.name || item.product || item.product_name || "Item";

const stepValue = (setter, delta) => {
  setter((value) => {
    const next = Math.max(0, (parseFloat(value) || 0) + delta);
    return String(Math.round(next * 100) / 100);
  });
};

// Live preview, using the values currently typed in the modal
const previewQty = isCalculatorMode
  ? parseFloat(qty) || 0
  : showBags
    ? (parseFloat(bags) || 0) * (parseFloat(units) || 0)
    : parseFloat(units) || 0;

const preview = {
  qty: previewQty,
  price: parseFloat(price) || 0,
  discount_type: discountType,
  discount_value: parseFloat(discountValue) || 0,
};
const previewGross = preview.qty * preview.price;
const previewDiscount = getLineDiscount(preview);

const handleApply = () => {
  const discountFields = allowDiscount
    ? { discount_type: discountType, discount_value: preview.discount_value }
    : {};

  onApply?.({
    bags: isCalculatorMode ? null : showBags ? parseFloat(bags) || 0 : 0,
    units: isCalculatorMode ? null : parseFloat(units) || 0,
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
      <Text style={styles.label}>Units</Text>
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
            setUnits(text.replace(/[^0-9.]/g, ""))
          }
          keyboardType="numeric"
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
                  {isCalculatorMode ? "Rate (₹)" : "Price (₹)"}
                </Text>
                <TextInput
                  style={styles.underlineInput}
                  value={price}
                  onChangeText={(text) => setPrice(text.replace(/[^0-9.]/g, ""))}
                  keyboardType="numeric"
                />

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
});