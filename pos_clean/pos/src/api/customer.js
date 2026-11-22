import api from "./axios";

export const fetchCustomers = async () => {
  const response = await api.get("/customers");
  return response.data?.data || [];
};

export const createCustomer = async (payload) => {
  const response = await api.post("/customers", payload);
  return response.data;
};

export const updateCustomer = async (customerId, payload) => {
  const response = await api.put(`/customers/${customerId}`, payload);
  return response.data;
};

export const fetchCustomer = async (customerId) => {
  const response = await api.get("/customers");

  const customers = response.data?.data || [];

  const customer = customers.find(
    (c) => String(c._id || c.id) === String(customerId)
  );

  return {
    data: customer || null,
  };
};

export const fetchCustomerInvoices = async (customerId) => {
  const response = await api.get(`/sales?customer_id=${customerId}`);
  return response.data;
};

export const fetchCustomerPayments = async (customerId) => {
  const response = await api.get(`/payments?customer_id=${customerId}`);
  return response.data;
};

export const fetchCustomerLedger = async (customerId) => {
  const response = await api.get(`/customer-ledger/${customerId}`);
  return response.data;
};

// Cache customer outstanding data in memory
let customerOutstandingCache = null;
let customerOutstandingPromise = null;

export const fetchAllCustomerOutstanding = async (forceRefresh = false) => {
  // Return cached data if available
  if (!forceRefresh && customerOutstandingCache) {
    return customerOutstandingCache;
  }

  // Avoid duplicate API calls while one is already running
  if (!forceRefresh && customerOutstandingPromise) {
    return customerOutstandingPromise;
  }

  customerOutstandingPromise = api
    .get("/customer-ledger/outstanding")
    .then((response) => {
      customerOutstandingCache = response.data;
      return response.data;
    })
    .finally(() => {
      customerOutstandingPromise = null;
    });

  return customerOutstandingPromise;
};

// Clear cache when customer balances change
export const clearCustomerOutstandingCache = () => {
  customerOutstandingCache = null;
  customerOutstandingPromise = null;
};