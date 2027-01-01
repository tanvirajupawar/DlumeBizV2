// screens/Purchase/PurchaseScreen.js
import React, { useEffect, useRef, useState } from "react";
import { View, Text, TextInput, Modal, Pressable, Alert, StyleSheet, DeviceEventEmitter } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useNavigation } from "@react-navigation/native";

import Header from "../../components/Header";
import OrderPane from "../../components/OrderPane";
import CartPanel from "../../components/CartPanel";
import CalculatorPane from "../../components/CalculatorPane";
import ManageCartItemModal from "../../components/ManageCartItemModal";
import QuickAddItemModal from "../../components/QuickAddItemModal";
import CustomerSearchScreen from "../Customer/CustomerSearchScreen";
import CustomerFormScreen from "../Customer/CustomerFormScreen";
import { COLORS, SPACING, RADIUS } from "../../components/Colors";
import { createProduct } from "../../api/product";
import { fetchvendors, createvendor, createPurchase } from "../../api/purchase";
import { useAuth } from "../../context/AuthContext";
import UnitPickerModal from "../../components/UnitPickerModal";
import { getUnitOptions, getDefaultUnit } from "../../utils/unitOptions";
import { getLineDiscount } from "../../utils/itemDiscount";
import {
  QUANTITY_MODE,
  getProductUOM,
  getQuantityMode,
} from "../../utils/quantityUtils";

const idOf = (x) => x?._id || x?.id;
const pad = (n) => String(n).padStart(2, "0");
const toYMD = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nameOf = (s) =>
  s.customer_name || `${s.first_name || ""} ${s.last_name || ""}`.trim() || s.company_name || "vendor";
const withName = (s) => ({ ...s, customer_name: nameOf(s) });
const roundQty = (value) =>
  Number(Number(value).toFixed(6));

const roundMoney = (value) =>
  Number(Number(value).toFixed(2));

export default function PurchaseScreen({
  active, products, categories, isCalculatorMode,
  onMenuPress, onPurchaseSaved,
  unitsMap = {}, onSaveUnits,
}) {
  const navigation = useNavigation();
const { company: authCompany, user } = useAuth();
const company = authCompany || user?.company;
  // Same settings the Orders screen uses
  const showSize = company?.show_size !== false;
  const showBU = company?.show_bags_units !== false;

  const [cart, setCart] = useState([]);
  const [vendors, setvendors] = useState([]);
  const [vendor, setvendor] = useState(null);
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [date, setDate] = useState(toYMD(new Date()));
  const [showDate, setShowDate] = useState(false);
  const [managed, setManaged] = useState(null);
  const [vendorView, setvendorView] = useState(null); // "search" | "form"
  const [vendorSearch, setvendorSearch] = useState("");
  const [form, setForm] = useState({});
  const [paying, setPaying] = useState(false);
  const [paid, setPaid] = useState("");
  const [method, setMethod] = useState("cash");
  const [saving, setSaving] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const searchRef = useRef(null);
const [pickerProduct, setPickerProduct] = useState(null);
const total = roundMoney(
  cart.reduce(
    (sum, item) =>
      sum +
      roundMoney(
        (Number(item.qty) || 0) *
        (Number(item.price) || 0)
      ),
    0
  )
);
    const allowItemDiscount = company?.allow_item_wise_discount === true;
  const discount = allowItemDiscount
    ? Math.round(cart.reduce((s, i) => s + getLineDiscount(i), 0) * 100) / 100
    : 0;
const grandTotal = roundMoney(
  total - discount
);

  useEffect(() => {
    if (!active) return;
    fetchvendors()
      .then((list) => setvendors((Array.isArray(list) ? list : []).map(withName)))
      .catch((e) => console.log("vendor ERROR:", e.response?.data || e.message));
  }, [active]);

  // ── Cart ──
  // Purchase cost, never the selling price
  const costOf = (p) => Number(p.purchase_price ?? p.cost_price ?? 0);

  // Used by the barcode scanner: plain quantity
const addProduct = (product, addQty = 1) => {
  const id = idOf(product);
  const qty = Number(addQty);

  if (!Number.isFinite(qty) || qty <= 0) {
    Alert.alert(
      "Invalid quantity",
      "Quantity must be greater than zero."
    );
    return;
  }

  const quantityMode = getQuantityMode(
    product,
    showBU
  );

  const isMeasurement =
    quantityMode === QUANTITY_MODE.MEASUREMENT;

  if (isMeasurement && roundQty(qty) !== qty) {
    Alert.alert(
      "Invalid quantity",
      "Quantity supports up to 6 decimal places."
    );
    return;
  }

  if (
    quantityMode === QUANTITY_MODE.DIRECT &&
    !Number.isInteger(qty)
  ) {
    Alert.alert(
      "Invalid quantity",
      "Enter a whole number."
    );
    return;
  }

  setCart((prev) => {
    const existing = prev.find(
      (i) => idOf(i) === id
    );

    if (existing) {
      return prev.map((i) => {
        if (idOf(i) !== id) return i;

        const nextQty =
          (Number(i.qty) || 0) + qty;

        return {
          ...i,
          unit: getProductUOM(product),
          qty: isMeasurement
            ? roundQty(nextQty)
            : nextQty,
          bags: null,
          units_per_bag: null,
        };
      });
    }

    return [
      ...prev,
      {
        ...product,
        unit: getProductUOM(product),
        qty: isMeasurement
          ? roundQty(qty)
          : qty,
        price: costOf(product),
        bags: null,
        units_per_bag: null,
      },
    ];
  });
};
  // Used by tap and the bag picker: adds 1 bag
  const addBag = (product, units) => {
  const id = idOf(product);

const quantityMode = getQuantityMode(
  product,
  showBU
);

const useBagsUnits =
  quantityMode === QUANTITY_MODE.BAGS_UNITS;

if (!useBagsUnits) {
  addProduct(product, units);
  return;
}

setCart((prev) => {
      const existing = prev.find((i) => idOf(i) === id);


      if (!existing) {
        return [...prev, { ...product, price: costOf(product), bags: 1, units_per_bag: units, qty: units }];
      }

      const prevUnit =
        Number(existing.units_per_bag) ||
        Number(unitsMap[id]) ||
        getDefaultUnit(getUnitOptions(product));
      const prevBags =
        Number(existing.bags) > 0
          ? Number(existing.bags)
          : prevUnit > 0
            ? Math.round((Number(existing.qty) || 0) / prevUnit)
            : 0;
      const bags = prevBags + 1;

      return prev.map((i) =>
        idOf(i) === id ? { ...i, bags, units_per_bag: units, qty: bags * units } : i
      );
    });
  };

  // Opens the edit modal. A new product is added only when you press Apply.
const openEntry = (product, units = 1) => {
  const existing = cart.find(
    (i) => idOf(i) === idOf(product)
  );

  const quantityMode = getQuantityMode(
    product,
    showBU
  );

  const useBagsUnits =
    quantityMode === QUANTITY_MODE.BAGS_UNITS;

  setManaged(
    existing || {
      ...product,
      unit: getProductUOM(product),
      price: costOf(product),
      qty: units,
      bags: useBagsUnits ? 1 : null,
      units_per_bag: useBagsUnits
        ? units
        : null,
    }
  );
};

  const selectProduct = (product, units) => {
    const inCart = cart.some((i) => idOf(i) === idOf(product));
    if (!inCart && !(costOf(product) > 0)) return openEntry(product, units);
    addBag(product, units);
  };

const handleProductTap = (product) => {
  const quantityMode = getQuantityMode(
    product,
    showBU
  );

  const units =
    quantityMode === QUANTITY_MODE.BAGS_UNITS
      ? Number(unitsMap[idOf(product)]) || 1
      : 1;

  selectProduct(product, units);
};

const handleProductLongPress = (product) => {
  const quantityMode = getQuantityMode(
    product,
    showBU
  );

  if (quantityMode === QUANTITY_MODE.BAGS_UNITS) {
    setPickerProduct(product);
    return;
  }

  openEntry(product, 1);
};

  const handlePickUnit = (units) => {
    const product = pickerProduct;
    setPickerProduct(null);
    if (!product) return;
    onSaveUnits?.(idOf(product), units);
    selectProduct(product, units);
  };

  const handlePickOther = () => {
    const product = pickerProduct;
    setPickerProduct(null);
    if (product) openEntry(product, Number(unitsMap[idOf(product)]) || 1);
  };

const changeQty = (item, direction) => {
  setCart((prev) =>
    prev
      .map((i) => {
        if (idOf(i) !== idOf(item)) return i;

        const quantityMode = getQuantityMode(
          i,
          showBU
        );

        const useBagsUnits =
          !i.isCalculatorItem &&
          quantityMode === QUANTITY_MODE.BAGS_UNITS;

        const isMeasurement =
          !i.isCalculatorItem &&
          quantityMode === QUANTITY_MODE.MEASUREMENT;

        const step =
          useBagsUnits &&
          Number(i.units_per_bag) > 0
            ? Number(i.units_per_bag)
            : 1;

        const nextQty =
          (Number(i.qty) || 0) +
          direction * step;

        return {
          ...i,

          qty: isMeasurement
            ? roundQty(nextQty)
            : nextQty,

          bags:
            useBagsUnits && i.bags != null
              ? Number(i.bags) + direction
              : null,

          units_per_bag: useBagsUnits
            ? i.units_per_bag
            : null,
        };
      })
      .filter((i) => Number(i.qty) > 0)
  );
};

  const scan = (e) => {
    const raw = typeof e === "string" ? e : e?.nativeEvent?.text || e?.data || e?.barcode || "";
    const [code, qty] = String(raw).trim().split(":");
    if (!code) return;
    const product = products.find(
      (p) => String(p.barcode ?? "").trim().toLowerCase() === code.toLowerCase()
    );
    if (product) addProduct(product, Number(qty || 1));
    setSearch("");
  };

  useEffect(() => {
    if (!active) return;
    const sub = DeviceEventEmitter.addListener("onBarcodeScanned", scan);
    return () => sub.remove();
}, [active, products, showBU]);

  const q = search.trim().toLowerCase();
  const visible = products.filter(
    (p) =>
      p.is_active !== false &&
      (category === "all" || String(p.category_id || p.category?._id) === String(category)) &&
          (!q || `${p.product || ""} ${p.barcode || ""} ${p.type  || ""}`.toLowerCase().includes(q))
  );

  // ── Vendor ──
  const sq = vendorSearch.trim().toLowerCase();
  const vendorResults = vendors
    .filter((s) => s.is_active !== false)
    .filter((s) =>
      `${s.customer_name} ${s.company_name || ""} ${s.contact_no_1 || ""}`.toLowerCase().includes(sq)
    )
    .map((s) => ({
      id: idOf(s),
      name: s.customer_name,
      phone: s.contact_no_1 || "",
      company_name: s.company_name || "",
      _raw: s,
    }));

  const savevendor = async () => {
    const [first, ...rest] = (form.name || "").trim().split(/\s+/);
    if (!first) return Alert.alert("Name required", "Enter the vendor name.");
    try {
      setSaving(true);
      const created = withName(
        await createvendor({
          first_name: first,
          last_name: rest.join(" "),
          company_name: form.company_name || "",
          contact_no_1: form.mobile || "",
          email: form.email || "",
          address_line_1: form.address1 || "",
          address_line_2: form.address2 || "",
          city: form.city || "",
          state: form.state || "",
          pincode: form.pincode || "",
          opening_balance: Number(form.opening_balance || 0),
        })
      );
      setvendors((prev) => [created, ...prev]);
      setvendor(created);
      setvendorView(null);
    } catch (e) {
      Alert.alert("Save failed", e.response?.data?.message || "Unable to save vendor.");
    } finally {
      setSaving(false);
    }
  };

  // ── Checkout ──
const purchaseItems = () =>
  cart.map((i) => {
    const quantityMode = getQuantityMode(
      i,
      showBU
    );

    const useBagsUnits =
      !i.isCalculatorItem &&
      quantityMode === QUANTITY_MODE.BAGS_UNITS;

    return {
      product_id: i.isCalculatorItem
        ? null
        : idOf(i),

      product_name:
        i.product ||
        i.product_name ||
        i.name ||
        "Item",

      type: i.type || i.product_type || "",

      size: i.size || i.product_size || "",

      description: i.description || "",

      qty: Number(i.qty),

      unit: getProductUOM(i),

      bags: useBagsUnits
        ? Number(i.bags) || 0
        : 0,

      units_per_bag: useBagsUnits
        ? Number(i.units_per_bag) || 0
        : 0,

      rate: Number(i.price),

      discount_type:
        i.discount_type || "amount",

      discount_value: allowItemDiscount
        ? Number(i.discount_value) || 0
        : 0,

      discount_amount: allowItemDiscount
        ? roundMoney(getLineDiscount(i))
        : 0,
    };
  });

const startCheckout = () => {
  if (!vendor) {
    return Alert.alert(
      "Select vendor",
      "Choose a vendor for this purchase."
    );
  }

  if (!cart.length) {
    return Alert.alert(
      "Empty cart",
      "Add at least one purchase item."
    );
  }

  if (
    cart.some(
      (i) =>
        !Number.isFinite(Number(i.qty)) ||
        Number(i.qty) <= 0
    )
  ) {
    return Alert.alert(
      "Invalid quantity",
      "Check the quantity of every purchase item."
    );
  }

  if (
    cart.some(
      (i) =>
        !Number.isFinite(Number(i.price)) ||
        Number(i.price) <= 0
    )
  ) {
    return Alert.alert(
      "Missing rate",
      "Enter the purchase rate for every item."
    );
  }

  navigation.navigate("PaymentSummary", {
    cartItems: cart.map((i) => ({
      ...i,
      discount_amount: allowItemDiscount
        ? getLineDiscount(i)
        : 0,
    })),

    customer: vendor,
    subtotal: total,
    discount,
    grandTotal,
    saleDate: date,

    purchase: {
      vendor_id: idOf(vendor),
      purchase_date: date,
      items: purchaseItems(),
    },
  });
};

  const savePurchase = async () => {
    const amount = Number(paid || 0);
    if (!Number.isFinite(amount) || amount < 0 || amount > total + 0.001)
      return Alert.alert("Check amount", "Paid amount must be between 0 and the total.");
    try {
      setSaving(true);
      await createPurchase({
        vendor_id: idOf(vendor),
        purchase_date: date,
        total_amount: total,
        amount_paid: amount,
        payment_method: method,
        items: purchaseItems(),
      });
      setCart([]);
      setvendor(null);
      setDate(toYMD(new Date()));
      setPaying(false);
      onPurchaseSaved?.();
      Alert.alert("Purchase saved", "The purchase was saved.");
    } catch (e) {
      Alert.alert("Save failed", e.response?.data?.message || "Unable to save purchase.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.screen}>
      <Header
        party="vendor"
        title="Purchase"
        screenName="cart"
        screenTitle=""
        hideSearch={isCalculatorMode}
        hideScanner={isCalculatorMode}
        hideAdd
        hideHeldCarts
        returnButton={false}
        onMenuPress={onMenuPress}
        searchInputRef={searchRef}
        searchValue={search}
        onSearchChange={setSearch}
        onSubmitEditing={scan}
        onScanPress={() => searchRef.current?.focus()}
        onCustomerPress={() => setvendorView("search")}
        customerSelected={!!vendor}
      />

      <View style={styles.content}>
        <View style={styles.leftPane}>
          {isCalculatorMode ? (
            <CalculatorPane onAddToCart={(item) => setCart((prev) => [...prev, item])} />
          ) : (
            <OrderPane
              priceMode="purchase"
              showSize={showSize}
              showBU={showBU}
              categories={categories}
              activeCategory={category}
              onSelectCategory={setCategory}
              products={visible}
              onProductPress={handleProductTap}
onProductLongPress={handleProductLongPress}
              onAddItem={() => setQuickAdd(true)}
            />
          )}
        </View>
        <View style={styles.rightPane}>
          <CartPanel
            party="vendor"
            showSize={showSize}
            showBU={showBU}
            showDiscount={allowItemDiscount}
            cartItems={cart}
            onClearCart={() => setCart([])}
            onIncrement={(i) => changeQty(i, 1)}
            onDecrement={(i) => changeQty(i, -1)}
            onRemove={(item) => setCart((prev) => prev.filter((i) => idOf(i) !== idOf(item)))}
            onOpenManageItem={setManaged}
            saleDateLabel={new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", {
              day: "2-digit", month: "short", year: "numeric",
            })}
            onDatePress={() => setShowDate(true)}
            customers={vendors}
            selectedCustomer={vendor}
            onSelectCustomer={setvendor}
            grandTotal={grandTotal}
            checkoutLabel="Checkout"
            checkoutDisabled={!cart.length}
            onCheckout={startCheckout}
            
          />
        </View>
      </View>

      <ManageCartItemModal
        showSize={showSize}
        showBU={showBU}
        visible={!!managed}
        item={managed}
        isCalculatorMode={isCalculatorMode}
        onClose={() => setManaged(null)}
 onApply={(u) => {
  const id = idOf(managed);

  const quantityMode = getQuantityMode(
    managed,
    showBU
  );

  const useBagsUnits =
    !isCalculatorMode &&
    !managed?.isCalculatorItem &&
    quantityMode === QUANTITY_MODE.BAGS_UNITS;

  const changes = {
    qty: u.qty,

    unit: getProductUOM(managed),

    bags: useBagsUnits
      ? u.bags
      : null,

    units_per_bag: useBagsUnits
      ? u.units
      : null,

    price: u.price,

    description: u.description,

    ...(u.discount_type !== undefined && {
      discount_type: u.discount_type,
      discount_value: u.discount_value,
    }),
  };

  setCart((prev) =>
    prev.some((i) => idOf(i) === id)
      ? prev.map((i) =>
          idOf(i) === id
            ? { ...i, ...changes }
            : i
        )
      : [...prev, { ...managed, ...changes }]
  );

  if (useBagsUnits && Number(u.units) > 0) {
    onSaveUnits?.(id, Number(u.units));
  }

  setManaged(null);
}}
      />

      <UnitPickerModal
        visible={!!pickerProduct}
        product={pickerProduct}
        options={pickerProduct ? getUnitOptions(pickerProduct) : []}
        selectedUnits={pickerProduct ? Number(unitsMap[idOf(pickerProduct)]) || 1 : 1}
        onPick={handlePickUnit}
        onOther={handlePickOther}
        onClose={() => setPickerProduct(null)}
      />

      <QuickAddItemModal
        visible={quickAdd}
        saving={saving}
        onClose={() => setQuickAdd(false)}
        onSave={async (data) => {
          try {
            setSaving(true);
            await createProduct(data);
            setQuickAdd(false);
            onPurchaseSaved?.();
          } catch (e) {
            Alert.alert("Unable to add item", e.response?.data?.message || "Try again.");
          } finally {
            setSaving(false);
          }
        }}
      />

      {showDate && (
        <DateTimePicker
          value={new Date(`${date}T12:00:00`)}
          mode="date"
          display="calendar"
          onChange={(e, d) => {
            setShowDate(false);
            if (e?.type !== "dismissed" && d) setDate(toYMD(d));
          }}
        />
      )}

      <Modal visible={!!vendorView} animationType="slide" onRequestClose={() => setvendorView(null)}>
        {vendorView === "form" ? (
          <CustomerFormScreen
            party="vendor"
            mode="add"
            isActive
            values={form}
            onChange={(field, text) => setForm((prev) => ({ ...prev, [field]: text }))}
            onBack={() => setvendorView("search")}
            onSave={savevendor}
            saving={saving}
          />
        ) : (
          <CustomerSearchScreen
            party="vendor"
            customers={vendorResults}
            searchValue={vendorSearch}
            onSearchChange={setvendorSearch}
            onClose={() => setvendorView(null)}
            onSelectCustomer={(s) => {
              setvendor(s._raw);
              setvendorView(null);
            }}
            onAddNew={() => {
              setForm({});
              setvendorView("form");
            }}
          />
        )}
      </Modal>

      <Modal visible={paying} transparent animationType="fade" onRequestClose={() => setPaying(false)}>
        <View style={styles.backdrop}>
          <View style={styles.card}>
            <Text style={styles.heading}>Total ₹{total.toFixed(2)}</Text>
            <Text style={styles.label}>Amount paid now</Text>
            <TextInput style={styles.input} value={paid} onChangeText={setPaid} keyboardType="decimal-pad" />
            <View style={styles.row}>
              {["cash", "upi", "card"].map((m) => (
                <Pressable key={m} style={[styles.chip, method === m && styles.chipOn]} onPress={() => setMethod(m)}>
                  <Text style={[styles.chipText, method === m && styles.onDark]}>{m.toUpperCase()}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable style={styles.save} disabled={saving} onPress={savePurchase}>
              <Text style={styles.onDark}>{saving ? "Saving..." : "Save purchase"}</Text>
            </Pressable>
            <Pressable style={styles.cancel} disabled={saving} onPress={() => setPaying(false)}>
              <Text style={styles.chipText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  content: { flex: 1, flexDirection: "row" },
  leftPane: { flex: 6, marginRight: SPACING.md },
  rightPane: { flex: 4 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "center", alignItems: "center" },
  card: { width: 420, maxWidth: "92%", backgroundColor: COLORS.card, borderRadius: RADIUS.lg, padding: SPACING.lg },
  heading: { fontSize: 22, fontWeight: "700", color: COLORS.textPrimary, marginBottom: SPACING.md },
  label: { fontSize: 14, color: COLORS.textSecondary },
  input: { fontSize: 20, color: COLORS.textPrimary, borderBottomWidth: 1.5, borderBottomColor: COLORS.divider, paddingVertical: SPACING.sm },
  row: { flexDirection: "row", gap: SPACING.sm, marginVertical: SPACING.md },
  chip: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.divider },
  chipOn: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  chipText: { color: COLORS.textPrimary, fontWeight: "600" },
  onDark: { color: COLORS.textOnDark, fontWeight: "700" },
  save: { backgroundColor: COLORS.navy, borderRadius: RADIUS.md, alignItems: "center", paddingVertical: 14 },
  cancel: { alignItems: "center", paddingVertical: 12 },
});