import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  StatusBar,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useNavigation, useRoute } from "@react-navigation/native";
import { useAuth } from "../../context/AuthContext";
import { createSale, updateSale } from "../../api/sale";
import { createPayment } from "../../api/payment";
import { buildReceipt } from "../../utils/buildReceipt";
import { createPurchase } from "../../api/purchase";
import { fetchAllCustomerOutstanding } from "../../api/customer";
import {
  QUANTITY_MODE,
  getProductUOM,
  getQuantityMode,
} from "../../utils/quantityUtils";

const THEME = "#242E43";
const MAX_CONTENT_WIDTH = 720;
const OUTSTANDING_TIMEOUT_MS = 1500;

const PAYMENT_OPTIONS = [
  { id: "cash", title: "Cash", icon: "cash", mode: "Cash", api: "CASH" },
  { id: "upi", title: "UPI", icon: "qrcode-scan", mode: "UPI", api: "UPI" },
  { id: "card", title: "Card", icon: "credit-card-outline", mode: "Card", api: "CARD" },
];

const withTimeout = (promise, ms, fallback) =>
  Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);

export default function CheckoutScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { user, company } = useAuth();

  const companyConfig = company || user?.company || {};
  const saleMode = String(companyConfig.pos_mode || "").toUpperCase();

  const {
    cartItems = [],
    customer = null,
    subtotal = 0,
    tax = 0,
    discount = 0,
    discountedGrandTotal = 0,
    previousOutstanding = 0,
    totalPayable = 0,
    paymentAmount = 0,
    transportationDetails = "",
    saleDate = null,
    editInvoiceId = null,
    purchase = null,
  } = route.params || {};

  const isEditMode = !!editInvoiceId;
  const customerId = customer?._id || customer?.id || null;
  const fallbackOutstanding = Number(previousOutstanding) || 0;

  const [processingMethod, setProcessingMethod] = useState(null);
  const busyRef = useRef(false); // blocks double taps instantly
  const saleRef = useRef(null); // keeps the saved sale for payment retry
  const outstandingRef = useRef(Promise.resolve(fallbackOutstanding));

  // Load the customer's outstanding as soon as the screen opens
  useEffect(() => {
    if (purchase || isEditMode || !customerId) return;

    outstandingRef.current = fetchAllCustomerOutstanding(true)
      .then((res) => {
        const row = (res?.data || []).find(
          (r) =>
            String(r.customer_id || r._id || r.id || "") === String(customerId)
        );
        return Number(row?.outstanding ?? fallbackOutstanding);
      })
      .catch(() => fallbackOutstanding);
  }, []);

  const stopProcessing = () => {
    busyRef.current = false;
    setProcessingMethod(null);
  };

  const savePurchase = async (option) => {
    try {
      const paid = Number(paymentAmount) || 0;
      const saved = await createPurchase({
        ...purchase,
        discount_amount: discount,
        amount_paid: paid,
        payment_method: option.id,
      });

      const record = saved?.data || saved;

      navigation.replace("POSPaymentSuccess", {
        openNav: "purchases",
        saleCompleted: record,
        amount: paid,
        paymentMethod: option.id,
        receipt: {
          ...buildReceipt({
            company: companyConfig,
            user,
            customer,
            cartItems,
            saleDate,
            subtotal,
            tax,
            sale: { invoice_no: record?.purchase_no || "" },
            paymentMode: option.mode,
            discountValue: discount,
            invoiceAmount: discountedGrandTotal,
            previousOutstanding: 0,
            totalPayable: discountedGrandTotal,
            amountPaid: paid,
          }),
          grandTotal: Number(discountedGrandTotal) || 0, // 58mm Bluetooth reads this
          isReprint: true, // same as Orders: no outstanding rows
                    upiEnabled: false,
          upiId: "",
          customerPhone: customer?.contact_no_1 || "",
        },
      });
    } catch (err) {
      stopProcessing();
      Alert.alert(
        "Unable to save purchase",
        err?.response?.data?.message || err.message
      );
    }
  };

const buildSalePayload = () => ({
  customer_id: customerId,
  source: "POS",
  sale_mode: saleMode,
  invoice_date:
    saleDate || new Date().toLocaleDateString("en-CA"),

  subtotal: Number(subtotal) || 0,
  discount_amount: Number(discount) || 0,
  total_amount: Number(discountedGrandTotal) || 0,
  transportation_details: transportationDetails,

  items: cartItems.map((item) => {
    const qty = Number(item.qty);

    const isCalculatorSale =
      saleMode === "CALCULATOR";

    const baseUOM = getProductUOM(item);

    const quantityMode = getQuantityMode(
      item,
      companyConfig?.show_bags_units !== false
    );

    const useBagsUnits =
      !isCalculatorSale &&
      quantityMode === QUANTITY_MODE.BAGS_UNITS;

    // Validate quantity
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error(
        `Invalid quantity for product: ${
          item.product || item.name || "Unknown"
        }`
      );
    }

    const rate = Number(
      item.price ??
      item.salePrice ??
      item.mrp ??
      item.rate ??
      0
    );

    // Validate rate
    if (!Number.isFinite(rate) || rate < 0) {
      throw new Error(
        `Invalid rate for product: ${
          item.product || item.name || "Unknown"
        }`
      );
    }

    return {
      ...(saleMode === "PRODUCT"
        ? {
            product_id:
              item._id || item.id || item.product_id,
          }
        : {}),

      product_name:
        item.product ||
        item.name ||
        item.product_name ||
        "",

      description: item.description || "",

      qty,
      rate,
      amount: qty * rate,

      unit: isCalculatorSale
        ? item.unit || "PCS"
        : baseUOM,

      hsn: isCalculatorSale
        ? ""
        : item.hsn || "",

      gst_rate: 0,

      bags: useBagsUnits
        ? Number(item.bags) || 0
        : 0,

      units_per_bag: useBagsUnits
        ? Number(item.units_per_bag) || 0
        : 0,

      discount_type:
        item.discount_type || "amount",

      discount_value:
        item.discount_amount > 0
          ? Number(item.discount_value) || 0
          : 0,

      discount_amount:
        Number(item.discount_amount) || 0,
    };
  }),
});

  const handleSelectPayment = async (option) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setProcessingMethod(option.id);

    if (purchase) {
      await savePurchase(option);
      return;
    }

    if (!["PRODUCT", "CALCULATOR"].includes(saleMode)) {
      stopProcessing();
      Alert.alert(
        "Configuration Error",
        "The company's POS mode is missing or invalid. Please reload your company details and try again."
      );
      return;
    }

    try {
      // Must be read before the new invoice is created
      const oldOutstanding = await withTimeout(
        outstandingRef.current,
        OUTSTANDING_TIMEOUT_MS,
        fallbackOutstanding
      );

      // 1. Save the sale (skipped when retrying a failed payment)
      if (!saleRef.current) {
        const payload = buildSalePayload();
        const response = isEditMode
          ? await updateSale(editInvoiceId, payload)
          : await createSale(payload);
        saleRef.current = response.data || response;
      }
      const sale = saleRef.current;

      // 2. Save the payment and wait for it
      let amountPaid = 0;

      if (!isEditMode) {
        const paymentResponse = await createPayment({
          sale_id: sale.sale_id || sale._id,
          amount: Number(paymentAmount) || 0,
          payment_method: option.api,
          payment_date:
            saleDate || sale.invoice_date || new Date().toLocaleDateString("en-CA"),
        });

        amountPaid = Number(
          paymentResponse?.data?.payment_amount ??
            paymentResponse?.payment_amount ??
            paymentAmount
        );
      }

      // 3. Open the success screen
      navigation.replace("POSPaymentSuccess", {
        saleId: sale._id || sale.sale_id,
        saleCompleted: sale,
        isInvoiceUpdated: isEditMode,
        receipt: {
          ...buildReceipt({
            company,
            user,
            customer,
            sale,
            saleDate,
            cartItems,
            paymentMode: isEditMode
              ? "Invoice Updated — No New Payment Received"
              : option.mode,
            transportationDetails,
            subtotal,
            discountValue: Number(discount) || 0,
            tax,
            invoiceAmount: Number(discountedGrandTotal) || 0,
            previousOutstanding: oldOutstanding,
            totalPayable: Number(totalPayable) || 0,
            amountPaid,
          }),
          customerPhone:
            customer?.phone ||
            customer?.mobile ||
            customer?.mobile_number ||
            customer?.contact_no_1 ||
            customer?.contact_no ||
            "",
        },
        amount: amountPaid,
        paymentMethod: isEditMode ? "NONE" : option.id,
      });
    } catch (err) {
      console.log(
        "CHECKOUT ERROR:",
        err?.config?.url,
        err?.response?.status,
        err?.response?.data || err?.message
      );
      stopProcessing();

      const message =
        err?.response?.data?.message || err?.message || "Please try again.";

      if (saleRef.current && !isEditMode) {
        Alert.alert(
          "Payment failed",
          `${message}\n\nInvoice ${saleRef.current.invoice_no || ""} is saved. Tap a payment method to retry. If you leave this screen, collect the payment from Orders instead of making a new sale.`
        );
      } else {
        Alert.alert("Unable to complete sale", message);
      }
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={["top", "left", "right"]}>
      <StatusBar barStyle="light-content" backgroundColor={THEME} />

      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          disabled={!!processingMethod}
        >
          <MaterialCommunityIcons name="arrow-left" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Checkout</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.content}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          <View style={styles.centerCol}>
            <Text style={styles.sectionTitle}>Select Payment Method</Text>

            <View style={styles.listCard}>
              {PAYMENT_OPTIONS.map((item, index) => {
                const busy = processingMethod === item.id;
                return (
                  <React.Fragment key={item.id}>
                    <TouchableOpacity
                      disabled={processingMethod !== null}
                      style={[
                        styles.optionRow,
                        processingMethod !== null && !busy && { opacity: 0.5 },
                      ]}
                      activeOpacity={0.7}
                      onPress={() => handleSelectPayment(item)}
                    >
                      <View style={styles.optionLeft}>
                        <MaterialCommunityIcons name={item.icon} size={30} color={THEME} />
                        <Text style={styles.optionTitle}>
                          {busy ? "Processing..." : item.title}
                        </Text>
                      </View>

                      {busy ? (
                        <ActivityIndicator size="small" color={THEME} />
                      ) : (
                        <MaterialCommunityIcons name="chevron-right" size={30} color="#94A3B8" />
                      )}
                    </TouchableOpacity>
                    {index < PAYMENT_OPTIONS.length - 1 && (
                      <View style={styles.rowDivider} />
                    )}
                  </React.Fragment>
                );
              })}
            </View>
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME },
  content: { flex: 1, backgroundColor: "#FFFFFF" },
  header: {
    height: 62,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: THEME,
  },
  headerTitle: { fontSize: 20, fontWeight: "700", color: "#FFFFFF" },
  scrollContent: { paddingHorizontal: 22, paddingTop: 28, paddingBottom: 36 },
  centerCol: { width: "100%", maxWidth: MAX_CONTENT_WIDTH, alignSelf: "center" },
  sectionTitle: { marginBottom: 12, color: "#0F172A", fontWeight: "700", fontSize: 18 },
  listCard: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
  },
  rowDivider: { height: 1, backgroundColor: "#E2E8F0" },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 24,
    height: 82,
  },
  optionLeft: { flexDirection: "row", alignItems: "center", gap: 20 },
  optionTitle: { fontSize: 21, fontWeight: "600", color: "#0F172A" },
});