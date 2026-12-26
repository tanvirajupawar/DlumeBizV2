// screens/vendor/vendorsScreen.js
import React, { useCallback, useEffect, useState } from "react";
import { View, Modal, Alert, StyleSheet } from "react-native";

import Header from "../../components/Header";
import CustomerListScreen from "../Customer/CustomerListScreen";
import CustomerFormScreen from "../Customer/CustomerFormScreen";
import { fetchvendors, createvendor, updatevendor } from "../../api/purchase";

const idOf = (v) => v?._id || v?.id;

const nameOf = (v) =>
  v.customer_name || `${v.first_name || ""} ${v.last_name || ""}`.trim();

const toForm = (v) => ({
  name: nameOf(v),
  company_name: v.company_name || "",
  mobile: v.contact_no_1 || "",
  email: v.email || "",
  opening_balance: String(v.opening_balance ?? ""),
  address1: v.address_line_1 || "",
  address2: v.address_line_2 || "",
  city: v.city || "",
  state: v.state || "",
  pincode: v.pincode || "",
});

const toPayload = (f) => {
  const [first = "", ...rest] = (f.name || "").trim().split(/\s+/);
  return {
    first_name: first,
    last_name: rest.join(" "),
    company_name: f.company_name || "",
    contact_no_1: f.mobile || "",
    email: f.email || "",
    address_line_1: f.address1 || "",
    address_line_2: f.address2 || "",
    city: f.city || "",
    state: f.state || "",
    pincode: f.pincode || "",
    opening_balance: Number(f.opening_balance || 0),
  };
};

export default function vendorsScreen({ onMenuPress }) {
  const [vendors, setvendors] = useState([]);
  const [search, setSearch] = useState("");
  const [visible, setVisible] = useState(false);
  const [editing, setEditing] = useState(null); // null = add
  const [form, setForm] = useState({});

  const load = useCallback(async () => {
    try {
      const list = await fetchvendors();
      setvendors(Array.isArray(list) ? list : []);
    } catch (e) {
      console.log("vendor ERROR:", e.response?.data || e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const open = (vendor = null) => {
    setEditing(vendor);
    setForm(vendor ? toForm(vendor) : {});
    setVisible(true);
  };

  const save = async () => {
    if (!(form.name || "").trim()) {
      Alert.alert("Name required", "Enter the vendor name.");
      return;
    }
    try {
      if (editing) await updatevendor(idOf(editing), toPayload(form));
      else await createvendor(toPayload(form));
      await load();
      setVisible(false);
    } catch (e) {
      Alert.alert("Save Failed", e.response?.data?.message || "Unable to save vendor.");
    }
  };

  const toggleActive = async () => {
    try {
      await updatevendor(idOf(editing), { is_active: editing.is_active === false });
      await load();
      setVisible(false);
    } catch (e) {
      Alert.alert("Failed", e.response?.data?.message || "Unable to update vendor status.");
    }
  };

  return (
    <View style={styles.screen}>
      <Header
        title="vendors"
        screenName="customers"
        screenTitle=""
        hideScanner
        hideCustomer
        hideHeldCarts
        addLabel="Add vendor"
        onAddPress={() => open()}
        onMenuPress={onMenuPress}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by name, phone or company"
        returnButton={false}
      />

  <CustomerListScreen
  vendorMode
  hideOutstanding   // add
  hideActions       // add
  customers={vendors}
  searchValue={search}
  onCustomerPress={open}
/>

      <Modal visible={visible} animationType="slide" onRequestClose={() => setVisible(false)}>
        <CustomerFormScreen
          party="vendor"
          mode={editing ? "edit" : "add"}
          isActive={editing?.is_active !== false}
          onToggleActive={toggleActive}
          values={form}
          onChange={(field, text) => setForm((prev) => ({ ...prev, [field]: text }))}
          onBack={() => setVisible(false)}
          onSave={save}
        />
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
});