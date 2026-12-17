
import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Modal,
  Animated,
  Keyboard,
  Platform,
  ActivityIndicator,
  useWindowDimensions,
  StyleSheet,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";

export default function QuickAddItemModal({
  visible,
  saving,
  onClose,
  onSave,
  topOffset = 72,
}) {
  const { height } = useWindowDimensions();

  const [mounted, setMounted] = useState(visible);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");

  const priceRef = useRef(null);
  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  const amount = Number(price);
const canAdd =
  !!name.trim() &&
  !!price.trim() &&
  Number.isFinite(amount) &&
  amount > 0;

  useEffect(() => {
if (visible) {
  setName("");
  setPrice("");
  setMounted(true);

      translateY.setValue(height);

      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 250,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 0,
          duration: 280,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (mounted) {
      Keyboard.dismiss();

      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: height,
          duration: 220,
          useNativeDriver: true,
        }),
      ]).start(() => setMounted(false));
    }
  }, [visible]);

const handleAdd = () => {
  if (saving || !canAdd) return;

  onSave?.({
    product: name.trim(),
    mrp: amount,
    opening_stock: 10,
    stock: 10,
  });
};

  return (
  <Modal
  visible={mounted}
  transparent
  animationType="none"
  onRequestClose={saving ? undefined : onClose}
>
     <SafeAreaView style={styles.root}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.backdrop,
            { opacity: backdropOpacity },
          ]}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={saving ? undefined : onClose}
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            { transform: [{ translateY }] },
          ]}
        >
          <View style={styles.header}>
            <TouchableOpacity
              onPress={onClose}
              disabled={saving}
              style={styles.headerBtn}
            >
              <MaterialCommunityIcons
                name="close"
                size={22}
                color="#0F172A"
              />
            </TouchableOpacity>

            <View style={styles.headerTextBlock}>
              <Text style={styles.headerTitle}>Add Item</Text>
            </View>
          </View>

          <View style={styles.fieldsRow}>
            <View style={styles.inputBox}>
              <MaterialCommunityIcons
                name="tag-outline"
                size={18}
                color="#94A3B8"
              />

              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder="Item name"
                placeholderTextColor="#94A3B8"
                autoFocus
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => priceRef.current?.focus()}
              />
            </View>

            <View style={styles.inputBox}>
              <MaterialCommunityIcons
                name="currency-inr"
                size={18}
                color="#94A3B8"
              />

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
            <TouchableOpacity
              onPress={onClose}
              disabled={saving}
              style={styles.cancelBtn}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.addBtn,
                (!canAdd || saving) && styles.addBtnDisabled,
              ]}
              onPress={handleAdd}
              disabled={!canAdd || saving}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.addBtnText}>Add</Text>
              )}
            </TouchableOpacity>
          </View>
        </Animated.View>
   </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
root: {
  flex: 1,
  backgroundColor: "#FFFFFF",
},
  backdrop: {
    backgroundColor: "rgba(15, 23, 42, 0.55)",
  },
sheet: {
  flex: 1,
  width: "100%",
  height: "100%",
  backgroundColor: "#FFFFFF",
  borderRadius: 0,
  overflow: "hidden",
},
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    gap: 8,
  },
  headerBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTextBlock: {
    flex: 1,
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#0F172A",
  },
  fieldsRow: {
    flexDirection: "column",
    gap: 12,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    paddingHorizontal: 16,
    marginTop: 20,
    marginBottom: 8,
  },
  inputBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 14,
    height: 52,
    gap: 10,
  },
  input: {
    flex: 1,
    fontSize: 16,
    color: "#0F172A",
    padding: 0,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  cancelBtn: {
    paddingVertical: 12,
    paddingHorizontal: 28,
    minWidth: 96,
    alignItems: "center",
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
  },
  cancelText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#64748B",
  },
  addBtn: {
    paddingVertical: 12,
    paddingHorizontal: 28,
    backgroundColor: "#2563EB",
    borderRadius: 10,
    minWidth: 96,
    alignItems: "center",
  },
  addBtnDisabled: {
    backgroundColor: "#CBD5E1",
  },
  addBtnText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
