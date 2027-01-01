// src/screens/Purchase/PurchaseListScreen.js
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TouchableOpacity, ScrollView, SectionList, ActivityIndicator, Modal, Alert, Animated, NativeModules } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons as Icon } from "@expo/vector-icons";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import Header from "../../components/Header";
import { COLORS as colors, SPACING as spacing } from "../../components/Colors";
import { fetchPurchases } from "../../api/purchase";
import { getCached, setCached, getCachedSync } from "../../utils/cache";
import { useAuth } from "../../context/AuthContext";
import {
  printReceipt,
  printDailyPurchaseSummary,
} from "../../services/printer";

import {
  normalizeUOM,
  isMeasurementUnit,
  convertQuantity,
} from "../../utils/quantityUtils";
import { buildReceipt } from "../../utils/buildReceipt";
import {
  OrderListRow, ItemTable, MoreMenuModal, styles,
  getCalendarCells, dateKey, formatDate, formatDateLong, money,
} from "../Orders/OrdersScreen";

const CACHE_KEY = "purchases:list:v1";
const PAGE_SIZE = 40;
const PANEL = 380;
const rupee = (n) => `₹${money(n)}`;

const formatQty = (value) =>
  String(Number(Number(value || 0).toFixed(6)));

const formatItemQty = (item, showBU = true) => {
  const qty = Number(item.qty || 0);
  const unit = normalizeUOM(item.unit);

  if (isMeasurementUnit(unit)) {
    if (qty > 0 && qty < 1) {
      const subUnits = {
        KG: "G",
        L: "ML",
        M: "CM",
      };

      const subUnit = subUnits[unit];

      if (subUnit) {
        return `${formatQty(
          convertQuantity(qty, unit, subUnit)
        )} ${subUnit}`;
      }
    }

    return `${formatQty(qty)} ${unit}`;
  }

  return showBU
    ? formatQty(qty)
    : `${formatQty(qty)} ${unit}`;
};

const formatItemRate = (item, showBU = true) => {
  const unit = normalizeUOM(item.unit);
  const rate = rupee(item.rate);

  if (isMeasurementUnit(unit) || !showBU) {
    return `${rate}/${unit}`;
  }

  return rate;
};

const mapPurchase = (p) => {
  const v = p.vendor_id || {};
  const person = `${v.first_name || ""} ${v.last_name || ""}`.trim();
  const total = Number(p.total_amount || 0);
  const paid = Number(p.amount_paid || 0);
  const pending = Math.max(total - paid, 0);
  const items = (p.items || []).map((d, i) => {
    const prod = d.product_id || {};
    const unit = normalizeUOM(d.unit || prod.unit);
const measured = isMeasurementUnit(unit);
    return {
      id: d._id || `${p._id}-${i}`,
      name: d.product_name || prod.product || prod.name || "—",
          type: d.type || d.product_type || prod.type || prod.product_type || "",
      size: d.size || d.product_size || prod.size || prod.product_size || "",
      description: d.description || d.desc || prod.description || prod.desc || "",
    unit,
bags: measured ? 0 : Number(d.bags || 0),
units: measured
  ? 0
  : Number(d.units_per_bag ?? d.units ?? 0),
qty: Number(d.qty || 0),
      rate: Number(d.rate || 0),
     amount: Number(d.qty || 0) * Number(d.rate || 0) - Number(d.discount_amount || 0),
      discount_type: d.discount_type || "amount",
      discount_value: Number(d.discount_value || 0),
      discount_amount: Number(d.discount_amount || 0),
    };
  });
  return {
    id: p._id,
    raw: p,
    invoiceNo: p.purchase_no || "—",
    customer_id: v._id || "",
    customer: person || v.company_name || "Vendor",
    companyName: person ? v.company_name || "" : "",
    date: p.purchase_date,
    sortDate: p.createdAt || p.purchase_date,
    total,
    paid,
    pending,
    discount: Number(p.discount_amount || 0),
    tax: Number(p.tax_amount || 0),
    status: pending < 0.01 ? "Paid" : paid > 0 ? "Partial" : "Unpaid",
    items,
  };
};

const toHtml = (
  title,
  rows,
  totals,
  showBU = true
) => {
  const safe = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  return `
    <html>
      <body style="font-family:Arial">
        <h2>${safe(title)}</h2>

        <table
          width="100%"
          cellpadding="6"
          border="1"
          style="border-collapse:collapse"
        >
          <tr>
            <th>Item</th>
            <th>Qty</th>
            <th>Rate</th>
            <th>Amount</th>
          </tr>

          ${rows
            .map(
              (i) => `
                <tr>
                  <td>${safe(i.name)}</td>
                  <td>${safe(formatItemQty(i, showBU))}</td>
                  <td>${safe(formatItemRate(i, showBU))}</td>
                  <td>${safe(rupee(i.amount))}</td>
                </tr>
              `
            )
            .join("")}
        </table>

        ${totals
          .map(
            ([l, v]) =>
              `<p>${safe(l)}: <b>${safe(v)}</b></p>`
          )
          .join("")}
      </body>
    </html>
  `;
};

const SummaryRow = ({ label, value, color }) => (
  <View style={styles.salesSummaryRow}>
    <Text style={styles.salesSummaryLabel}>{label}</Text>
    <Text style={[styles.salesSummaryValue, color && { color }]}>{value}</Text>
  </View>
);

// onPay / onEdit / onDelete / onAccount connect to your purchase flows
export default function PurchaseListScreen({ onMenuPress, onPay, onEdit, onDelete, onAccount }) {
const { company: authCompany, user } = useAuth();
const company = authCompany || user?.company;
const showBU =
  company?.showBagsUnits ??
  company?.show_bags_units ??
  true;

const showSize =
  company?.showSize ??
  company?.show_size ??
  true;
  const [list, setList] = useState(() => getCachedSync(CACHE_KEY)?.data || []);
  const [loading, setLoading] = useState(true);
  const [pulling, setPulling] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [activeId, setActiveId] = useState(() => getCachedSync(CACHE_KEY)?.data?.[0]?.id || null);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [listDate, setListDate] = useState(null);
  const [summaryDate, setSummaryDate] = useState(() => new Date());
  const [picker, setPicker] = useState(null); // "list" | "summary" | null
  const [month, setMonth] = useState(() => new Date());
  const [panelOpen, setPanelOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const searchRef = useRef(null);
  const anim = useRef(new Animated.Value(0)).current;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchPurchases();
      const mapped = (Array.isArray(data) ? data : [])
        .map(mapPurchase)
        .sort((a, b) => new Date(b.sortDate) - new Date(a.sortDate));
      setList(mapped);
      setCached(CACHE_KEY, mapped);
      setActiveId((id) => (mapped.some((p) => p.id === id) ? id : mapped[0]?.id || null));
    } catch (e) {
      setError(e?.response?.data?.message || "Failed to load purchases. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      if (!list.length) {
        const cached = await getCached(CACHE_KEY);
        if (cached?.data) setList(cached.data);
      }
      load();
    })();
  }, []);

  useEffect(() => {
    Animated.timing(anim, { toValue: panelOpen ? 1 : 0, duration: 250, useNativeDriver: true }).start();
  }, [panelOpen]);

  const filtered = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return list.filter((p) => {
      if (listDate && dateKey(p.date) !== dateKey(listDate)) return false;
      const text = [p.invoiceNo, p.customer, p.companyName,
        ...p.items.map((i) => `${i.name} ${i.type} ${i.description}`)].join(" ").toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [list, search, listDate]);

  useEffect(() => setVisible(PAGE_SIZE), [search, listDate]);

  const sections = useMemo(() => {
    const groups = {};
    filtered.slice(0, visible).forEach((p) => (groups[formatDate(p.date)] ||= []).push(p));
    return Object.entries(groups).map(([title, data]) => ({ title, data }));
  }, [filtered, visible]);

  const active = filtered.find((p) => p.id === activeId);

  const dayItems = useMemo(
    () => list
      .filter((p) => dateKey(p.date) === dateKey(summaryDate))
      .flatMap((p) => p.items.map((i) => ({ ...i, id: `${p.id}-${i.id}` }))),
    [list, summaryDate]
  );
const dayQty = Number(
  dayItems.reduce((s, i) => s + i.qty, 0).toFixed(6)
);

const dayTotal = Number(
  dayItems.reduce((s, i) => s + i.amount, 0).toFixed(2)
);

const dailyQuantity = useMemo(() => {
  const totals = {};

  dayItems.forEach((item) => {
    let unit = normalizeUOM(item.unit);
    let qty = Number(item.qty || 0);

    const baseUnits = {
      G: "KG",
      ML: "L",
      CM: "M",
    };

    if (baseUnits[unit]) {
      qty = convertQuantity(qty, unit, baseUnits[unit]);
      unit = baseUnits[unit];
    }

    totals[unit] = (totals[unit] || 0) + qty;
  });

  const entries = Object.entries(totals);

  const grouped =
    entries.length > 1 ||
    dayItems.some(
      (item) => isMeasurementUnit(item.unit) || !showBU
    );

  if (!grouped) {
    return {
      label: "TOTAL ITEMS",
      value: formatQty(dayQty),
    };
  }

  return {
    label: "TOTAL QUANTITY",
    value: entries
      .map(([unit, qty]) =>
        formatItemQty(
          {
            unit,
            qty: Number(qty.toFixed(6)),
          },
          false
        )
      )
      .join(" · "),
  };
}, [dayItems, dayQty, showBU]);

const purchaseHtml = () =>
  toHtml(
    `Purchase ${active.invoiceNo} · ${active.customer} · ${formatDate(active.date)}`,
    active.items,
    [
      ["Discount", rupee(active.discount)],
      ["Total", rupee(active.total)],
      ["Paid", rupee(active.paid)],
    ],
    showBU
  );

  const printPurchase = async () => {
  try {
    const receipt = buildReceipt({
      company,
      user,
      customer: {
        name: active.companyName || active.customer,
        contact_no_1: active.raw.vendor_id?.contact_no_1 || "",
      },
      sale: { invoice_no: active.invoiceNo },
      cartItems: active.items.map((i) => ({ ...i, product_name: i.name, price: i.rate })),
      paymentMode: active.paid > 0 ? active.raw.payment_method || "" : "Credit",
      subtotal: active.total + active.discount - active.tax,
      discountValue: active.discount,
      tax: active.tax,
      invoiceAmount: active.total,
      previousOutstanding: 0,
      totalPayable: active.total,
      amountPaid: active.paid,
    });

    const outcome = await printReceipt({
      ...receipt,
      invoiceDate: active.date,
      grandTotal: active.total,
      isReprint: true,
      upiEnabled: false,
      upiId: "",
    });

    if (!outcome?.success) throw new Error(outcome?.error?.message || "Unable to print.");
  } catch (e) {
    Alert.alert("Print Failed", e.message);
  }
};

const printSummary = async () => {
  if (!dayItems.length) {
    return Alert.alert(
      "No Purchases",
      "There is nothing to print for this date."
    );
  }

  try {
    const result = await printDailyPurchaseSummary({
      date: dateKey(summaryDate),

      items: dayItems.map((item) => ({
        ...item,
        unit: normalizeUOM(item.unit),
        showBagsUnits: showBU,
        qty: Number(item.qty || 0),
        rate: Number(item.rate || 0),
        amount: Number(item.amount || 0),
      })),

      totalItems: dayQty,
      totalPurchases: dayTotal,
      totalSales: dayTotal,

      receipt_size: company?.receipt_size || "58mm",
      show_bags_units: showBU,
    });

    if (!result?.success) {
      throw new Error(
        result?.error?.message ||
          "Unable to print purchase summary."
      );
    }
  } catch (e) {
    Alert.alert(
      "Print Failed",
      e?.message || "Unable to print purchase summary."
    );
  }
};

  const share = async () => {
    try {
      const { uri } = await Print.printToFileAsync({ html: purchaseHtml() });
      await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
    } catch (e) {
      Alert.alert("Share Failed", e.message);
    }
  };

  const run = (handler) =>
    handler ? handler(active.raw, load) : Alert.alert("Not available", "This action isn't connected yet.");

  const openPicker = (target) => {
    setMonth((target === "list" ? listDate : summaryDate) || new Date());
    setPicker(target);
  };
  const pick = (d) => {
    (picker === "list" ? setListDate : setSummaryDate)(d);
    setPicker(null);
  };
  const selected = picker === "list" ? listDate : summaryDate;
  const shiftMonth = (n) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));

  return (
    <View style={styles.screen}>
      <Header
        title="Purchases" leftWidth={380} onMenuPress={onMenuPress}
        searchInputRef={searchRef} searchValue={search} onSearchChange={setSearch}
        hideScanner hideCustomer hideHeldCarts hideViewHeldCarts hideMore
        rightExtra={
          <TouchableOpacity style={styles.dailySummaryTriggerBtn} onPress={() => setPanelOpen((v) => !v)}>
            <Icon name="calendar-text-outline" size={18} color={colors.white} />
            <Text style={styles.dailySummaryTriggerText}>Daily Summary</Text>
            <Icon name={panelOpen ? "chevron-up" : "chevron-down"} size={16} color={colors.white} />
          </TouchableOpacity>
        }
      />

      <View style={styles.body}>
        <View style={styles.listPane}>
          <View style={styles.listFilterBar}>
            <TouchableOpacity style={styles.listFilterChip} onPress={() => openPicker("list")}>
              <Icon name="calendar" size={18} color={colors.primary} />
              <Text style={styles.listFilterText}>{listDate ? formatDateLong(listDate) : "All dates"}</Text>
              <Icon name="chevron-down" size={16} color={colors.textSecondary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setListDate(listDate ? null : new Date())}>
              <Text style={styles.listFilterAction}>{listDate ? "Show all" : "Today"}</Text>
            </TouchableOpacity>
          </View>

          {!!error && (
            <TouchableOpacity style={styles.inlineErrorBanner} onPress={load}>
              <Text style={styles.inlineErrorBannerText}>{error} Tap to retry.</Text>
            </TouchableOpacity>
          )}

          <SectionList
            sections={sections}
            keyExtractor={(p) => p.id}
            renderItem={({ item }) => (
              <OrderListRow order={item} numberLabel="Purchase No" isActive={item.id === activeId} onPress={() => setActiveId(item.id)} />
            )}
            renderSectionHeader={({ section }) => <Text style={styles.groupLabel}>{section.title}</Text>}
            stickySectionHeadersEnabled={false}
            showsVerticalScrollIndicator={false}
            onEndReached={() => setVisible((v) => v + PAGE_SIZE)}
            onEndReachedThreshold={0.4}
            refreshing={pulling}
            onRefresh={async () => { setPulling(true); await load(); setPulling(false); }}
            ListEmptyComponent={
              <View style={styles.emptyList}>
                {loading
                  ? <ActivityIndicator size="small" color={colors.primary} />
                  : <Text style={styles.emptyListText}>No purchases found</Text>}
              </View>
            }
          />
        </View>

        <View style={styles.detailPane}>
          {!active ? (
            <View style={styles.emptyDetail}>
              <Icon name="clipboard-text-outline" size={56} color={colors.textMuted} />
              <Text style={styles.emptyDetailText}>Select a purchase to view details</Text>
            </View>
          ) : (
            <View style={styles.detailWrap}>
              <View style={styles.tabRow}>
                <View style={[styles.tabBtn, styles.tabBtnActive]}>
                  <Text style={[styles.tabText, styles.tabTextActive]}>Overview</Text>
                </View>
              </View>

              <ScrollView style={styles.detailScroll} contentContainerStyle={styles.detailContent}>
                <View style={styles.detailHeaderRow}>
                  <View style={{ flex: 1, paddingRight: spacing.md }}>
                    <Text style={styles.detailCustomerName} numberOfLines={2}>{active.customer}</Text>
                    <Text style={styles.detailOrderId}>{active.invoiceNo}</Text>
                    {!!active.companyName && <Text style={styles.detailCompany}>{active.companyName}</Text>}
                  </View>
                  <View style={styles.detailHeaderRight}>
                    <Text style={styles.detailAmount}>{rupee(active.total)}</Text>
                    <Text style={styles.detailDate}>{formatDate(active.date)}</Text>
                  </View>
                </View>

                <Text style={styles.sectionHeading}>Item Summary</Text>
                <View style={styles.itemTableCard}>
                <ItemTable
  items={active.items}
  showSize={showSize}
  showBU={showBU}
/>
                </View>

                <Text style={styles.sectionHeading}>Purchase Summary</Text>
                <View style={styles.card}>
                  {active.discount > 0 && <SummaryRow label="Discount" value={`−${rupee(active.discount)}`} color="#DC2626" />}
                  {active.tax > 0 && <SummaryRow label="Tax" value={rupee(active.tax)} />}
                  <View style={[styles.salesSummaryRow, styles.salesSummaryTotalRow]}>
                    <Text style={styles.salesSummaryTotalLabel}>Grand Total</Text>
                    <Text style={styles.salesSummaryTotalValue}>{rupee(active.total)}</Text>
                  </View>
                  <SummaryRow label="Paid Amount" value={rupee(active.paid)} color="#16A34A" />
                  <SummaryRow label="Pending Amount" value={rupee(active.pending)} color="#DC2626" />
                </View>
              </ScrollView>

              <View style={styles.footerRow}>
                <TouchableOpacity style={styles.footerMoreBtn} onPress={() => setMenuOpen(true)}>
                  <Icon name="dots-horizontal" size={22} color={colors.textSecondary} />
                  <Text style={styles.footerMoreText}>More</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.footerTextBtn, active.status === "Paid" && { opacity: 0.45 }]}
                  disabled={active.status === "Paid"}
                  onPress={() => run(onPay)}
                >
                  <Text style={styles.footerTextBtnLabel}>Pay</Text>
                </TouchableOpacity>
               <TouchableOpacity style={styles.footerTextBtn} onPress={printPurchase}>
                  <Text style={styles.footerTextBtnLabel}>Print</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.footerTextBtn} onPress={share}>
                  <Text style={styles.footerTextBtnLabel}>Share</Text>
                </TouchableOpacity>
              </View>

              <MoreMenuModal
                noun="Purchase"
                visible={menuOpen}
                onClose={() => setMenuOpen(false)}
                onEdit={() => run(onEdit)}
                onDelete={() =>
                  Alert.alert("Delete Purchase", `Are you sure you want to delete ${active.invoiceNo}?`, [
                    { text: "Cancel", style: "cancel" },
                    { text: "Delete", style: "destructive", onPress: () => run(onDelete) },
                  ])
                }
                onAccount={() => run(onAccount)}
                deleteDisabled={active.paid > 0}
              />
            </View>
          )}
        </View>
      </View>

      <Modal visible={!!picker} transparent animationType="fade" onRequestClose={() => setPicker(null)}>
        <TouchableOpacity style={styles.summaryPickerOverlay} activeOpacity={1} onPress={() => setPicker(null)}>
          <TouchableOpacity activeOpacity={1} style={styles.summaryPickerCard}>
            <Text style={styles.summaryPickerTitle}>
              {picker === "list" ? "Filter purchases by date" : "Daily summary date"}
            </Text>
            <View style={styles.summaryPickerHeader}>
              <TouchableOpacity onPress={() => shiftMonth(-1)}>
                <Icon name="chevron-left" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text style={styles.summaryPickerMonthLabel}>
                {month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
              </Text>
              <TouchableOpacity onPress={() => shiftMonth(1)}>
                <Icon name="chevron-right" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <View style={styles.summaryPickerWeekRow}>
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                <Text key={i} style={styles.summaryPickerWeekDay}>{d}</Text>
              ))}
            </View>
            <View style={styles.summaryPickerGrid}>
              {getCalendarCells(month).map((cell, i) => {
                if (!cell) return <View key={i} style={styles.summaryPickerCell} />;
                const on = !!selected && dateKey(cell) === dateKey(selected);
                return (
                  <TouchableOpacity key={i} style={[styles.summaryPickerCell, on && styles.summaryPickerCellSelected]} onPress={() => pick(cell)}>
                    <Text style={[styles.summaryPickerCellText, dateKey(cell) === dateKey(new Date()) && styles.summaryPickerCellTextToday, on && styles.summaryPickerCellTextSelected]}>
                      {cell.getDate()}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TouchableOpacity style={styles.summaryPickerTodayBtn} onPress={() => pick(new Date())}>
              <Text style={styles.summaryPickerTodayBtnText}>Today</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {panelOpen && (
        <TouchableOpacity style={styles.dailySummaryBackdrop} activeOpacity={1} onPress={() => setPanelOpen(false)} />
      )}
      <Animated.View
        pointerEvents={panelOpen ? "auto" : "none"}
        style={[styles.dailySummaryPanel, {
          width: PANEL,
          transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [PANEL, 0] }) }],
        }]}
      >
        <SafeAreaView edges={["top", "right", "bottom"]} style={{ flex: 1 }}>
          <View style={styles.dailySummaryHeaderRow}>
            <Text style={styles.dailySummaryTitle}>Daily Purchase Summary</Text>
            <TouchableOpacity onPress={() => setPanelOpen(false)}>
              <Icon name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <View style={styles.dailySummaryDateRow}>
            <Text style={styles.dailySummaryDateText}>{formatDateLong(summaryDate)}</Text>
            <TouchableOpacity style={styles.dailySummaryChangeBtn} onPress={() => openPicker("summary")}>
              <Text style={styles.dailySummaryChangeBtnText}>Change</Text>
            </TouchableOpacity>
          </View>
       <View style={styles.dailySummaryActionRow}>
  <TouchableOpacity style={styles.dailySummaryPrintBtn} onPress={printSummary}>
    <Icon name="printer-outline" size={17} color={colors.primary} />
    <Text style={styles.dailySummaryPrintBtnText}>Print</Text>
  </TouchableOpacity>
</View>
          <View style={[styles.dailySummaryBody, { flex: 1 }]}>
            <ScrollView style={{ flex: 1 }}>
              {!dayItems.length && <Text style={styles.dailySummaryEmptyText}>No purchases found for this date.</Text>}
              {dayItems.map((i) => (
                <View key={i.id} style={styles.dailySummaryItemRow}>
                  <Text style={styles.dailySummaryItemName} numberOfLines={1}>{i.name}</Text>
                  <View style={styles.dailySummaryItemBottomLine}>
                    <Text style={styles.dailySummaryItemQtyRate}>
  {formatItemQty(i, showBU)}
  {" × "}
  {formatItemRate(i, showBU)}
</Text>
                    <Text style={styles.dailySummaryItemAmount}>{rupee(i.amount)}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
      <View style={styles.dailySummaryTotalsBox}>
  {[
    [dailyQuantity.label, dailyQuantity.value],
    ["TOTAL PURCHASES", rupee(dayTotal)],
  ].map(([l, v]) => (
    <View
      key={l}
      style={styles.dailySummaryTotalsRow}
    >
      <Text style={styles.dailySummaryTotalsLabel}>
        {l}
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
        {v}
      </Text>
    </View>
  ))}
</View>
          </View>
        </SafeAreaView>
      </Animated.View>
    </View>
  );
}