import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from "react-native";

import Header from "../../components/Header";
import { COLORS, SPACING, RADIUS } from "../../components/Colors";
import CustomerListScreen from "../Customer/CustomerListScreen";
import { fetchGroupCompanies, fetchGroupCustomers } from "../../api/group";

export default function GroupCustomersScreen({ onMenuPress, onPrintOutstandingReport }) {
  const [companies, setCompanies] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [companyId, setCompanyId] = useState("all");
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [companyData, customerData] = await Promise.all([
        fetchGroupCompanies(),
        fetchGroupCustomers("all"),
      ]);
      setCompanies(companyData);
      setCustomers(customerData);
    } catch (e) {
      console.log("GROUP CUSTOMERS ERROR:", e?.response?.data || e?.message);
      setError(e?.response?.data?.message || "Unable to load customers.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const names = Object.fromEntries(companies.map((c) => [String(c._id), c.name]));

    return customers
      .map((c) => ({ ...c, branchId: String(c.company_id?._id || c.company_id || "") }))
      .filter((c) => companyId === "all" || c.branchId === companyId)
      .map((c) => {
        if (companyId !== "all") return c;
        // In the combined list, show which company each customer belongs to
        const name = (c.customer_name || `${c.first_name || ""} ${c.last_name || ""}`).trim();
        const branch = names[c.branchId] || "Unknown company";
        return { ...c, customer_name: `${name || "Unnamed Customer"} (${branch})` };
      });
  }, [customers, companies, companyId]);

  const totalOutstanding = useMemo(
    () => visible.reduce((sum, c) => sum + Number(c.outstanding ?? c.remaining_outstanding ?? 0), 0),
    [visible]
  );

  // The table lists only active rows, so inactive ones are shown as their own view
  const tableRows = showInactive
    ? visible.filter((c) => c.is_active === false).map((c) => ({ ...c, is_active: true }))
    : visible;

  return (
    <View style={styles.screen}>
      <Header
        title="Customers"
        screenName="customers"
        onMenuPress={onMenuPress}
        totalOutstanding={totalOutstanding}
        onOutstandingReportPress={() => onPrintOutstandingReport?.(visible)}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by name, phone or company"
        hideScanner
        hideCustomer
        hideHeldCarts
        hideViewHeldCarts
        hideMore
        hideAdd
      />

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {[{ _id: "all", name: "All companies" }, ...companies].map((c) => {
            const active = String(c._id) === companyId;
            return (
              <TouchableOpacity
                key={c._id}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setCompanyId(String(c._id))}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.name}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {showInactive && (
        <TouchableOpacity style={styles.notice} onPress={() => setShowInactive(false)}>
          <Text style={styles.noticeText}>Showing inactive customers. Tap to go back.</Text>
        </TouchableOpacity>
      )}

      {!!error && (
        <TouchableOpacity style={styles.notice} onPress={load}>
          <Text style={styles.error}>{error} Tap to retry.</Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <ActivityIndicator style={{ marginTop: SPACING.lg }} color={COLORS.blue} />
      ) : (
        // vendorMode makes the table read-only and uses the outstanding sent with each row
        <CustomerListScreen
          vendorMode
          customers={tableRows}
          searchValue={search}
          onOpenInactiveCustomers={() => setShowInactive(true)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.card },
  chips: { padding: 10, gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.divider,
  },
chipActive: {
  backgroundColor: "#2563EB",
  borderColor: "#2563EB",
},
chipTextActive: {
  color: "#FFFFFF",
},
  chipText: { fontSize: 14.5, fontWeight: "700", color: COLORS.textPrimary },
  chipTextActive: { color: COLORS.textOnDark },
  notice: { paddingHorizontal: SPACING.lg, paddingVertical: 10, backgroundColor: COLORS.bg },
  noticeText: { fontSize: 14, fontWeight: "700", color: COLORS.textSecondary },
  error: { fontSize: 14, fontWeight: "700", color: COLORS.danger },
});