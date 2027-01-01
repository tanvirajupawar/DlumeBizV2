import API from "./axios";
import { normalizeUOM } from "../utils/quantityUtils";

// Common product mapping
const mapProduct = (item) => ({
  ...item,

  unit: normalizeUOM(item.unit),

  price: Number(
    item.price ?? item.salePrice ?? item.mrp ?? 0
  ),

  salePrice: Number(
    item.salePrice ?? item.price ?? item.mrp ?? 0
  ),
});

// Fetch all products
export const fetchProducts = async () => {
  const response = await API.get("/products");

  return (response.data.data || []).map(mapProduct);
};

// Fetch products by category
export const fetchProductsByCategory = async (categoryId) => {
  const response = await API.get(
    `/products/category/${categoryId}`
  );

  return (response.data.data || []).map(mapProduct);
};

// Create product
export const createProduct = async (data) => {
  const response = await API.post("/products", data);
  return response.data;
};

// Update product
export const updateProduct = async (id, data) => {
  const response = await API.put(`/products/${id}`, data);
  return response.data;
};

// Delete product
export const deleteProduct = async (id) => {
  const response = await API.delete(`/products/${id}`);
  return response.data;
};

// Toggle product status
export const toggleProductStatus = async (id, is_active) => {
  const response = await API.patch(`/products/${id}/status`, {
    is_active,
  });

  return response.data;
};