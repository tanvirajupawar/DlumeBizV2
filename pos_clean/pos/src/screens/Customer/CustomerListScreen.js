import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  Pressable,
  FlatList,
  ScrollView,
  Modal,
  StyleSheet,
  ActivityIndicator,
} from "react-native";

import { COLORS, SPACING } from "../../components/Colors";
import {
  fetchAllCustomerOutstanding,
} from "../../api/customer";
// ── Field helpers ──────────────────────────────────────────────

const getName = (c) =>
  (
    c.customer_name ||
    `${c.first_name || ""} ${c.last_name || ""}`
  ).trim() || "Unnamed Customer";

const getPhone = (c) => c.contact_no_1 || "";

const getCompany = (c) => c.company_name || c.company || "";

const isInactive = (c) => c?.is_active === false;

const money = (value) =>
  "₹" +
  Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

// ── Muted "closed" palette for inactive customers ──────────────

const MUTED = {
  rowBg: "#F3F4F6",
  text: "#9CA3AF",
  pillBg: "#E5E7EB",
  pillText: "#6B7280",
  border: "#D1D5DB",
};

// ── Print summary ranges ───────────────────────────────────────

const SUMMARY_RANGES = [
  { key: "1d", label: "1 Day", days: 1 },
  { key: "1w", label: "1 Week", days: 7 },
  { key: "1m", label: "1 Month", months: 1 },
  { key: "3m", label: "3 Months", months: 3 },
  { key: "6m", label: "6 Months", months: 6 },
  { key: "all", label: "All" },
];

const getRangeStart = (range) => {
  if (!range.days && !range.months) return null; // "all"
  const d = new Date();
  if (range.days) d.setDate(d.getDate() - range.days);
  if (range.months) d.setMonth(d.getMonth() - range.months);
  return d;
};

// ──────────────────────────────────────────────────────────────

export default function CustomerListScreen({
  customers = [],
  onCustomerPress,
  onPayPress,
  onPrintSummary,
  searchValue = "",
  onOpenInactiveCustomers,
  outstandingRefreshKey = 0,
   vendorMode = false, 
}) {
const search = searchValue;
const [summaryCustomer, setSummaryCustomer] = useState(null);

const [outstandingById, setOutstandingById] = useState({});


// Fetch all customer outstanding balances in ONE API request
useEffect(() => {
    if (vendorMode) return; 
  let active = true;

  const loadCustomerOutstanding = async () => {
    try {
      const response = await fetchAllCustomerOutstanding();

      const rows = response?.data || [];

      if (!active) return;

      const outstandingMap = {};

      rows.forEach((item) => {
        const customerId = String(
          item.customer_id || item._id || item.id || ""
        );

        if (!customerId) return;

        outstandingMap[customerId] = Number(
          item.outstanding || 0
        );
      });

      setOutstandingById(outstandingMap);
    } catch (error) {
      console.log(
        "CUSTOMER OUTSTANDING FETCH ERROR:",
        error?.response?.data || error?.message
      );
    }
  };

  loadCustomerOutstanding();

  return () => {
    active = false;
  };
}, [outstandingRefreshKey, vendorMode]);

  const handleSelectRange = (range) => {
    const customer = summaryCustomer;
    setSummaryCustomer(null);
    onPrintSummary?.(customer, {
      key: range.key,
      label: range.label,
      from: getRangeStart(range), // Date or null for "all"
      to: new Date(),
    });
  };

  // Search across ALL customers (active + inactive)
  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;

    return customers.filter((c) => {
      const name = getName(c).toLowerCase();
      const phone = String(getPhone(c)).toLowerCase();
      const company = getCompany(c).toLowerCase();

      return (
        name.includes(q) || phone.includes(q) || company.includes(q)
      );
    });
  }, [customers, search]);

  // Active first, then a divider, then inactive. Sr numbers run straight through.
const listData = useMemo(() => {
  const active = filteredCustomers.filter((c) => !isInactive(c));
  const inactive = filteredCustomers.filter(isInactive);

  const rows = active.map((c, i) => ({
    type: "customer",
    customer: c,
    sr: i + 1,
  }));

  if (inactive.length > 0) {
    rows.push({
      type: "divider",
      count: inactive.length,
    });
  }

  return rows;
}, [filteredCustomers]);

  const renderRow = ({ item: entry }) => {
    // ── Divider between active and inactive ──
if (entry.type === "divider") {
  return (
    <Pressable
      onPress={() => onOpenInactiveCustomers?.()}
      style={styles.sectionDivider}
    >
      <Text style={styles.sectionDividerText}>
        Inactive customers ({entry.count}) 
      </Text>
    </Pressable>
  );
}

const item = entry.customer;
const inactive = isInactive(item);

const customerKey = String(
  item?._id ||
  item?.id ||
  item?.customer_id ||
  ""
);

const outstanding = vendorMode
  ? item.outstanding ?? item.remaining_outstanding
  : outstandingById[customerKey];
const hasOutstanding = outstanding !== undefined && outstanding !== null;

    return (
      <Pressable
        disabled={vendorMode} 
        onPress={() => onCustomerPress?.(item)}
        style={({ pressed }) => [
          styles.tr,
          inactive && styles.trInactive,
          pressed && styles.trPressed,
        ]}
      >
   <Text
  style={[styles.td, styles.colSr, inactive && styles.mutedText]}
  numberOfLines={1}
>
  {entry.sr}
</Text>

<Text
  style={[
    styles.td,
    styles.colCompany,
    inactive && styles.mutedText,
    !inactive && styles.companyText,
  ]}
  numberOfLines={1}
>
  {getCompany(item) || "—"}
</Text>

<View style={[styles.colName, styles.nameCell]}>
  <Text
    style={[
      styles.tdName,
      inactive && styles.mutedText,
      styles.nameText,
    ]}
    numberOfLines={1}
  >
    {getName(item)}
  </Text>

  {inactive && (
    <View style={styles.inactivePill}>
      <Text style={styles.inactivePillText}>Inactive</Text>
    </View>
  )}
</View>

      

<Text
  style={[styles.td, styles.colPhone, inactive && styles.mutedText]}
  numberOfLines={1}
>
  {getPhone(item) || "—"}
</Text>

        <Text
          style={[
            styles.tdMoney,
            styles.colOutstanding,
            inactive ? styles.mutedText : outstanding > 0 && styles.tdDue,
          ]}
          numberOfLines={1}
        >
          {hasOutstanding ? (
            money(outstanding)
          ) : vendorMode ? (
            "—"
          ) : (
            <ActivityIndicator size="small" color={COLORS.blue} />
          )}
        </Text>

        <View style={styles.colActions}>
          <Pressable
            disabled={vendorMode}
            onPress={(event) => {
              event.stopPropagation?.();
              setSummaryCustomer(item);
            }}
            style={({ pressed }) => [
              styles.printButton,
              (inactive || vendorMode) && styles.printButtonInactive,
              pressed && styles.buttonPressed,
            ]}
          >
            <Text
              style={[
                styles.printButtonText,
                (inactive || vendorMode) && styles.buttonTextInactive,
              ]}
            >
              PRINT
            </Text>
          </Pressable>

          <Pressable
            disabled={inactive || vendorMode}
            onPress={(event) => {
              event.stopPropagation?.();
              onPayPress?.(item);
            }}
            style={({ pressed }) => [
              styles.payButton,
              (inactive || vendorMode) && styles.payButtonInactive,
              pressed && styles.buttonPressed,
            ]}
          >
            <Text
              style={[
                styles.payButtonText,
                (inactive || vendorMode) && styles.buttonTextInactive,
              ]}
            >
              PAY
            </Text>
          </Pressable>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.horizontalContent}
      >
        <View style={styles.table}>
          {/* Table Header */}
          <View style={[styles.tr, styles.thRow]}>
         <Text style={[styles.th, styles.colSr]}>Sr</Text>
<Text style={[styles.th, styles.colCompany]}>Company</Text>
<Text style={[styles.th, styles.colName]}>Name</Text>
<Text style={[styles.th, styles.colPhone]}>Phone</Text>
           
                <Text style={[styles.th, styles.colOutstanding]}>
                  Outstanding
                </Text>
                <View style={styles.colActions}>
                  <Text style={styles.th}>Action</Text>
                </View>
         
          </View>

          {/* Customer Rows */}
          {listData.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>
                {search.trim()
                  ? "No matching customers"
                  : "No customers found"}
              </Text>
            </View>
          ) : (
            <FlatList
              data={listData}
              keyExtractor={(entry, index) =>
                entry.type === "divider"
                  ? "inactive-divider"
                  : String(entry.customer._id || entry.customer.id || index)
              }
              renderItem={renderRow}
              ItemSeparatorComponent={() => (
                <View style={styles.rowDivider} />
              )}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            />
          )}
        </View>
      </ScrollView>

      {/* Print Summary Modal */}
      <Modal
        visible={!!summaryCustomer}
        transparent
        animationType="fade"
        onRequestClose={() => setSummaryCustomer(null)}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => setSummaryCustomer(null)}
        >
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderText}>
                <Text style={styles.modalTitle}>Print Summary</Text>
                <Text style={styles.modalSubtitle} numberOfLines={1}>
                  {summaryCustomer ? getName(summaryCustomer) : ""}
                </Text>
              </View>

              <Pressable
                onPress={() => setSummaryCustomer(null)}
                hitSlop={10}
                style={styles.closeButton}
              >
                <Text style={styles.closeText}>✕</Text>
              </Pressable>
            </View>

            <Text style={styles.modalLabel}>SELECT PERIOD</Text>

            <View style={styles.rangeGrid}>
              {SUMMARY_RANGES.map((range) => (
                <Pressable
                  key={range.key}
                  onPress={() => handleSelectRange(range)}
                  style={({ pressed }) => [
                    styles.rangeChip,
                    pressed && styles.rangeChipPressed,
                  ]}
                >
                  <Text style={styles.rangeChipText}>{range.label}</Text>
                </Pressable>
              ))}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: "100%",
    backgroundColor: COLORS.card,
  },

  horizontalContent: {
    flexGrow: 1,
    width: "100%",
  },

  table: {
    flex: 1,
    width: "100%",
    minWidth: 820,
    backgroundColor: COLORS.card,
  },

  // ── Rows ──
  tr: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.lg,
    paddingVertical: 14,
  },

  trInactive: {
    backgroundColor: MUTED.rowBg,
  },

  thRow: {
    backgroundColor: COLORS.bg,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },

  rowDivider: {
    height: 1,
    backgroundColor: COLORS.divider,
  },

  trPressed: {
    opacity: 0.6,
  },

  // ── Section divider (Active → Inactive) ──
  sectionDivider: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: 10,
    backgroundColor: COLORS.bg,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.divider,
  },

  sectionDividerText: {
    fontSize: 13,
    fontWeight: "700",
     color: "#D32F2F",
  },

  // ── Text ──
  th: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },

  td: {
    fontSize: 16,
    color: COLORS.textPrimary,
  },

  tdName: {
    fontSize: 17,
    fontWeight: "600",
    color: COLORS.blue,
  },

  tdMoney: {
    fontSize: 16,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },

  tdDue: {
    color: COLORS.danger,
  },

  mutedText: {
    color: MUTED.text,
  },

  // ── Name cell with inactive pill ──
  nameCell: {
    flexDirection: "row",
    alignItems: "center",
  },

  nameText: {
    flexShrink: 1,
  },

  inactivePill: {
    marginLeft: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: MUTED.pillBg,
  },

  inactivePillText: {
    fontSize: 11,
    fontWeight: "700",
    color: MUTED.pillText,
  },

  // ── Columns (same styles used by header + rows, so they always align) ──
  colSr: {
    flex: 0.5,
    paddingRight: SPACING.md,
  },

  colName: {
    flex: 2,
    paddingRight: SPACING.md,
  },

  colPhone: {
    flex: 1.4,
    paddingRight: SPACING.md,
  },

  colCompany: {
    flex: 1.8,
    paddingRight: SPACING.md,
  },

  colOutstanding: {
    flex: 1.4,
    paddingRight: SPACING.md,
  },

  // Fixed width so buttons never overflow and header lines up
  colActions: {
    width: 190,
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },

  // ── Empty ──
  emptyBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 50,
  },

  emptyTitle: {
    fontSize: 17,
    fontWeight: "600",
    color: COLORS.textSecondary,
  },

  // ── Buttons ──
  payButton: {
    width: 80,
    height: 38,
    borderRadius: 8,
    backgroundColor: COLORS.blue,
    borderWidth: 1.5,
    borderColor: COLORS.blue,
    alignItems: "center",
    justifyContent: "center",
  },

  payButtonInactive: {
    backgroundColor: MUTED.pillBg,
    borderColor: MUTED.border,
  },

  payButtonText: {
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.4,
    color: COLORS.textOnDark,
  },

  printButton: {
    width: 80,
    height: 38,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: COLORS.blue,
    backgroundColor: COLORS.card,
    alignItems: "center",
    justifyContent: "center",
  },

  printButtonInactive: {
    borderColor: MUTED.border,
    backgroundColor: MUTED.rowBg,
  },

  printButtonText: {
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.4,
    color: COLORS.blue,
  },

  buttonTextInactive: {
    color: MUTED.text,
  },

  buttonPressed: {
    opacity: 0.7,
  },

  // ── Modal ──
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },

  modalCard: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 20,
  },

  modalHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 16,
  },

  modalHeaderText: {
    flex: 1,
    paddingRight: 10,
  },

  modalTitle: {
    fontSize: 19,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },

  modalSubtitle: {
    fontSize: 15,
    color: COLORS.textSecondary,
    marginTop: 2,
  },

  closeButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.bg,
    alignItems: "center",
    justifyContent: "center",
  },

  closeText: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.textSecondary,
  },

  modalLabel: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
    marginBottom: 10,
  },

  rangeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },

  rangeChip: {
    width: "31%",
    height: 46,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.divider,
    backgroundColor: COLORS.bg,
    alignItems: "center",
    justifyContent: "center",
  },

  rangeChipPressed: {
    borderColor: COLORS.blue,
    opacity: 0.8,
  },

  rangeChipText: {
    fontSize: 15,
    fontWeight: "600",
    color: COLORS.textPrimary,
  },
  companyText: {
  color: "#2563EB",
  fontSize: 16,
  fontWeight: "700",
},
});