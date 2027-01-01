
import api from "./axios";

// Get all companies assigned to the logged-in GROUP_ADMIN.
export async function fetchGroupCompanies() {
  const res = await api.get("/group-admin/companies");
  return res?.data?.data || res?.data || [];
}

export async function fetchGroupDashboard({
  from,
  to,
  companyId = "all",
}) {
  const params = {
    from,
    to,
    ...(companyId !== "all" && { company_id: companyId }),
  };

  const res = await api.get("/group-admin/dashboard", { params });

  return res?.data?.data || res?.data;
}

// Get combined sales, or sales for one selected company.
export async function fetchGroupSales(companyId = "all") {
  const params =
    companyId === "all" ? {} : { company_id: companyId };

  const res = await api.get("/group-admin/sales", { params });
  return res?.data?.data || res?.data || [];
}


// Get combined customers, or customers for one selected company.
export async function fetchGroupCustomers(companyId = "all") {
  const params =
    companyId === "all" ? {} : { company_id: companyId };

  const res = await api.get("/group-admin/customers", { params });
  return res?.data?.data || res?.data || [];
}


// Get combined inventory, or inventory for one selected company.
export async function fetchGroupInventory(companyId = "all") {
  const params =
    companyId === "all" ? {} : { company_id: companyId };

  const res = await api.get("/group-admin/inventory", { params });
  return res?.data?.data || res?.data || [];
}