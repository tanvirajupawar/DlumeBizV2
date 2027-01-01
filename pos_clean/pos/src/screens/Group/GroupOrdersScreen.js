import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity } from "react-native";
import { fetchGroupCompanies, fetchGroupSales } from "../../api/group";
import { COLORS as colors } from "../../components/Colors";
// change to where OrdersScreen.js really is
import OrdersScreen, { styles } from "../Orders/OrdersScreen";

export default function GroupOrdersScreen({ onMenuPress, onAccount, onEditInvoice }) {
      const [companies, setCompanies] = useState([]);
  const [companyId, setCompanyId] = useState("all");

  // Returns data in the same shape as the /sales and /customer-returns responses
  const loadGroupData = useCallback(async () => {
    const [companyData, salesData] = await Promise.all([
      fetchGroupCompanies(),
      fetchGroupSales("all"),
    ]);
    setCompanies(companyData);

    const byId = Object.fromEntries(companyData.map((c) => [String(c._id), c]));

    const sales = salesData.map((sale) => {
      const company = byId[String(sale.company_id?._id || sale.company_id || "")];
      return {
        ...sale,
        branchName: company?.name || "Unknown company",
        orderCompany: company,
      };
    });

    // No group returns API yet, so returns are empty
    return [{ data: sales }, { data: [] }];
  }, []);

  const recordFilter = useCallback(
    (record) => companyId === "all" || record.branchId === String(companyId),
    [companyId]
  );

  const companyBar = (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ padding: 10, gap: 8 }}
      >
        {[{ _id: "all", name: "All companies" }, ...companies].map((c) => {
          const active = String(c._id) === String(companyId);
          return (
            <TouchableOpacity
              key={c._id}
              style={[styles.listFilterChip, active && { backgroundColor: colors.primary }]}
              onPress={() => setCompanyId(String(c._id))}
            >
              <Text style={[styles.listFilterText, active && { color: colors.white }]}>
                {c.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <OrdersScreen
      onMenuPress={onMenuPress}
      onAccount={onAccount}
      onEditInvoice={onEditInvoice}
      source={loadGroupData}
      topBar={companyBar}
      recordFilter={recordFilter}
    />
  );
}