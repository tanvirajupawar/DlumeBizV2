
import React, {
  useState,
  useEffect,
  useCallback,
  memo,
} from 'react';

import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';

import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import {
  getProductUOM,
  isMeasurementUnit,
} from "../utils/quantityUtils";

import {
  COLORS as colors,
  SPACING as spacing,
  RADIUS as radii,
} from "./Colors";

const CARD_GAP = 5;
const GRID_PADDING_H = spacing.md;
const GRID_PADDING_TOP = 12;
const TAB_BAR_HEIGHT = 52;

const ProductCard = memo(function ProductCard({
  product,
  cardWidth,
  onPress,
  onLongPress,
  priceMode,
}) {
  const name = product.product || product.name || 'Unnamed';

  const baseUOM = getProductUOM(product);

const isMeasuredProduct =
  isMeasurementUnit(baseUOM);

  const type =
    product.type ||
    product.product_type ||
    product.category_name ||
    '';

  const displayName = type ? `${name} - ${type}` : name;

  const isLongName = displayName.length > 18;

  const size = product.size
    ? String(product.size).trim()
    : '';

const price = Number(
  priceMode === "purchase"
    ? product.purchase_price ?? product.cost_price ?? 0
    : product.price || 0
);

  const imageUri = product.image
    ? String(product.image).trim()
    : null;

  const productId = String(product._id || product.id);

  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [imageUri]);

  const initials = (name || "?")
    .trim()
    .split(" ")
    .map(word => word.charAt(0))
    .join("")
    .substring(0, 2)
    .toUpperCase();

  return (
    <TouchableOpacity
      style={[
        styles.card,
        {
          width: cardWidth,
          marginRight: CARD_GAP,
          marginBottom: CARD_GAP,
        },
      ]}
      activeOpacity={1}
      onPress={() => onPress?.(product)}
    onLongPress={() => onLongPress?.(product)}
      delayLongPress={400}
    >
      <View
        style={[
          styles.imageWrap,
          isLongName && styles.imageWrapSmall,
        ]}
      >
        <View style={styles.imageBackground}>
          {imageUri && !imageError ? (
            <Image
              key={productId}
              source={{ uri: imageUri }}
              style={styles.productImage}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={productId}
              transition={150}
              onError={() => setImageError(true)}
            />
          ) : (
            <Text style={styles.imageInitials}>
              {initials}
            </Text>
          )}
        </View>

        {!!size && (
          <View style={styles.sizeRibbon}>
            <Text style={styles.sizeRibbonText} numberOfLines={1}>
              {size}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.nameWrap}>
        <Text
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.82}
          style={[
            styles.nameText,
            isLongName && styles.nameTextSmall,
          ]}
        >
          {displayName}
        </Text>
      </View>

     <View style={styles.priceWrap}>
  <Text
    style={styles.priceText}
    numberOfLines={1}
    adjustsFontSizeToFit
    minimumFontScale={0.75}
  >
    ₹{price.toLocaleString("en-IN")}
    {isMeasuredProduct ? ` / ${baseUOM}` : ""}
  </Text>
</View>
    </TouchableOpacity>
  );
});

export default function OrderPane({
  categories,
  activeCategory,
  onSelectCategory,
  products,
  onProductPress,
  onProductLongPress,
  onAddItem,
    priceMode, 
}) {
  const [containerWidth, setContainerWidth] = useState(0);

  const numColumns = 5;

  const cardWidth =
    containerWidth > 0
      ? Math.floor(
          (
            containerWidth -
            GRID_PADDING_H * 2 -
            CARD_GAP * (numColumns - 1)
          ) / numColumns
        )
      : 0;

  const keyExtractor = useCallback(
    (item) => String(item._id || item.id),
    []
  );

  const renderProduct = useCallback(
    ({ item }) => (
      <ProductCard
        product={item}
        cardWidth={cardWidth}
        onPress={onProductPress}
        onLongPress={onProductLongPress}
         priceMode={priceMode} 
      />
    ),
     [cardWidth, onProductPress, onProductLongPress, priceMode] 
  );

  const renderCategory = useCallback(
    ({ item }) => {
      const active =
        String(item._id) === String(activeCategory);

      return (
        <TouchableOpacity
          style={styles.tab}
          onPress={() => onSelectCategory?.(item._id)}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.tabText,
              active && styles.tabTextActive,
            ]}
          >
            {item.category}
          </Text>

          <View
            style={[
              styles.tabUnderline,
              !active && styles.tabUnderlineHidden,
            ]}
          />
        </TouchableOpacity>
      );
    },
    [activeCategory, onSelectCategory]
  );

  return (
    <View
      style={styles.panel}
      onLayout={(e) =>
        setContainerWidth(e.nativeEvent.layout.width)
      }
    >
      <View style={styles.tabBarWrapper}>
        <FlatList
          data={categories}
          horizontal
          keyExtractor={keyExtractor}
          renderItem={renderCategory}
          showsHorizontalScrollIndicator={false}
          style={styles.tabBarList}
          contentContainerStyle={styles.tabRow}
          initialNumToRender={8}
        />

        <TouchableOpacity
          style={styles.addItemButton}
          onPress={() => onAddItem?.()}
          activeOpacity={0.8}
        >
          <Feather name="plus" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {products.length === 0 ? (
        <View style={styles.emptyState}>
          <Feather
            name="package"
            size={40}
            color={colors.textSecondary}
          />
          <Text style={styles.emptyText}>
            No products found
          </Text>
        </View>
      ) : (
        containerWidth > 0 && (
          <FlatList
            data={products}
            key={numColumns}
            keyExtractor={keyExtractor}
            numColumns={numColumns}
            renderItem={renderProduct}
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.gridContent}
            columnWrapperStyle={{
              justifyContent: "flex-start",
            }}

            initialNumToRender={15}
            maxToRenderPerBatch={10}
            updateCellsBatchingPeriod={50}
            windowSize={5}
            removeClippedSubviews={true}
          />
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },

tabBarList: {
  flex: 1,
  minWidth: 0,
  flexShrink: 1,
},

  tabRow: {
    paddingHorizontal: GRID_PADDING_H,
    height: TAB_BAR_HEIGHT,
  },

  tab: {
    height: TAB_BAR_HEIGHT,
    marginRight: 20,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },

  tabText: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.textSecondary,
  },

  tabTextActive: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.textPrimary,
  },

  tabUnderline: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    backgroundColor: colors.primary,
  },

  tabUnderlineHidden: {
    backgroundColor: 'transparent',
  },

  card: {
    height: 190,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: colors.white,
  },

  imageWrap: {
    width: "100%",
    height: 120,
    backgroundColor: colors.cardImageBg,
  },

  imageWrapSmall: {
    height: 120,
  },

  imageBackground: {
    width: "100%",
    height: "100%",
    backgroundColor: "#EEF2F7",
    justifyContent: "center",
    alignItems: "center",
  },

  productImage: {
    width: "100%",
    height: "100%",
  },

  imageInitials: {
    fontSize: 38,
    fontWeight: "700",
    color: "#64748B",
  },

  nameWrap: {
    height: 35,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 5,
  },

  nameText: {
    fontSize: 18,
    fontWeight: "600",
    color: colors.textPrimary,
    textAlign: "center",
  },

  nameTextSmall: {
    fontSize: 16,
  },

  priceWrap: {
    height: 30,
    backgroundColor: "#A7B5D4",
    justifyContent: "center",
    alignItems: "center",
  },

  priceText: {
    fontSize: 19,
    fontWeight: "700",
    color: "#fff",
  },

  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },

  emptyText: {
    color: colors.textSecondary,
    fontSize: 14,
  },

  gridContent: {
    paddingHorizontal: GRID_PADDING_H,
    paddingTop: GRID_PADDING_TOP,
    paddingBottom: GRID_PADDING_H,
  },

addItemButton: {
  width: 42,
  height: 36,
  paddingHorizontal: 0,
  borderRadius: 8,
  backgroundColor: colors.primary,
  alignItems: "center",
  justifyContent: "center",
  marginHorizontal: 8,
  flexShrink: 0,
  alignSelf: "center",
},

  tabBarWrapper: {
    minHeight: TAB_BAR_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },

  sizeRibbon: {
    position: "absolute",
    top: 8,
    left: 0,
    maxWidth: "70%",
    backgroundColor: colors.primary,
    paddingLeft: 8,
    paddingRight: 12,
    paddingVertical: 3,
    borderTopRightRadius: 6,
    borderBottomRightRadius: 6,
    elevation: 3,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },

  sizeRibbonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
});
