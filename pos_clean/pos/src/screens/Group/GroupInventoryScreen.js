
import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from "react-native";

import { COLORS, SPACING, RADIUS } from "../../components/Colors";
import Header from "../../components/Header";
import ProductCatalogScreen from "../ProductCatalog/ProductCatalogScreen";
import {
  fetchGroupCompanies,
  fetchGroupInventory,
} from "../../api/group";

const ALL_CATEGORY = { _id: "__all__", category: "All" };

export default function GroupInventoryScreen({ onMenuPress }) {
  const [companies, setCompanies] = useState([]);
  const [products, setProducts] = useState([]);
  const [companyId, setCompanyId] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (selectedCompany = "all") => {
    setLoading(true);
    setError("");

    try {
      const [companyData, productData] = await Promise.all([
        fetchGroupCompanies(),
        fetchGroupInventory(selectedCompany),
      ]);

      setCompanies(companyData || []);
      setProducts(productData || []);
    } catch (e) {
      console.log(
        "GROUP INVENTORY ERROR:",
        e?.response?.data || e?.message
      );

      setError(
        e?.response?.data?.message || "Unable to load inventory."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load("all");
  }, [load]);

  const handleCompanyChange = (id) => {
    const selected = String(id);
    setCompanyId(selected);
    load(selected);
  };

  return (
    <View style={styles.screen}>
      {/* Header */}
      <Header
  title="Inventory"
  onMenuPress={onMenuPress}
  hideScanner
  hideCustomer
  hideHeldCarts
  hideViewHeldCarts
  hideMore
  hideAdd
/>

      {/* Company tabs below Header */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        style={styles.tabsContainer}
      >
        {[
          { _id: "all", name: "All companies" },
          ...companies,
        ].map((company) => {
          const active = String(company._id) === companyId;

          return (
            <TouchableOpacity
              key={company._id}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => handleCompanyChange(company._id)}
            >
              <Text
                style={[
                  styles.chipText,
                  active && styles.chipTextActive,
                ]}
              >
                {company.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Error */}
      {!!error && (
        <TouchableOpacity
          style={styles.notice}
          onPress={() => load(companyId)}
        >
          <Text style={styles.error}>
            {error} Tap to retry.
          </Text>
        </TouchableOpacity>
      )}

      {/* Inventory */}
      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={COLORS.blue} />
        </View>
      ) : (
        <ProductCatalogScreen
          readOnly
          products={products}
          refreshProducts={() => load(companyId)}
          searchValue={search}
          onSearchChange={setSearch}
          onMenuPress={onMenuPress}
          selectedCategory={ALL_CATEGORY}
          categories={[]}
          refreshCategories={async () => {}}
          registerAddProductTrigger={() => {}}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.card,
  },
  tabsContainer: {
    flexGrow: 0,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  chips: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 8,
  },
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

  chipText: {
    fontSize: 14.5,
    fontWeight: "700",
    color: COLORS.textPrimary,
  },
  chipTextActive: {
    color: COLORS.textOnDark,
  },
  notice: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: 10,
    backgroundColor: COLORS.bg,
  },
  error: {
    fontSize: 14,
    fontWeight: "700",
    color: COLORS.danger,
  },
});
