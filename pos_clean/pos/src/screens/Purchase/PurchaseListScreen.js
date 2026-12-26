// src/screens/Purchase/PurchaseListScreen.js
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TouchableOpacity, ScrollView, SectionList, ActivityIndicator, Modal, Alert, Animated } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons as Icon } from "@expo/vector-icons";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import Header from "../../components/Header";
import { COLORS as colors, SPACING as spacing } from "../../components/Colors";
import { fetchPurchases } from "../../api/purchase";
import { getCached, setCached, getCachedSync } from "../../utils/cache";
import { useAuth } from "../../context/AuthContext";
// Adjust this path to where your Orders screen lives
import {
  OrderListRow, ItemTable, MoreMenuModal, styles,
  getCalendarCells, dateKey, formatDate, formatDateLong, money,
} from "../Orders/OrdersScreen";

const CACHE_KEY = "purchases:list:v1";
const PAGE_SIZE = 40;
const PANEL = 380;
const rupee = (n) => `₹${money(n)}`;

const mapPurchase = (p) => {
  const v = p.vendor_id || {};
  const person = `${v.first_name || ""} ${v.last_name || ""}`.trim();
  const total = Number(p.total_amount || 0);
  const paid = Number(p.amount_paid || 0);
  const pending = Math.max(total - paid, 0);
  const items = (p.items || []).map((d, i) => {
    const prod = d.product_id || {};
    return {
      id: d._id || `${p._id}-${i}`,
      name: d.product_name || prod.product || prod.name || "—",
      type: d.type || prod.type || "",
      size: d.size || prod.size || "",
      description: d.description || prod.description || "",
      bags: Number(d.bags || 0),
      units: Number(d.units_per_bag ?? d.units ?? 0),
      qty: Number(d.qty || 0),
      rate: Number(d.rate || 0),
      amount: Number(d.amount || 0),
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

const toHtml = (title, rows, totals) => {
  const safe = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<html><body style="font-family:Arial"><h2>${safe(title)}</h2>
  <table width="100%" cellpadding="6" border="1" style="border-collapse:collapse">
  <tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr>
  ${rows.map((i) => `<tr><td>${safe(i.name)}</td><td>${i.qty}</td><td>${rupee(i.rate)}</td><td>${rupee(i.amount)}</td></tr>`).join("")}
  </table>${totals.map(([l, v]) => `<p>${l}: <b>${v}</b></p>`).join("")}</body></html>`;
};

const SummaryRow = ({ label, value, color }) => (
  <View style={styles.salesSummaryRow}>
    <Text style={styles.salesSummaryLabel}>{label}</Text>
    <Text style={[styles.salesSummaryValue, color && { color }]}>{value}</Text>
  </View>
);

// onPay / onEdit / onDelete / onAccount connect to your purchase flows
export default function PurchaseListScreen({ onMenuPress, onPay, onEdit, onDelete, onAccount }) {
  const { company } = useAuth();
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
  const dayQty = dayItems.reduce((s, i) => s + i.qty, 0);
  const dayTotal = dayItems.reduce((s, i) => s + i.amount, 0);

  const purchaseHtml = () =>
    toHtml(`Purchase ${active.invoiceNo} · ${active.customer} · ${formatDate(active.date)}`, active.items, [
      ["Discount", rupee(active.discount)], ["Total", rupee(active.total)], ["Paid", rupee(active.paid)],
    ]);

  const print = (html) => Print.printAsync({ html }).catch((e) => Alert.alert("Print Failed", e.message));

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
                    showSize={company?.show_size !== false}
                    showBU={company?.show_bags_units !== false}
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
                <TouchableOpacity style={styles.footerTextBtn} onPress={() => print(purchaseHtml())}>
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
            <TouchableOpacity
              style={styles.dailySummaryPrintBtn}
              onPress={() =>
                dayItems.length
                  ? print(toHtml(`Purchases ${formatDateLong(summaryDate)}`, dayItems, [["Total items", dayQty], ["Total", rupee(dayTotal)]]))
                  : Alert.alert("No Purchases", "There is nothing to print for this date.")
              }
            >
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
                    <Text style={styles.dailySummaryItemQtyRate}>{i.qty} × {rupee(i.rate)}</Text>
                    <Text style={styles.dailySummaryItemAmount}>{rupee(i.amount)}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
            <View style={styles.dailySummaryTotalsBox}>
              {[["TOTAL ITEMS", dayQty], ["TOTAL PURCHASES", rupee(dayTotal)]].map(([l, v]) => (
                <View key={l} style={styles.dailySummaryTotalsRow}>
                  <Text style={styles.dailySummaryTotalsLabel}>{l}</Text>
                  <Text style={styles.dailySummaryTotalsValue}>{v}</Text>
                </View>
              ))}
            </View>
          </View>
        </SafeAreaView>
      </Animated.View>
    </View>
  );
}