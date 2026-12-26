import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Modal,
  Animated,
  Easing,
  Keyboard,
  ActivityIndicator,
  useWindowDimensions,
  StyleSheet,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";

export default function QuickAddItemModal({
  visible,
  saving,
  onClose,
  onSave,
  topOffset = 64, // height of the blue navbar
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [mounted, setMounted] = useState(visible);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");

  const [type, setType] = useState("");
  const typeRef = useRef(null);
  const nameRef = useRef(null);
  const priceRef = useRef(null);
  const shownRef = useRef(false);
  const progress = useRef(new Animated.Value(0)).current; // 0 = hidden, 1 = open

  const amount = Number(price);
  const canAdd = !!name.trim() && Number.isFinite(amount) && amount > 0;

  const slideIn = () => {
    shownRef.current = true;
    Animated.timing(progress, {
      toValue: 1,
      duration: 340,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      // Open the keyboard after the glide, so the two don't fight
      if (finished) nameRef.current?.focus();
    });
  };

  useEffect(() => {
    if (visible) {
      setName("");
      setPrice("");
                setType("");
      if (shownRef.current) slideIn(); // reopened while still closing
      else setMounted(true); // onShow starts the glide
    } else if (mounted) {
      Keyboard.dismiss();
      Animated.timing(progress, {
        toValue: 0,
        duration: 240,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished) return;
        shownRef.current = false;
        setMounted(false);
      });
    }
  }, [visible]);

  const handleAdd = () => {
    if (saving || !canAdd) return;
    onSave?.({
      product: name.trim(),
      mrp: amount,
                type: type.trim(),
      opening_stock: 10,
      stock: 10,
    });
  };

  const close = saving ? undefined : onClose;
  const top = insets.top + topOffset;
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [height - top, 0],
  });

  return (
    <Modal
      visible={mounted}
      transparent
      statusBarTranslucent
      animationType="none"
      onShow={slideIn}
      onRequestClose={close}
    >
      {/* The navbar stays visible above the sheet */}
      <TouchableOpacity style={{ height: top }} activeOpacity={1} onPress={close} />

      <View style={styles.area}>
        <Animated.View
          style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: progress }]}
        />

        <Animated.View style={[styles.sheet, { transform: [{ translateY }] }]}>
          <View style={styles.header}>
            <TouchableOpacity onPress={close} style={styles.headerBtn}>
              <MaterialCommunityIcons name="close" size={22} color="#0F172A" />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Add Item</Text>
            <View style={styles.headerBtn} />
          </View>

                    <View style={styles.fields}>
            <View style={styles.row}>
              <View style={[styles.inputBox, styles.half]}>
                <MaterialCommunityIcons name="tag-outline" size={18} color="#94A3B8" />
                <TextInput
                  ref={nameRef}
                  style={styles.input}
                  value={name}
                  onChangeText={setName}
                  placeholder="Item name"
                  placeholderTextColor="#94A3B8"
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => typeRef.current?.focus()}
                />
              </View>

              <View style={[styles.inputBox, styles.half]}>
                <MaterialCommunityIcons name="shape-outline" size={18} color="#94A3B8" />
                <TextInput
                  ref={typeRef}
                  style={styles.input}
                  value={type}
                  onChangeText={setType}
                  placeholder="Type"
                  placeholderTextColor="#94A3B8"
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => priceRef.current?.focus()}
                />
              </View>
            </View>

            <View style={styles.inputBox}>
              <MaterialCommunityIcons name="currency-inr" size={18} color="#94A3B8" />
              <TextInput
                ref={priceRef}
                style={styles.input}
                value={price}
                onChangeText={setPrice}
                placeholder="Price"
                placeholderTextColor="#94A3B8"
                keyboardType="decimal-pad"
                returnKeyType="done"
                onSubmitEditing={handleAdd}
              />
            </View>
          </View>

          <View style={styles.footer}>
            <TouchableOpacity onPress={close} disabled={saving} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleAdd}
              disabled={!canAdd || saving}
              style={[styles.addBtn, (!canAdd || saving) && styles.addBtnDisabled]}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.addBtnText}>Add</Text>
              )}
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  area: { flex: 1, overflow: "hidden" },
  backdrop: { backgroundColor: "rgba(15, 23, 42, 0.35)" },
  sheet: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  headerBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  headerTitle: {
    flex: 1,
    textAlign: "center",
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
  },
  fields: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    paddingHorizontal: 16,
    marginTop: 20,
    gap: 12,
  },
  row: { flexDirection: "row", gap: 12 },
  half: { flex: 1 },
  inputBox: {
    flexDirection: "row",
    alignItems: "center",
    height: 46,
    gap: 10,
    paddingHorizontal: 14,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    
  },
  input: { flex: 1, fontSize: 16, color: "#0F172A", padding: 0 },
  footer: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  cancelBtn: {
    minWidth: 96,
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 28,
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
  },
  cancelText: { fontSize: 14, fontWeight: "600", color: "#64748B" },
  addBtn: {
    minWidth: 96,
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 28,
    backgroundColor: "#2563EB",
    borderRadius: 10,
  },
  addBtnDisabled: { backgroundColor: "#CBD5E1" },
  addBtnText: { fontSize: 14, fontWeight: "700", color: "#FFFFFF" },
});