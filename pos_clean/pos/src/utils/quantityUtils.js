// utils/quantityUtils.js

export const UOM_OPTIONS = [
  { value: "PCS", label: "Pieces (PCS)" },
  { value: "PAIR", label: "Pair (PAIR)" },
  { value: "PKT", label: "Packet (PKT)" },
  { value: "BOX", label: "Box (BOX)" },
  { value: "BAG", label: "Bag (BAG)" },
  { value: "DOZ", label: "Dozen (DOZ)" },
  { value: "KG", label: "Kilogram (KG)" },
  { value: "G", label: "Gram (G)" },
  { value: "L", label: "Litre (L)" },
  { value: "ML", label: "Millilitre (ML)" },
  { value: "M", label: "Metre (M)" },
  { value: "CM", label: "Centimetre (CM)" },
];

export const QUANTITY_MODE = {
  BAGS_UNITS: "BAGS_UNITS",
  MEASUREMENT: "MEASUREMENT",
  DIRECT: "DIRECT",
};

const MEASUREMENT_GROUPS = [
  {
    units: ["KG", "G"],
    factors: { KG: 1000, G: 1 },
  },
  {
    units: ["L", "ML"],
    factors: { L: 1000, ML: 1 },
  },
  {
    units: ["M", "CM"],
    factors: { M: 100, CM: 1 },
  },
];

// Backward compatibility for existing products
export const normalizeUOM = (unit) =>
  String(unit ?? "").trim().toUpperCase() || "PCS";

// Get product's base unit
export const getProductUOM = (product) =>
  normalizeUOM(product?.unit);

// Find measurement group
const getMeasurementGroup = (unit) =>
  MEASUREMENT_GROUPS.find((group) =>
    group.units.includes(normalizeUOM(unit))
  );

// Check if product uses measurements
export const isMeasurementUnit = (unit) =>
  Boolean(getMeasurementGroup(unit));

// Determine quantity entry mode
export const getQuantityMode = (product, showBU = true) => {
  const unit = getProductUOM(product);

  if (isMeasurementUnit(unit)) {
    return QUANTITY_MODE.MEASUREMENT;
  }

  return showBU
    ? QUANTITY_MODE.BAGS_UNITS
    : QUANTITY_MODE.DIRECT;
};

// Available units in Quick Quantity
export const getMeasurementOptions = (unit) => {
  const normalized = normalizeUOM(unit);
  const group = getMeasurementGroup(normalized);

  return group ? [...group.units] : [normalized];
};

// Convert quantity between compatible units
export const convertQuantity = (qty, fromUnit, toUnit) => {
  const quantity = Number(qty);
  const from = normalizeUOM(fromUnit);
  const to = normalizeUOM(toUnit);

  if (!Number.isFinite(quantity) || quantity < 0) {
    return 0;
  }

  if (from === to) {
    return quantity;
  }

  const group = getMeasurementGroup(from);

  if (!group || !group.units.includes(to)) {
    throw new Error(`Cannot convert ${from} to ${to}`);
  }

  return (
    quantity *
    group.factors[from] /
    group.factors[to]
  );
};

// Convert entered quantity to product's base unit
export const getBaseQuantity = (
  product,
  quantity,
  selectedUnit
) =>
  convertQuantity(
    quantity,
    selectedUnit || getProductUOM(product),
    getProductUOM(product)
  );