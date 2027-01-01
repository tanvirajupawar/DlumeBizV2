// src/screens/ProductCatalog/ProductFormScreen.js
import React, { useState, useCallback, useRef, useEffect } from "react";
import {
  View,
  Text,
    Modal,
  TextInput,
  Pressable,
  ScrollView,
  Switch,
  StyleSheet,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  Image,
  Alert,
  ActivityIndicator,
  UIManager,
  findNodeHandle,
  Keyboard,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

// Reuse the dropdown + sheet already built for this purpose.
import { CategoryDropdown } from "./ProductCatalogScreen";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import { COLORS, SPACING, RADIUS } from "../../components/Colors";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  UOM_OPTIONS,
  normalizeUOM,
  isMeasurementUnit,
} from "../../utils/quantityUtils";

const MAX_CONTENT_WIDTH = 720;

const emptyForm = {
  product: "",
  barcode: "",
  image: "",
  type: "",
  size: "",
  hsn: "",
  purchase_price: "",
  mrp: "",
  opening_stock: "",   // only used when creating
  unit: "PCS",
  barcode_qty: "",
  is_active: true,
};

const buildInitialForm = (product) => {
  if (!product) return emptyForm;
  return {
    product: product.product ?? "",
    barcode: product.barcode ?? "",
    image: product.image ?? "",
    type: product.type ?? "",
    size: product.size ?? "",
    hsn: product.hsn ?? "",
    purchase_price:
      product.purchase_price != null ? String(product.purchase_price) : "",
    mrp: product.mrp != null ? String(product.mrp) : "",
    opening_stock: "", // not edited after creation
    unit: normalizeUOM(product.unit),
    barcode_qty:
      product.barcode_qty != null ? String(product.barcode_qty) : "",
    is_active: product.is_active ?? true,
  };
};

function FormField({
  label,
  required,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  error,
  onFocus,
  editable = true,
  hint,
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={styles.required}> *</Text> : null}
      </Text>
      <View
        style={[
          !editable && styles.inputDisabledWrap,
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={COLORS.textMuted}
          keyboardType={keyboardType}
          editable={editable}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={() => setFocused(false)}
          style={[
            styles.input,
            !editable && styles.inputDisabled,
            {
              borderBottomColor: error
                ? COLORS.danger
                : focused
                ? COLORS.blue
                : editable
                ? COLORS.divider
                : "transparent",
            },
          ]}
        />
      </View>
      {!!hint && !error && <Text style={styles.hintText}>{hint}</Text>}
      {!!error && <Text style={styles.errorText}>{error}</Text>}
    </View>
  );
}

const ProductFormScreen = ({
  product = null,
  categories = [],
  initialCategoryId = "",
  onSave,
  onCancel,
  loading: loadingParam = false,
  posQuickAdd = false,
}) => {
  const scrollRef = useRef(null);

  const isEditing = !!product;

  const [form, setForm] = useState(() => buildInitialForm(product));
  const [uomModalVisible, setUomModalVisible] = useState(false);

const selectedUOM = normalizeUOM(form.unit);

const isMeasuredProduct = isMeasurementUnit(selectedUOM);

const selectedUOMLabel =
  UOM_OPTIONS.find((item) => item.value === selectedUOM)?.label ||
  selectedUOM;
  const [errors, setErrors] = useState({});
  const [categoryId, setCategoryId] = useState(
    product
      ? (product.category_id || product.category?._id || initialCategoryId || "")
      : initialCategoryId
  );
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Stock adjustment (edit mode only)
const [adjustQty, setAdjustQty] = useState("");
const [pendingAdjustment, setPendingAdjustment] = useState(0); // signed total, e.g. +5 or -3
const currentStock = Number(product?.stock) || 0;
const newTotalStock = currentStock + pendingAdjustment;

const applyAdjustment = (direction) => {
  const qty = Number(adjustQty);

  if (
    !adjustQty.trim() ||
    !Number.isFinite(qty) ||
    qty <= 0 ||
    (!isMeasuredProduct && !Number.isInteger(qty))
  ) {
    setErrors((prev) => ({
      ...prev,
      adjust: isMeasuredProduct
        ? "Enter a valid quantity greater than 0."
        : "Enter a whole number greater than 0.",
    }));
    return;
  }

  const delta = direction * qty;

  if (currentStock + pendingAdjustment + delta < 0) {
    setErrors((prev) => ({
      ...prev,
      adjust: "Stock can't go below 0.",
    }));
    return;
  }

  setPendingAdjustment((prev) => prev + delta);

  setAdjustQty("");

  setErrors((prev) => ({
    ...prev,
    adjust: null,
  }));
};

  const updateField = useCallback((field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => (prev[field] ? { ...prev, [field]: null } : prev));
  }, []);

  // Tracks whichever input is currently focused so the keyboard listener
  // below knows what to scroll to once the keyboard finishes animating.
  const focusedInputRef = useRef(null);

  const scrollFocusedInputIntoView = useCallback(() => {
    const target = focusedInputRef.current;
    const inputHandle = findNodeHandle(target);
    const scrollHandle = findNodeHandle(scrollRef.current);
    if (!target || !inputHandle || !scrollHandle) return;

    UIManager.measureLayout(
      inputHandle,
      scrollHandle,
      () => {
        // Measurement failed silently — not critical, just skip scrolling.
      },
      (x, y) => {
        scrollRef.current?.scrollTo({ y: Math.max(y - 20, 0), animated: true });
      }
    );
  }, []);

  // Fire the scroll exactly when the keyboard has finished showing, instead
  // of guessing with a fixed delay — avoids a second animation competing
  // with the keyboard's own show animation.
  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const subscription = Keyboard.addListener(showEvent, scrollFocusedInputIntoView);
    return () => subscription.remove();
  }, [scrollFocusedInputIntoView]);

  // Attach to onFocus on any TextInput inside the ScrollView.
  const handleFieldFocus = useCallback((event) => {
    focusedInputRef.current = event.target;
    // If the keyboard is already up (e.g. moving between fields), the
    // keyboardDidShow/keyboardWillShow event won't fire again, so scroll now.
    scrollFocusedInputIntoView();
  }, [scrollFocusedInputIntoView]);

  
const pickImage = async () => {
  const { status } =
    await ImagePicker.requestMediaLibraryPermissionsAsync();

  if (status !== "granted") {
    Alert.alert("Permission Required");
    return;
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: false,
    quality: 0.8,
  });

  if (result.canceled) return;

  try {
    setUploadingImage(true);

    const imageUri = result.assets[0].uri;

    // Convert to Base64
    const base64 = await FileSystem.readAsStringAsync(imageUri, {
      encoding: "base64",
    });

const authData = await AsyncStorage.getItem("dlumebiz_auth");
const parsedAuth = authData ? JSON.parse(authData) : null;
const accessToken = parsedAuth?.accessToken;

if (!accessToken) {
  throw new Error("Please login again. Access token not found.");
}

const response = await fetch(
  "https://back.dlumebiz.com/api/upload/product-image",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      image: `data:image/jpeg;base64,${base64}`,
    }),
  }
);

    const data = await response.json();

    if (!response.ok || !data.success || !data.image?.url) {
      throw new Error(data.message || "Image upload failed");
    }

    // Save only the permanent ImageKit URL
    updateField("image", data.image.url);

    Alert.alert("Success", "Image uploaded successfully.");
  } catch (err) {
    console.error("Product image upload error:", err);
    Alert.alert("Upload Failed", err.message || "Failed to upload image.");
  } finally {
    setUploadingImage(false);
  }
};


  const validate = () => {
    const nextErrors = {};
    if (!form.product || !form.product.trim()) {
      nextErrors.product = "Product name is required.";
    }
 
    if (form.purchase_price && isNaN(Number(form.purchase_price))) {
      nextErrors.purchase_price = "Must be a number.";
    }
 if (!form.mrp.trim()) {
  nextErrors.mrp = "MRP is required.";
} else if (
  !Number.isFinite(Number(form.mrp)) ||
  Number(form.mrp) <= 0
) {
  nextErrors.mrp = "Enter a valid MRP greater than 0.";
}
if (!isEditing && form.opening_stock.trim()) {
  const opening = Number(form.opening_stock);

  if (!Number.isFinite(opening) || opening < 0) {
    nextErrors.opening_stock =
      "Enter a valid stock quantity.";
  }
}

if (!UOM_OPTIONS.some((item) => item.value === selectedUOM)) {
  nextErrors.unit = "Select a valid unit of measurement.";
}
    if (form.barcode_qty && isNaN(Number(form.barcode_qty))) {
      nextErrors.barcode_qty = "Must be a number.";
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const selectedCategory = categories.find((c) => c._id === categoryId);

  const handleSave = async () => {
    if (uploadingImage) {
      Alert.alert("Please wait", "Image is still uploading.");
      return;
    }
    if (!validate()) return;

const payload = {
  product: form.product.trim(),
  barcode: form.barcode.trim(),
  image: form.image,
  type: form.type.trim(),
  size: form.size.trim(),
  hsn: form.hsn.trim(),
  purchase_price: form.purchase_price
    ? Number(form.purchase_price)
    : 0,
mrp: Number(form.mrp),

 unit: selectedUOM,
  barcode_qty: form.barcode_qty
    ? Number(form.barcode_qty)
    : 0,
  is_active: form.is_active,
};


// Stock is only set at creation. On edit we never send it, so the
// existing total stock can't be overwritten by the form.
if (!isEditing) {
  const opening = form.opening_stock ? Number(form.opening_stock) : 0;
  payload.opening_stock = opening;
  payload.stock = opening; // total starts equal to opening
}

// Edit mode: send only the change, never the absolute total.
if (isEditing && pendingAdjustment !== 0) {
  payload.stock_adjustment = pendingAdjustment;
}

// Only attach category when one is actually selected
if (categoryId) {
  payload.category_id = categoryId;
  payload.category =
    selectedCategory?.category ||
    selectedCategory?.category_name ||
    "";
}

    try {
      setSaving(true);
      if (onSave) {
        await onSave(payload);
      }
      if (onCancel) onCancel(); // return to the catalog tab on success
    } catch {
      // Caller's onSave shows its own error Alert; just stop here.
    } finally {
      setSaving(false);
    }
  };

  const isLoading = saving || loadingParam;
  const saveDisabled = isLoading || uploadingImage;

  const saveLabel = uploadingImage
    ? "Uploading..."
    : isLoading
    ? "Saving..."
    : "Save";

  return (
    <SafeAreaView style={styles.safe} testID="product-form-safe-area">
      {/* Header — matches CustomerFormScreen / CategoryModal exactly */}
      <View style={styles.header}>
        <Pressable
          onPress={onCancel}
          hitSlop={8}
          style={styles.headerIconBtn}
          testID="product-form-back-button"
        >
          <Ionicons name="arrow-back" size={24} color={COLORS.textOnDark} />
        </Pressable>
        <Text style={styles.headerTitle}>{product ? "Edit Product" : "New Product"}</Text>
        <Pressable
          onPress={handleSave}
          hitSlop={8}
          style={styles.saveBtn}
          disabled={saveDisabled}
          testID="product-form-save-button"
        >
          <Text style={[styles.saveText, saveDisabled && styles.saveTextDisabled]}>
            {saveLabel}
          </Text>
        </Pressable>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 24}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {/* Product Details */}
          <View style={styles.section}>
            <View style={styles.centerCol}>
          {!posQuickAdd && (
  <Text style={styles.sectionTitle}>Product Details</Text>
)}

              {/* Product Image — the only editable image surface in the app */}
          {!posQuickAdd && (
  <View style={styles.field}>
    <Text style={styles.label}>Product Image</Text>

    <Pressable
      style={styles.imagePicker}
      onPress={pickImage}
      disabled={uploadingImage}
    >
      {form.image ? (
        <Image source={{ uri: form.image }} style={styles.productImage} />
      ) : (
        <View style={styles.imagePlaceholder}>
          <Text style={styles.imagePlaceholderText}>
            Tap to select image
          </Text>
        </View>
      )}

      {uploadingImage && (
        <View style={styles.imageUploadingOverlay}>
          <ActivityIndicator size="small" color={COLORS.textOnDark} />
        </View>
      )}

      <View style={styles.imageEditBadge}>
        <Text style={styles.imageEditBadgeText}>Edit</Text>
      </View>
    </Pressable>
  </View>
)}
              {/* Category */}
              <View style={styles.field}>
               <Text style={styles.label}>
  Category
</Text>
             <CategoryDropdown
  categories={categories}
  value={categoryId}
  onChange={(id) => {
    setCategoryId(id);
    setErrors((prev) =>
      prev.category
        ? { ...prev, category: null }
        : prev
    );
  }}
/>
                {!!errors.category && (
                  <Text style={styles.errorText}>{errors.category}</Text>
                )}
              </View>

              <FormField
                label="Product Name"
                required
                value={form.product}
                onChangeText={(v) => updateField("product", v)}
                placeholder="e.g. Cotton Saree"
                onFocus={handleFieldFocus}
                error={errors.product}
              />

              <View style={styles.row}>
                <View style={styles.halfField}>
                  <FormField
                    label="Type"
                    value={form.type}
                    onChangeText={(v) => updateField("type", v)}
                    placeholder="e.g. Saree, Kurti"
                    onFocus={handleFieldFocus}
                  />
                </View>
                <View style={styles.halfField}>
                  <FormField
                    label="Size"
                    value={form.size}
                    onChangeText={(v) => updateField("size", v)}
                    placeholder="e.g. M, L, Free"
                    onFocus={handleFieldFocus}
                  />
                </View>
              </View>


{/* Unit of Measurement */}
<View style={styles.field}>
  <Text style={styles.label}>
    Unit of Measurement
    <Text style={styles.required}> *</Text>
  </Text>

  <Pressable
    disabled={isEditing}
    onPress={() => {
      Keyboard.dismiss();
      setUomModalVisible(true);
    }}
    style={[
      styles.uomDropdown,
      isEditing && styles.inputDisabledWrap,
    ]}
  >
    <Text style={styles.uomDropdownText}>
      {selectedUOMLabel}
    </Text>

    <Ionicons
      name={isEditing ? "lock-closed-outline" : "chevron-down"}
      size={22}
      color={COLORS.textMuted}
    />
  </Pressable>

  {isEditing && (
    <Text style={styles.hintText}>
      Unit of measurement cannot be changed after creation.
    </Text>
  )}

  {!!errors.unit && (
    <Text style={styles.errorText}>
      {errors.unit}
    </Text>
  )}
</View>
              

              {!posQuickAdd && (
  <View style={styles.row}>
    <View style={styles.halfField}>
      <FormField
        label="Barcode"
        value={form.barcode}
        onChangeText={(v) => updateField("barcode", v)}
        placeholder="Auto-generated"
        editable={false}
        hint="Auto-generated"
        onFocus={handleFieldFocus}
      />
    </View>

    <View style={styles.halfField}>
      <FormField
        label="HSN"
        value={form.hsn}
        onChangeText={(v) => updateField("hsn", v)}
        placeholder="HSN code"
        onFocus={handleFieldFocus}
      />
    </View>
  </View>
)}
            </View>
          </View>

      {/* Pricing & Stock */}
{posQuickAdd ? (
  <View style={styles.section}>
    <View style={styles.centerCol}>
<FormField
  label={
    isMeasuredProduct
      ? `MRP / ${selectedUOM}`
      : "MRP"
  }
  required
  value={form.mrp}
  onChangeText={(v) => updateField("mrp", v)}
  placeholder="0.00"
  keyboardType="decimal-pad"
  onFocus={handleFieldFocus}
  error={errors.mrp}
/>
    </View>
  </View>
) : (
  <>
    <View style={styles.sectionDivider} />

    <View style={styles.section}>
      <View style={styles.centerCol}>
        <Text style={styles.sectionTitle}>Pricing &amp; Stock</Text>

        <View style={styles.row}>
          <View style={styles.thirdField}>
            <FormField
           label={
  isMeasuredProduct
    ? `Purchase Price / ${selectedUOM}`
    : "Purchase Price"
}
              value={form.purchase_price}
              onChangeText={(v) => updateField("purchase_price", v)}
              placeholder="0.00"
              keyboardType="decimal-pad"
              onFocus={handleFieldFocus}
              error={errors.purchase_price}
            />
          </View>

          <View style={styles.thirdField}>
            <FormField
           label={
  isMeasuredProduct
    ? `MRP / ${selectedUOM}`
    : "MRP"
}
                required
              value={form.mrp}
              onChangeText={(v) => updateField("mrp", v)}
              placeholder="0.00"
              keyboardType="decimal-pad"
              onFocus={handleFieldFocus}
              error={errors.mrp}
            />
          </View>

       
{isEditing ? (
  <View style={styles.thirdField}>
 <FormField
 label={
  isMeasuredProduct
    ? `Total Stock (${selectedUOM})`
    : "Total Stock"
}
  value={String(newTotalStock)}
  editable={false}
  hint="Auto-updated"
/>
  </View>
) : (
  <View style={styles.thirdField}>
    <FormField
    label={
  isMeasuredProduct
    ? `Opening Stock (${selectedUOM})`
    : "Opening Stock"
}
      value={form.opening_stock}
      onChangeText={(v) => updateField("opening_stock", v)}
      placeholder="0"
    keyboardType={
  isMeasuredProduct ? "decimal-pad" : "number-pad"
}
      onFocus={handleFieldFocus}
      error={errors.opening_stock}
    />
  </View>
)}

        </View>
{isEditing && (
  <View style={styles.adjustCard}>
    <View style={styles.adjustHeader}>
      <Text style={styles.adjustTitle}>Adjust Stock</Text>
    <Text style={styles.adjustCurrent}>Current: {newTotalStock}</Text>
    </View>

    <TextInput
      style={styles.adjustInput}
      value={adjustQty}
      onChangeText={(v) => {
        setAdjustQty(v);
        if (errors.adjust) setErrors((prev) => ({ ...prev, adjust: null }));
      }}
  placeholder={
  isMeasuredProduct
    ? `Enter quantity (${selectedUOM})`
    : "Enter quantity"
}
placeholderTextColor={COLORS.textMuted}
keyboardType={
  isMeasuredProduct ? "decimal-pad" : "number-pad"
}
onFocus={handleFieldFocus}
    />

    <View style={styles.adjustBtnRow}>
      <Pressable
        style={({ pressed }) => [
          styles.adjustBtn,
          styles.adjustBtnSubtract,
          pressed && styles.adjustBtnPressed,
        ]}
        onPress={() => applyAdjustment(-1)}
        accessibilityLabel="Subtract stock"
      >
        <Ionicons name="remove-circle-outline" size={20} color={COLORS.danger} />
        <Text style={[styles.adjustBtnText, { color: COLORS.danger }]}>
          Subtract
        </Text>
      </Pressable>

      <Pressable
        style={({ pressed }) => [
          styles.adjustBtn,
          styles.adjustBtnAdd,
          pressed && styles.adjustBtnPressed,
        ]}
        onPress={() => applyAdjustment(1)}
        accessibilityLabel="Add stock"
      >
        <Ionicons name="add-circle-outline" size={20} color="#FFFFFF" />
        <Text style={[styles.adjustBtnText, { color: "#FFFFFF" }]}>Add</Text>
      </Pressable>
    </View>

    {!!errors.adjust && <Text style={styles.errorText}>{errors.adjust}</Text>}

  
  </View>
)}

        <View style={styles.row}>
          <View style={styles.halfField}>
            <FormField
              label="Barcode Qty"
              value={form.barcode_qty}
              onChangeText={(v) => updateField("barcode_qty", v)}
              placeholder="e.g. 1"
              keyboardType="number-pad"
              onFocus={handleFieldFocus}
              error={errors.barcode_qty}
            />
          </View>
        </View>

        <View style={styles.toggleRow}>
          <View>
            <Text style={styles.label}>Active</Text>
            <Text style={styles.toggleHint}>
              {form.is_active
                ? "Visible and sellable in POS"
                : "Hidden from POS"}
            </Text>
          </View>

          <Switch
            value={form.is_active}
            onValueChange={(v) => updateField("is_active", v)}
            trackColor={{
              false: COLORS.divider,
              true: COLORS.blue,
            }}
            thumbColor={form.is_active ? COLORS.card : "#F1F5F9"}
          />
        </View>
      </View>
    </View>
  </>
)}
 </ScrollView>
</KeyboardAvoidingView>

{/* Unit of Measurement Modal */}
<Modal
  visible={uomModalVisible}
  transparent
  animationType="fade"
  onRequestClose={() => setUomModalVisible(false)}
>
  <View style={styles.uomModalOverlay}>
    <Pressable
      style={StyleSheet.absoluteFillObject}
      onPress={() => setUomModalVisible(false)}
    />

    <View style={styles.uomModalCard}>
      <View style={styles.uomModalHeader}>
        <Text style={styles.uomModalTitle}>
          Unit of Measurement
        </Text>

        <Pressable
          hitSlop={10}
          onPress={() => setUomModalVisible(false)}
        >
          <Ionicons
            name="close"
            size={26}
            color={COLORS.textPrimary}
          />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {UOM_OPTIONS.map((item) => {
          const selected = selectedUOM === item.value;

          return (
            <Pressable
              key={item.value}
              style={[
                styles.uomOption,
                selected && styles.uomOptionSelected,
              ]}
              onPress={() => {
                updateField("unit", item.value);
                setUomModalVisible(false);
              }}
            >
              <Text
                style={[
                  styles.uomOptionText,
                  selected && styles.uomOptionTextSelected,
                ]}
              >
                {item.label}
              </Text>

              {selected && (
                <Ionicons
                  name="checkmark-circle"
                  size={24}
                  color={COLORS.blue}
                />
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  </View>
</Modal>

</SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.card,
  },

  // ── Header — matches CustomerFormScreen / CategoryModal ──
  header: {
    height: 72,
    paddingTop: 8,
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
  saveBtn: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  saveText: {
    color: COLORS.textOnDark,
    fontSize: 16,
    fontWeight: "700",
  },
  saveTextDisabled: {
    opacity: 0.5,
  },

  // ── Scroll / sections ──
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: SPACING.xxl,
  },
  section: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.xl,
  },
  centerCol: {
    width: "100%",
    maxWidth: MAX_CONTENT_WIDTH,
    alignSelf: "center",
  },
  sectionTitle: {
    fontSize: 21,
    fontWeight: "700",
    color: COLORS.textPrimary,
    marginBottom: SPACING.xl,
  },
  sectionDivider: {
    height: 8,
    backgroundColor: COLORS.bg,
  },

  // ── Fields ──
  field: {
    marginBottom: SPACING.xl,
  },
  row: {
    flexDirection: "row",
    gap: SPACING.lg,
  },
  halfField: {
    flex: 1,
  },
  thirdField: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    fontSize: 21,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
  required: {
    color: COLORS.danger,
  },
  input: {
    fontSize: 19,
    color: COLORS.textPrimary,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1.5,
  },
  inputDisabledWrap: {
    backgroundColor: "#F1F5F9",
    borderRadius: RADIUS.sm ?? 6,
    borderWidth: 1,
    borderColor: COLORS.divider,
    paddingHorizontal: SPACING.sm,
  },
  inputDisabled: {
    color: COLORS.textPrimary,
    fontWeight: "600",
    borderBottomWidth: 0,
  },
  hintText: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginTop: SPACING.xs,
  },
  errorText: {
    fontSize: 13,
    color: COLORS.danger,
    marginTop: SPACING.xs,
    fontWeight: "500",
  },

  // ── Active toggle ──
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#F8FAFC",
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    marginBottom: SPACING.md,
  },
  toggleHint: {
    fontSize: 14,
    color: COLORS.textMuted,
    marginTop: 2,
  },

  // ── Product image ──
  imagePicker: {
    width: 120,
    height: 120,
    borderRadius: RADIUS.md,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: COLORS.divider,
    backgroundColor: "#F8FAFC",
    position: "relative",
  },
  productImage: {
    width: "100%",
    height: "100%",
  },
  imagePlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  imagePlaceholderText: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: "center",
  },
  imageUploadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.35)",
    alignItems: "center",
    justifyContent: "center",
  },
  imageEditBadge: {
    position: "absolute",
    bottom: 4,
    right: 4,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  imageEditBadgeText: {
    color: COLORS.textOnDark,
    fontSize: 10,
    fontWeight: "700",
  },
  
stockControl: {
  flexDirection: "row",
  alignItems: "center",
  gap: 6,
},

stockButton: {
  width: 36,
  height: 42,
  borderRadius: 8,
  backgroundColor: COLORS.navy,
  alignItems: "center",
  justifyContent: "center",
},

stockInput: {
  flex: 1,
  minWidth: 0,
  fontSize: 19,
  color: COLORS.textPrimary,
  textAlign: "center",
  paddingVertical: SPACING.sm,
  borderBottomWidth: 1.5,
  borderBottomColor: COLORS.divider,
},
   // ── Adjust stock (edit mode) ──
  adjustCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.divider,
    padding: SPACING.lg,
    marginBottom: SPACING.xl,
  },
  adjustHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.md,
  },
  adjustTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },
  adjustCurrent: {
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.textMuted,
  },
  adjustInput: {
    fontSize: 20,
    fontWeight: "600",
    color: COLORS.textPrimary,
    textAlign: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: COLORS.divider,
    borderRadius: 10,
    paddingVertical: 12,
    marginBottom: SPACING.md,
  },
  adjustBtnRow: {
    flexDirection: "row",
    gap: SPACING.md,
  },
  adjustBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 46,
    borderRadius: 10,
  },
  adjustBtnSubtract: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: COLORS.danger,
  },
  adjustBtnAdd: {
    backgroundColor: COLORS.navy,
  },
  adjustBtnPressed: {
    opacity: 0.75,
  },
  adjustBtnText: {
    fontSize: 16,
    fontWeight: "700",
  },
  pendingPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#EFF6FF",
    borderRadius: 8,
    paddingHorizontal: SPACING.md,
    paddingVertical: 10,
    marginTop: SPACING.md,
  },
  pendingText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "600",
    color: COLORS.textPrimary,
  },
  pendingReset: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.blue,
    marginLeft: SPACING.md,
  },
  // ── Unit of Measurement ──

uomDropdown: {
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
  paddingVertical: SPACING.sm,
  borderBottomWidth: 1.5,
  borderBottomColor: COLORS.divider,
  minHeight: 46,
},

uomDropdownText: {
  flex: 1,
  fontSize: 19,
  color: COLORS.textPrimary,
},

uomModalOverlay: {
  flex: 1,
  backgroundColor: "rgba(0,0,0,0.45)",
  justifyContent: "center",
  alignItems: "center",
  padding: SPACING.lg,
},

uomModalCard: {
  width: "100%",
  maxWidth: 480,
  maxHeight: "85%",
  backgroundColor: COLORS.card,
  borderRadius: RADIUS.md,
  overflow: "hidden",
},

uomModalHeader: {
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
  padding: SPACING.lg,
  borderBottomWidth: 1,
  borderBottomColor: COLORS.divider,
},

uomModalTitle: {
  fontSize: 20,
  fontWeight: "700",
  color: COLORS.textPrimary,
},

uomOption: {
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
  paddingHorizontal: SPACING.lg,
  paddingVertical: 16,
  borderBottomWidth: 1,
  borderBottomColor: COLORS.divider,
},

uomOptionSelected: {
  backgroundColor: "#EFF6FF",
},

uomOptionText: {
  fontSize: 18,
  color: COLORS.textPrimary,
},

uomOptionTextSelected: {
  color: COLORS.blue,
  fontWeight: "600",
},

});

export default ProductFormScreen;