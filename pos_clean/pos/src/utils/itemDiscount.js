// utils/itemDiscount.js
// The discount applies to the whole line (not per unit).
// type: "amount" (₹) or "percent" (%)

const round2 = (n) => Math.round(n * 100) / 100;

export const getLineGross = (item) =>
  (Number(item?.qty) || 0) * (Number(item?.price ?? item?.rate) || 0);

export const getLineDiscount = (item) => {
  const gross = getLineGross(item);
  const value = Number(item?.discount_value) || 0;
  if (gross <= 0 || value <= 0) return 0;

  const discount =
    item.discount_type === "percent" ? (gross * value) / 100 : value;

  // Never discount more than the line is worth
  return round2(Math.min(discount, gross));
};

export const getLineNet = (item) =>
  round2(getLineGross(item) - getLineDiscount(item));