import api from "./axios";

const unwrap = (res) => res?.data?.data ?? res?.data ?? res;

export const fetchPurchases = async () => unwrap(await api.get("/purchases"));

export const fetchvendors = async () => unwrap(await api.get("/vendors"));

export const createvendor = async (payload) =>
  unwrap(await api.post("/vendors", payload));

export const updatevendor = async (id, payload) =>
  unwrap(await api.put(`/vendors/${id}`, payload));

export const createPurchase = async (payload) =>
  unwrap(await api.post("/purchases", payload));